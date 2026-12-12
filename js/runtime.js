const SIMULATION_STEP_MS = 10;
let gameElapsedMs = 0;
let gameResumedAt = null;
let currentRealTime = 0;
let simulatedUntil = 0;
let gameEpochMs = 0;
let nextGameTimerId = 0;
const gameTimers = new Map();
let nextTimerDue = Infinity;

function getGameTime(now = currentRealTime) {
    return gameElapsedMs + (gameResumedAt === null ? 0 : (now - gameResumedAt) * getEffectiveGameSpeed());
}

function changeGameSpeed(speed, now) {
    if (!GAME_CONFIG.gameSpeeds.includes(speed)) return false;
    if (speed !== gameState.gameSpeed) {
        advanceGameTo(now);
        gameElapsedMs = getGameTime();
        if (gameResumedAt !== null) gameResumedAt = now;
        setScoreClockRunning(scoreClockStartedAt !== null, now);
        gameState.gameSpeed = speed;
        recordGameSpeedChange(getEffectiveGameSpeed(speed));
    }
    return true;
}

function scheduleGameTask(type, delay, repeat = false, data = null, from = getGameTime()) {
    const id = ++nextGameTimerId;
    gameTimers.set(id, { type, due: from + delay, interval: repeat ? delay : 0, data });
    nextTimerDue = Math.min(nextTimerDue, from + delay);
    return id;
}

function cancelGameTask(id) {
    gameTimers.delete(id);
}

function runGameTimers(now) {
    if (nextTimerDue > now + 0.000001) return;
    nextTimerDue = Infinity;
    for (const [id, timer] of gameTimers) {
        if (timer.due > now + 0.000001) {
            nextTimerDue = Math.min(nextTimerDue, timer.due);
            continue;
        }
        if (timer.interval) {
            timer.due += timer.interval;
            nextTimerDue = Math.min(nextTimerDue, timer.due);
        }
        else gameTimers.delete(id);
        switch (timer.type) {
            case 'lawnmower': collectWithLawnmower(); break;
            case 'growth': updateTreeGrowth(now); break;
            case 'preparation':
                if (!gameState.isInvasionActive && gameState.prepTime > 0 && --gameState.prepTime === 0) {
                    handleInvasionStart(now);
                }
                break;
            case 'grass':
                if (!gameState.isInvasionActive) {
                    spawnResourceBatch('grass', GAME_CONFIG.grassPerSpawn);
                }
                break;
            case 'stone':
                if (!gameState.isInvasionActive) spawnResourceBatch(timer.type, 1);
                break;
            case 'wave': {
                const { queue, spawned } = timer.data;
                const pack = gameState.balanceVersion >= 3 ? GAME_CONFIG.flowBalance.wavePacks[(gameState.level - 1) % 10] : 1;
                spawnEnemy(gameState.balanceVersion >= 3 ? (Math.floor(spawned / pack) + timer.data.rowOffset) % GAME_CONFIG.rows
                    : activeMapId === 'normal' ? Math.floor(gameRandom() * GAME_CONFIG.rows) :
                    (spawned + timer.data.rowOffset) % GAME_CONFIG.rows, queue[spawned]);
                if (++timer.data.spawned >= queue.length) cancelGameTask(id);
                break;
            }
            case 'attack': attackTile(timer.data.enemyId, timer.data.tileId, id, now); break;
        }
    }
}

// Wejście zegara silnika. Wywołujący dostarcza monotoniczny czas w ms.
function advanceGameTo(now) {
    if (!Number.isFinite(now) || now < currentRealTime) throw new RangeError('Nieprawidłowy czas gry.');
    if (gameResumedAt === null) {
        currentRealTime = now;
        return;
    }
    const target = getGameTime(now);
    const effectiveSpeed = getEffectiveGameSpeed();
    while (simulatedUntil + SIMULATION_STEP_MS <= target + 0.000001 && !gameState.gamePaused && !gameState.gameEnded) {
        simulatedUntil += SIMULATION_STEP_MS;
        // Moment zdarzenia wynika z kroku, bez względu na częstotliwość renderowania.
        currentRealTime = gameResumedAt + (simulatedUntil - gameElapsedMs) / effectiveSpeed;
        runGameTimers(simulatedUntil);
        updateGameLoop(SIMULATION_STEP_MS / 1000, simulatedUntil);
    }
    if (!gameState.gameEnded) currentRealTime = now;
    updateScoreTime(currentRealTime);
}

function setSimulationPaused(shouldPause, now) {
    if (gameState.gameEnded || gameState.gamePaused === shouldPause) return;
    advanceGameTo(now);
    if (gameState.gameEnded) return;
    gameElapsedMs = getGameTime();
    gameResumedAt = shouldPause ? null : now;
    gameState.gamePaused = shouldPause;
    setScoreClockRunning(!shouldPause, now);
}

function stopGameRuntime(now) {
    gameElapsedMs = getGameTime(now);
    gameResumedAt = null;
    gameTimers.clear();
}

function exportGameState() {
    return JSON.parse(JSON.stringify({
        version: 1,
        rulesetId: GAME_CONFIG.rulesetId,
        state: gameState,
        score: scoreState,
        scored: Object.fromEntries(Object.entries(scoredEvents).map(([category, ids]) => [category, [...ids]])),
        clock: { elapsed: getGameTime(), simulatedUntil, wallTime: gameEpochMs + currentRealTime },
        randomState,
        nextEntityId,
        nextGameTimerId,
        timers: [...gameTimers]
    }));
}

function isSnapshotBoardValid(state) {
    const mapId = state?.mapId ?? 'normal';
    const map = Object.hasOwn(MAP_SIZES, mapId) ? MAP_SIZES[mapId] : null;
    if (!map || (state.mapRows !== undefined && state.mapRows !== map.rows) ||
        (state.mapColumns !== undefined && state.mapColumns !== map.columns)) return false;
    if (!Array.isArray(state?.tiles) || state.tiles.length !== map.rows * map.columns ||
        !Array.isArray(state.activeEnemies) || !Array.isArray(state.activeProjectiles) ||
        !Number.isSafeInteger(state.level) || state.level < 1 ||
        (state.gameMode !== 'endless' && state.level > (state.standardRounds ?? 10))) return false;

    const ids = new Set();
    function hasUniqueId(entity) {
        if (!Number.isSafeInteger(entity?.id) || entity.id <= 0 || ids.has(entity.id)) return false;
        ids.add(entity.id);
        return true;
    }
    function inRow(entity) {
        return Number.isInteger(entity.row) && entity.row >= 0 && entity.row < map.rows;
    }
    function inColumn(column) {
        return Number.isInteger(column) && column >= 0 && column < map.columns;
    }

    return state.tiles.every((tile, index) => {
        if (tile?.id !== index || tile.row !== Math.floor(index / map.columns) ||
            tile.column !== index % map.columns) return false;
        const object = tile.object;
        if (object === null) return true;
        if (!hasUniqueId(object) || !Number.isFinite(object.hp)) return false;
        if (object.disabledUntil !== undefined && (!Number.isFinite(object.disabledUntil) || object.disabledUntil < 0 ||
            !['ice', 'electric'].includes(object.disabledEffect))) return false;
        if (object.effectResistUntil !== undefined && (!Number.isFinite(object.effectResistUntil) || object.effectResistUntil < 0)) return false;
        if (object.type === 'grass' || object.type === 'stone') return [1, 2, 3].includes(object.size);
        if (object.type === 'seedling') return Number.isFinite(object.growthAt);
        if (object.type === 'cannon') return Number.isFinite(object.lastShot) &&
            (object.level === undefined || (Number.isInteger(object.level) && object.level >= 1 &&
                object.level <= GAME_CONFIG.cannonDamagePerLevel.length));
        if (object.type === 'tree' || object.type === 'quarry') {
            if (object.level !== undefined &&
                (!Number.isInteger(object.level) || object.level < 1 || object.level > GAME_CONFIG.producerUpgradeCosts.length + 1)) return false;
            if (object.type === 'quarry') return Number.isFinite(object.nextStoneAt);
            if (object.nextWoodAt !== undefined && !Number.isFinite(object.nextWoodAt)) return false;
        }
        if (object.type === 'stoneWall') return object.level === undefined ||
            (Number.isInteger(object.level) && object.level >= 1 && object.level <= GAME_CONFIG.hedgehogHpPerLevel.length);
        return ['tree', 'woodFence'].includes(object.type);
    }) && state.activeEnemies.every(enemy => hasUniqueId(enemy) && inRow(enemy) &&
        (enemy.skinIndex === undefined || (Number.isInteger(enemy.skinIndex) && enemy.skinIndex >= 0 && enemy.skinIndex < (enemy.type === 'boss' ? 5 : 6))) &&
        inColumn(enemy.currentCol) && ENEMY_TYPES.includes(enemy.type) &&
        [enemy.hp, enemy.maxHp, enemy.offsetX].every(Number.isFinite)) &&
        state.activeProjectiles.every(projectile => hasUniqueId(projectile) && inRow(projectile) &&
            inColumn(projectile.column) && Number.isFinite(projectile.xOffset) &&
            ['originX', 'originY', 'diameter'].every(key => projectile[key] === undefined ||
                (Number.isFinite(projectile[key]) && projectile[key] > 0 && projectile[key] <= 1)) &&
            (projectile.damage === undefined || (Number.isFinite(projectile.damage) &&
                (state.balanceVersion >= 3 ? GAME_CONFIG.flowBalance.cannonDamagePerLevel : GAME_CONFIG.cannonDamagePerLevel).includes(projectile.damage))));
}

function isSnapshotTaskValid(entry, map = getMapDefinition()) {
    if (!Array.isArray(entry) || !Number.isSafeInteger(entry[0]) || !entry[1]) return false;
    const { type, due, interval, data } = entry[1];
    if (!Number.isFinite(due) || !Number.isFinite(interval) || interval < 0) return false;
    if (type === 'attack') {
        return Number.isSafeInteger(data?.enemyId) && Number.isInteger(data.tileId) &&
            data.tileId >= 0 && data.tileId < map.rows * map.columns;
    }
    if (type === 'wave') {
        return Array.isArray(data?.queue) && data.queue.every(enemy => ENEMY_TYPES.includes(enemy)) &&
            Number.isInteger(data.spawned) && data.spawned >= 0 && data.spawned < data.queue.length &&
            (map.id === 'normal' || (Number.isInteger(data.rowOffset) && data.rowOffset >= 0 && data.rowOffset < map.rows));
    }
    return ['growth', 'preparation', 'grass', 'stone', 'lawnmower'].includes(type);
}

function restoreGameState(snapshot, now = 0) {
    if (!snapshot || snapshot.version !== 1 || snapshot.rulesetId !== GAME_CONFIG.rulesetId) {
        throw new TypeError('Nieobsługiwana wersja zapisu gry.');
    }
    const copy = JSON.parse(JSON.stringify(snapshot));
    const { state, score, scored, clock, timers } = copy;
    if (state && state.gameMode !== undefined && !['standard', 'endless'].includes(state.gameMode)) {
        throw new TypeError('Nieprawidłowy tryb gry.');
    }
    if (state) state.gameMode ??= 'standard';
    if (state && state.resourceBonusEnabled !== undefined && typeof state.resourceBonusEnabled !== 'boolean') {
        throw new TypeError('Nieprawidłowe ustawienia punktacji.');
    }
    if (state) {
        state.balanceVersion ??= 1;
        state.moleAttackAt ??= 0;
        state.standardRounds ??= 10;
        state.waveEnemyCountMultiplier ??= 1;
        if (![10, 15].includes(state.standardRounds) || ![1, 1.15].includes(state.waveEnemyCountMultiplier)) throw new TypeError('Nieprawidłowe zasady fal.');
        state.moleBaseAttackChance ??= 0.35;
        if (![0.35, 0.5].includes(state.moleBaseAttackChance)) throw new TypeError('Nieprawidłowa skuteczność kreta.');
        state.farmHealth ??= 1;
        state.breaches ??= 0;
        state.nextPlayerHitAt ??= 0;
        if (![1, 2, 3].includes(state.balanceVersion) || !Number.isFinite(state.moleAttackAt) || state.moleAttackAt < 0 ||
            !Number.isInteger(state.farmHealth) || state.farmHealth < 0 || state.farmHealth > 3 || !Number.isInteger(state.breaches) || state.breaches < 0 ||
            !Number.isFinite(state.nextPlayerHitAt) || state.nextPlayerHitAt < 0 ||
            (state.balanceVersion >= 3 && state.farmHealth + state.breaches !== GAME_CONFIG.flowBalance.farmHealth)) throw new TypeError('Nieprawidłowy zapis kreta lub farmy.');
        state.resourceBonusEnabled ??= false;
        state.lawnmowerEnabled ??= false;
        state.lawnmowerLevel ??= 0;
        state.lawnmowerRandomState ??= 1;
        if (typeof state.lawnmowerEnabled !== 'boolean' || !Number.isInteger(state.lawnmowerLevel) || state.lawnmowerLevel < 0 || state.lawnmowerLevel > 5 ||
            !Number.isSafeInteger(state.lawnmowerRandomState) || state.lawnmowerRandomState < 1 || state.lawnmowerRandomState > 4294967295 ||
            (state.lawnmowerLevel > 0 && (!state.lawnmowerEnabled || state.level < 4))) throw new TypeError('Nieprawidłowy zapis kosiarki.');
    }
    const map = MAP_SIZES[state?.mapId ?? 'normal'];
    if (!Number.isFinite(now) || !isSnapshotBoardValid(state) ||
        !GAME_CONFIG.gameSpeeds.includes(state.gameSpeed) || !Number.isFinite(state.geometry?.tileWidth) ||
        state.geometry.tileWidth <= 0 || !Number.isFinite(state.geometry.columnPitch) ||
        state.geometry.columnPitch <= 0 || !Number.isFinite(state.geometry.projectileLimit) ||
        !score || score.rulesetId !== GAME_CONFIG.rulesetId ||
        !['not_started', 'active', 'won', 'lost'].includes(score.status) ||
        ![score.activeTimeMs, score.simulationTimeMs, score.totalScore].every(Number.isFinite) ||
        !Array.isArray(score.speedHistory) || !score.points || !Array.isArray(timers) ||
        !scored || !['items', 'enemies', 'resources'].every(category => Array.isArray(scored[category])) ||
        !Number.isFinite(clock?.elapsed) || !Number.isFinite(clock?.simulatedUntil) ||
        clock.simulatedUntil < 0 || clock.elapsed + 0.000001 < clock.simulatedUntil || !Number.isFinite(clock.wallTime) ||
        !Number.isSafeInteger(copy.randomState) || copy.randomState < 1 || copy.randomState > 4294967295 ||
        !Number.isSafeInteger(copy.nextEntityId) || !Number.isSafeInteger(copy.nextGameTimerId) ||
        !timers.every(entry => isSnapshotTaskValid(entry, map)) ||
        (state.resourceSpawnRemainders !== undefined && (!state.resourceSpawnRemainders ||
            !['grass', 'stone'].every(type => Number.isInteger(state.resourceSpawnRemainders[type]) &&
                state.resourceSpawnRemainders[type] >= 0 && state.resourceSpawnRemainders[type] < 50)))) {
        throw new TypeError('Nieprawidłowy zapis gry.');
    }

    if (state.enemySpeedIncreasePerRound !== undefined && ![0, GAME_CONFIG.enemySpeedIncreasePerRound].includes(state.enemySpeedIncreasePerRound)) {
        throw new TypeError('Nieprawidłowa prędkość przeciwników w zapisie.');
    }
    state.enemySpeedIncreasePerRound ??= 0;
    activeMapId = map.id;
    state.mapId = map.id;
    state.mapRows = map.rows;
    state.mapColumns = map.columns;
    state.resourceSpawnRemainders ??= { grass: 0, stone: 0 };
    // Older saves stored screen pixels. Keep positions within fields while moving
    // them to the same logical units used by new games on every screen size.
    const oldWidth = state.geometry.tileWidth;
    const oldPitch = state.geometry.columnPitch;
    if (oldWidth !== 100 || oldPitch !== 100) {
        for (const enemy of state.activeEnemies) enemy.offsetX *= 100 / oldWidth;
        for (const projectile of state.activeProjectiles) projectile.xOffset *= 100 / oldPitch;
        state.geometry = {
            tileWidth: 100, columnPitch: 100,
            projectileLimit: state.geometry.projectileLimit * 100 / oldPitch
        };
    }

    for (const key of Object.keys(gameState)) {
        if (Object.hasOwn(state, key)) gameState[key] = state[key];
    }
    pendingProduction.seeds = 0;
    pendingProduction.wood = 0;
    pendingProduction.stone = 0;
    scoreState = score;
    scoreState.points.time = Math.floor(scoreState.simulationTimeMs / 1000) * GAME_CONFIG.scoring.pointsPerSecond;
    updateScoreTotal();
    for (const category of Object.keys(scoredEvents)) scoredEvents[category] = new Set(scored[category]);
    scoreActiveBaselineMs = score.activeTimeMs;
    scoreSimulationBaselineMs = score.simulationTimeMs;
    scoreClockStartedAt = gameState.gamePaused || gameState.gameEnded || score.status !== 'active' ? null : now;
    gameElapsedMs = clock.elapsed;
    simulatedUntil = clock.simulatedUntil;
    currentRealTime = now;
    gameEpochMs = clock.wallTime - now;
    gameResumedAt = gameState.gamePaused || gameState.gameEnded ? null : now;
    randomState = copy.randomState;
    nextEntityId = copy.nextEntityId;
    nextGameTimerId = copy.nextGameTimerId;
    gameTimers.clear();
    nextTimerDue = Infinity;
    for (const [id, timer] of timers) {
        gameTimers.set(id, timer);
        nextTimerDue = Math.min(nextTimerDue, timer.due);
    }
    recordGameSpeedChange(getEffectiveGameSpeed());
}
