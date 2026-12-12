const RESOURCE_BALANCES = { seeds: 'seedCount', stone: 'stoneCount', wood: 'woodCount' };
const pendingProduction = { seeds: 0, wood: 0, stone: 0 };
let nextEntityId = 0;
let randomState = 1;

function seedGameRandom(seed) {
    randomState = (seed >>> 0) || 1;
}

function gameRandom() {
    randomState ^= randomState << 13;
    randomState ^= randomState >>> 17;
    randomState ^= randomState << 5;
    randomState >>>= 0;
    return randomState / 4294967296;
}

function createBoardModel() {
    return Array.from({ length: GAME_CONFIG.rows * GAME_CONFIG.columns }, (_, index) => ({
        id: index,
        row: Math.floor(index / GAME_CONFIG.columns),
        column: index % GAME_CONFIG.columns,
        object: null
    }));
}

function createBoardObject(type, properties = {}) {
    return { id: ++nextEntityId, type, ...properties };
}

function isTileOccupied(tile, includeEnemies = true) {
    return Boolean(tile && (tile.object || (includeEnemies && gameState.activeEnemies.some(
        enemy => enemy.row === tile.row && enemy.currentCol === tile.column
    ))));
}

function getShopCost(item) {
    if (!Object.hasOwn(shopItems, item)) return null;
    if (GAME_CONFIG.freeLocalPurchases) return {};
    if (gameState.balanceVersion >= 3 && GAME_CONFIG.flowBalance.shop[item]) return GAME_CONFIG.flowBalance.shop[item];
    if (item === 'cannon' && gameState.balanceVersion < 2) return { wood: 100, stone: 200 };
    return shopItems[item];
}

function canAfford(item) {
    const cost = getShopCost(item);
    return cost !== null && Object.entries(cost).every(
        ([resource, price]) => gameState[RESOURCE_BALANCES[resource]] >= price
    );
}

function placeItem(tileId, item) {
    const tile = Number.isInteger(tileId) ? gameState.tiles[tileId] : null;
    if (gameState.gamePaused || gameState.gameEnded || !tile || isTileOccupied(tile) || !canAfford(item)) return false;

    const placementCost = getShopCost(item);
    for (const [resource, price] of Object.entries(placementCost)) {
        gameState[RESOURCE_BALANCES[resource]] -= price;
    }
    const now = getGameTime();
    tile.object = createBoardObject(item, {
        hp: item === 'seedling' ? 2 : balanceValue('hpValues')[item],
        placementCost: { ...placementCost }
    });
    if (item === 'stoneWall') tile.object.level = 1;
    if (item === 'seedling') tile.object.growthAt = Math.floor(now) + GAME_CONFIG.treeGrowthTime;
    if (item === 'cannon') {
        tile.object.level = 1;
        tile.object.lastShot = now - 1000;
    }
    if (item === 'quarry') {
        tile.object.level = 1;
        tile.object.nextStoneAt = now + balanceValue('quarryProductionInterval');
    }
    awardScoreForEvent('items', item, tile.object.id);
    return true;
}

function collectResource(tileId) {
    const tile = Number.isInteger(tileId) ? gameState.tiles[tileId] : null;
    const object = tile?.object;
    if (gameState.gamePaused || gameState.gameEnded || !object) return false;
    switch (object.type) {
        case 'grass': gameState.seedCount += object.size; pendingProduction.seeds += object.size; break;
        case 'stone': gameState.stoneCount += object.size; pendingProduction.stone += object.size; break;
        default: return false;
    }
    tile.object = null;
    return true;
}

function growToTree(tile, now = getGameTime()) {
    if (tile.object?.type !== 'seedling') return;
    tile.object = {
        id: tile.object.id, type: 'tree', hp: balanceValue('hpValues').tree,
        level: 1, nextWoodAt: now + balanceValue('treeProductionInterval'),
        placementCost: tile.object.placementCost
    };
}

function updateTreeGrowth(now) {
    for (const tile of gameState.tiles) {
        const object = tile.object;
        if (object?.type === 'quarry' && now >= object.nextStoneAt) {
            object.nextStoneAt += balanceValue('quarryProductionInterval');
            const stone = getProductionYield(balanceValue('quarryStonePerLevel')[(object.level ?? 1) - 1]);
            gameState.stoneCount += stone;
            pendingProduction.stone += stone;
        }
        if (object?.type === 'seedling' && now >= object.growthAt) growToTree(tile, now);
        if (object?.type !== 'tree') continue;
        object.nextWoodAt ??= now + balanceValue('treeProductionInterval');
        if (now < object.nextWoodAt) continue;
        object.nextWoodAt += balanceValue('treeProductionInterval');
        const wood = getProductionYield(balanceValue('treeWoodPerLevel')[(object.level ?? 1) - 1]);
        gameState.woodCount += wood;
        pendingProduction.wood += wood;
        awardScoreForEvent('resources', 'tree', object.id);
    }
}

function getProductionYield(value) {
    return gameState.balanceVersion >= 3 && gameState.isInvasionActive ? Math.max(1, Math.floor(value * GAME_CONFIG.flowBalance.combatProductionMultiplier)) : value;
}

function spawnRandomResource(type) {
    const freeTiles = gameState.tiles.filter(tile => !isTileOccupied(tile));
    if (!freeTiles.length) return;
    const tile = freeTiles[Math.floor(gameRandom() * freeTiles.length)];
    const roll = gameRandom();
    const thresholds = type === 'grass' ? (gameState.balanceVersion >= 2 ? GAME_CONFIG.grassSizeThresholds : [0.375, 0.75]) : [0.5, 0.8];
    let size = roll < thresholds[0] ? 1 : roll < thresholds[1] ? 2 : 3;
    if (type === 'stone' && gameState.level === 1 && !gameState.isInvasionActive) {
        const bonus = Math.min(size - 1, gameState.firstWaveStoneBonus ?? 0);
        gameState.firstWaveStoneBonus = (gameState.firstWaveStoneBonus ?? 0) - bonus;
        size = 1 + bonus;
    }
    tile.object = createBoardObject(type, { size, hp: 0 });
}

function spawnInitialResources() {
    for (let i = 0; i < Math.round(GAME_CONFIG.baseGrassCount * getResourceMapMultiplier()); i++) spawnRandomResource('grass');
    for (let i = 0; i < Math.round(balanceValue('baseStoneCount') * getResourceMapMultiplier()); i++) spawnRandomResource('stone');
}

function spawnResourceBatch(type, baseCount) {
    const remainders = gameState.resourceSpawnRemainders;
    const credits = (remainders[type] || 0) + baseCount * (gameState.balanceVersion >= 3 ? GAME_CONFIG.rows * 10 : GAME_CONFIG.rows * GAME_CONFIG.columns);
    remainders[type] = credits % 50;
    for (let i = 0; i < Math.floor(credits / 50); i++) spawnRandomResource(type);
}

function initializeGameModel(seed, epochMs, preferences = {}) {
    activeMapId = getMapDefinition(preferences.mapId ?? 'normal').id;
    pendingProduction.seeds = 0;
    pendingProduction.wood = 0;
    pendingProduction.stone = 0;
    Object.assign(gameState, createGameState(preferences.balanceVersion ?? 3), {
        gameMode: preferences.gameMode === 'endless' ? 'endless' : 'standard',
        gameSpeed: GAME_CONFIG.gameSpeeds.includes(preferences.gameSpeed) ? preferences.gameSpeed : 1,
        tutorialCompleted: preferences.tutorialCompleted === true
    });
    gameElapsedMs = 0;
    gameResumedAt = null;
    currentRealTime = 0;
    simulatedUntil = 0;
    nextGameTimerId = 0;
    nextEntityId = 0;
    gameTimers.clear();
    resetScore();
    seedGameRandom(seed);
    gameEpochMs = epochMs;
    gameState.tiles = createBoardModel();
    gameState.geometry.projectileLimit = GAME_CONFIG.columns * 100;
    spawnInitialResources();
    scheduleGameTask('growth', 100, true);
    scheduleGameTask('preparation', 1000, true);
    scheduleGameTask('grass', GAME_CONFIG.spawnIntervals.grass, true);
    scheduleGameTask('stone', GAME_CONFIG.spawnIntervals.stone, true);
}

function unlockLawnmower(now = getGameTime()) {
    if (!gameState.lawnmowerEnabled || gameState.level < 4 || gameState.lawnmowerLevel) return;
    if (gameState.balanceVersion >= 2) return;
    activateMole(now);
}

function activateMole(now = getGameTime()) {
    gameState.lawnmowerLevel = 1;
    gameState.lawnmowerRandomState = (randomState ^ 0x9e3779b9) >>> 0 || 1;
    scheduleGameTask('lawnmower', getMoleInterval(1), true, null, now);
}

function getMoleInterval(level = gameState.lawnmowerLevel) {
    return (gameState.balanceVersion >= 2 ? GAME_CONFIG.moleAttackIntervals : GAME_CONFIG.lawnmowerIntervals)[level - 1];
}

function getMoleAttackChance(level = gameState.lawnmowerLevel) {
    return (Math.round((gameState.moleBaseAttackChance ?? 0.35) * 100) + (level - 1) * 5) / 100;
}

function collectWithLawnmower() {
    if (!gameState.lawnmowerEnabled || !gameState.lawnmowerLevel || gameState.gamePaused || gameState.gameEnded) return;
    if (gameState.balanceVersion >= 2 && gameState.isInvasionActive && getGameTime() >= gameState.moleAttackAt) {
        gameState.moleAttackAt = getGameTime() + GAME_CONFIG.moleAttackIntervals[gameState.lawnmowerLevel - 1];
        const targets = gameState.activeEnemies.filter(enemy => enemy.type === 'normal');
        if (targets.length && moleRandom() < getMoleAttackChance()) {
            const target = targets[Math.floor(moleRandom() * targets.length)];
            damageEnemy(target, target.hp);
            return;
        }
    }
    if (gameState.balanceVersion >= 2) return;
    const deposits = gameState.tiles.filter(tile => ['grass', 'stone'].includes(tile.object?.type));
    if (!deposits.length) return;
    collectResource(deposits[Math.floor(moleRandom() * deposits.length)].id);
}

function moleRandom() {
    let state = gameState.lawnmowerRandomState;
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    gameState.lawnmowerRandomState = state >>> 0 || 1;
    return gameState.lawnmowerRandomState / 4294967296;
}

function upgradeLawnmower() {
    const level = gameState.lawnmowerLevel;
    if (!gameState.lawnmowerEnabled || !gameState.gameStarted || gameState.gamePaused || gameState.gameEnded || gameState.level < 4 || level >= 5) return false;
    if (level === 0) {
        if (gameState.balanceVersion < 2) return false;
        const price = GAME_CONFIG.freeLocalPurchases ? 0 : GAME_CONFIG.molePurchaseCost;
        if (gameState.seedCount < price) return false;
        gameState.seedCount -= price;
        activateMole();
        gameState.moleAttackAt = getGameTime() + GAME_CONFIG.moleAttackIntervals[0];
        return true;
    }
    const newRules = gameState.balanceVersion >= 2;
    const cost = GAME_CONFIG.freeLocalPurchases ? 0 : (newRules ? GAME_CONFIG.moleUpgradeSeedCosts : GAME_CONFIG.lawnmowerUpgradeCosts)[level - 1];
    const balance = newRules ? 'seedCount' : 'stoneCount';
    if (gameState[balance] < cost) return false;
    gameState[balance] -= cost;
    gameState.lawnmowerLevel++;
    for (const timer of gameTimers.values()) if (timer.type === 'lawnmower') {
        const interval = getMoleInterval();
        timer.interval = interval;
        timer.due = Math.min(timer.due, getGameTime() + interval);
        nextTimerDue = Math.min(nextTimerDue, timer.due);
    }
    if (newRules) gameState.moleAttackAt = Math.min(gameState.moleAttackAt, getGameTime() + getMoleInterval());
    return true;
}

function getBuildingMaxHp(object) {
    if (gameState.balanceVersion >= 3 && object?.type === 'cannon') return GAME_CONFIG.flowBalance.cannonHpPerLevel[(object.level ?? 1) - 1];
    return object?.type === 'stoneWall' ? balanceValue('hedgehogHpPerLevel')[(object.level ?? 1) - 1] : balanceValue('hpValues')[object?.type];
}

function getProducerUpgrade(object) {
    if (object?.type === 'stoneWall') {
        const level = object.level ?? 1;
        const cost = GAME_CONFIG.hedgehogUpgradeCosts[level - 1];
        return { level, resource: 'stone', maxHp: getBuildingMaxHp(object),
            nextMaxHp: balanceValue('hedgehogHpPerLevel')[level],
            cost: cost !== undefined && GAME_CONFIG.freeLocalPurchases ? 0 : cost };
    }
    if (object?.type === 'cannon') {
        const level = object.level ?? 1;
        const cost = balanceValue('cannonUpgradeCosts')[level - 1];
        return {
            level, resource: 'stone',
            damage: balanceValue('cannonDamagePerLevel')[level - 1],
            nextDamage: balanceValue('cannonDamagePerLevel')[level],
            cost: cost !== undefined && GAME_CONFIG.freeLocalPurchases ? 0 : cost
        };
    }
    if (!object || (object.type !== 'tree' && object.type !== 'quarry')) return null;
    const tree = object.type === 'tree';
    const level = object.level ?? 1;
    const cost = balanceValue('producerUpgradeCosts')[level - 1];
    const production = tree ? balanceValue('treeWoodPerLevel') : balanceValue('quarryStonePerLevel');
    return {
        level,
        resource: tree ? 'wood' : 'stone',
        production: production[level - 1],
        nextProduction: production[level],
        interval: tree ? balanceValue('treeProductionInterval') : balanceValue('quarryProductionInterval'),
        seedCost: tree && !GAME_CONFIG.freeLocalPurchases ? GAME_CONFIG.treeUpgradeSeedCosts[level - 1] ?? 0 : 0,
        cost: cost !== undefined && GAME_CONFIG.freeLocalPurchases ? 0 : cost
    };
}

function upgradeBuilding(tileId, objectId) {
    const object = gameState.tiles[tileId]?.object;
    if (gameState.gamePaused || gameState.gameEnded || !object || object.id !== objectId) return false;
    const upgrade = getProducerUpgrade(object);
    if (upgrade?.cost === undefined) return false;
    const balance = RESOURCE_BALANCES[upgrade.resource];
    const seedCost = upgrade.seedCost ?? 0;
    if (gameState[balance] < upgrade.cost || gameState.seedCount < seedCost) return false;
    gameState[balance] -= upgrade.cost;
    gameState.seedCount -= seedCost;
    if (object.type === 'stoneWall') object.hp += upgrade.nextMaxHp - upgrade.maxHp;
    if (object.type === 'cannon' && gameState.balanceVersion >= 3) object.hp += GAME_CONFIG.flowBalance.cannonHpPerLevel[upgrade.level] - getBuildingMaxHp(object);
    object.level = upgrade.level + 1;
    return true;
}

function getFenceRepair(object) {
    if (!object || (object.type !== 'woodFence' && object.type !== 'stoneWall')) return null;
    const resource = object.type === 'woodFence' ? 'wood' : 'stone';
    const maxHp = getBuildingMaxHp(object);
    const upgradeCost = object.type === 'stoneWall' && !GAME_CONFIG.freeLocalPurchases
        ? GAME_CONFIG.hedgehogUpgradeCosts.slice(0, (object.level ?? 1) - 1).reduce((sum, cost) => sum + cost, 0) : 0;
    const restoredHp = Math.max(0, Math.min(maxHp / 2, maxHp - object.hp));
    return {
        resource,
        cost: Math.ceil(((getShopCost(object.type)[resource] ?? 0) + upgradeCost) *
            (gameState.balanceVersion >= 3 ? restoredHp / maxHp / 2 : 1 / 4)),
        maxHp,
        repairedHp: Math.min(maxHp, object.hp + maxHp / 2)
    };
}

function getBuildingRepair(object) {
    const fence = getFenceRepair(object);
    if (fence) return fence;
    if (!object || !['cannon', 'quarry'].includes(object.type)) return null;
    const maxHp = getBuildingMaxHp(object);
    const restoredHp = Math.max(0, Math.min(maxHp / 2, maxHp - object.hp));
    const upgrades = object.type === 'cannon' ? balanceValue('cannonUpgradeCosts') : balanceValue('producerUpgradeCosts');
    const baseStone = object.placementCost?.stone ?? (object.type === 'cannon' && gameState.balanceVersion < 2 ? 200 : shopItems[object.type].stone);
    const investment = baseStone + upgrades.slice(0, (object.level ?? 1) - 1).reduce((sum, cost) => sum + cost, 0);
    return {
        resource: 'stone',
        cost: GAME_CONFIG.freeLocalPurchases ? 0 : Math.ceil(investment * restoredHp / maxHp / 2),
        maxHp,
        repairedHp: Math.min(maxHp, object.hp + restoredHp)
    };
}

function repairBuilding(tileId, objectId) {
    const object = gameState.tiles[tileId]?.object;
    if (gameState.gamePaused || gameState.gameEnded || !object || object.id !== objectId) return false;
    const repair = getBuildingRepair(object);
    if (!repair || object.hp >= repair.maxHp) return false;
    const balance = RESOURCE_BALANCES[repair.resource];
    if (gameState[balance] < repair.cost) return false;
    gameState[balance] -= repair.cost;
    object.hp = repair.repairedHp;
    return true;
}

function canRemoveBuilding(object) {
    return Boolean(object && (object.type === 'tree' || Object.hasOwn(shopItems, object.type)));
}

function removeBuilding(tileId) {
    const tile = Number.isInteger(tileId) ? gameState.tiles[tileId] : null;
    if (!gameState.gameStarted || gameState.gamePaused || gameState.gameEnded ||
        !canRemoveBuilding(tile?.object)) return false;
    for (const [resource, amount] of Object.entries(tile.object.placementCost ?? {})) {
        if (Object.hasOwn(RESOURCE_BALANCES, resource) && Number.isSafeInteger(amount) && amount >= 0) {
            gameState[RESOURCE_BALANCES[resource]] += Math.floor(amount * GAME_CONFIG.removalRefundRate);
        }
    }
    tile.object = null;
    return true;
}

function applyGameAction(action) {
    switch (action?.type) {
        case 'collect': return collectResource(action.tileId);
        case 'place': return placeItem(action.tileId, action.item);
        case 'upgradeLawnmower': return upgradeLawnmower();
        case 'upgrade': return upgradeBuilding(action.tileId, action.objectId);
        case 'repair': return repairBuilding(action.tileId, action.objectId);
        case 'remove': return removeBuilding(action.tileId);
        case 'hit': return hitEnemy(action.enemyId);
        default: return false;
    }
}

function hitEnemy(enemyId) {
    if (gameState.balanceVersion >= 3 && getGameTime() + 0.000001 < gameState.nextPlayerHitAt) return false;
    const applied = damageEnemy(findEnemyById(enemyId), gameState.balanceVersion >= 3 ? GAME_CONFIG.flowBalance.playerHitDamage : 2);
    if (applied && gameState.balanceVersion >= 3) gameState.nextPlayerHitAt = getGameTime() + GAME_CONFIG.flowBalance.playerHitIntervalMs;
    return applied;
}

function endGame(status) {
    if (gameState.gameEnded) return;
    const now = currentRealTime;
    finishScore(status, now, new Date(gameEpochMs + now).toISOString());
    gameState.gameEnded = true;
    gameState.gamePaused = true;
    gameState.isInvasionActive = false;
    stopGameRuntime(now);
    clearProjectiles();
}

function gameOver() {
    endGame('lost');
}

function gameWin() {
    endGame('won');
}
