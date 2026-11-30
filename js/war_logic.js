// Geometria w pikselach logicznych, zapisana raz na początku partii.
const COLLISION_GEOMETRY = Object.freeze({ normal: 120, boss: 160, master: 160, projectile: 45, hitInset: 20, contact: 55 });
const ENEMY_TYPES = ['normal', 'boss', 'master'];
function getWaveEnemyMultiplier() {
    const map = getMapDefinition();
    if (gameState.balanceVersion < 2) return map.rows / 5;
    const ramp = Math.min(1, Math.max(0, (gameState.level - 1) / 3));
    return map.rows / 5 + (map.enemyMultiplier - map.rows / 5) * ramp;
}
const enemiesById = new Map();
let indexedEnemies = null;
let indexedEnemyCount = -1;
function findEnemyById(id) {
    if (indexedEnemies !== gameState.activeEnemies || indexedEnemyCount !== gameState.activeEnemies.length) {
        indexedEnemies = gameState.activeEnemies;
        indexedEnemyCount = indexedEnemies.length;
        enemiesById.clear();
        for (const enemy of indexedEnemies) enemiesById.set(enemy.id, enemy);
    }
    return enemiesById.get(id);
}

function handleInvasionStart(now = getGameTime()) {
    if (gameState.gamePaused || gameState.gameEnded || gameState.isInvasionActive) return;
    gameState.isInvasionActive = true;
    gameState.enemiesDefeated = 0;
    const wave = GAME_CONFIG.waves[gameState.level] ?? (gameState.gameMode === 'endless'
        ? { normal: gameState.level * 5, boss: 20 + (gameState.level - 10) * 5 } : null);
    const multiplier = getWaveEnemyMultiplier();
    const queue = [...Array(Math.round(wave.normal * multiplier)).fill('normal'), ...Array(Math.round(wave.boss * multiplier)).fill('boss')];
    // Jawna kolejność losowań, niezależna od implementacji Array.sort().
    for (let i = queue.length - 1; i > 0; i--) {
        const index = Math.floor(gameRandom() * (i + 1));
        [queue[i], queue[index]] = [queue[index], queue[i]];
    }
    const firstBossWave = Object.keys(GAME_CONFIG.waves).find(level => GAME_CONFIG.waves[level].boss > 0);
    const masterCount = Math.round(Math.max(0, gameState.level - firstBossWave) * multiplier);
    for (let i = 0; i < masterCount; i++) {
        queue.splice(Math.floor(gameRandom() * (queue.length + 1)), 0, 'master');
    }
    gameState.totalEnemiesInWave = queue.length;
    const data = { queue, spawned: 0 };
    if (activeMapId !== 'normal') data.rowOffset = Math.floor(gameRandom() * GAME_CONFIG.rows);
    const spawnInterval = gameState.balanceVersion >= 2
        ? Math.max(350, (3000 - gameState.level * 200) / Math.sqrt(multiplier)) : Math.max(500, 3000 - gameState.level * 200);
    scheduleGameTask('wave', spawnInterval, true, data, now);
}

function spawnEnemy(row, type) {
    if (gameState.gamePaused || gameState.gameEnded || !gameState.isInvasionActive ||
        !Number.isInteger(row) || row < 0 || row >= GAME_CONFIG.rows || !ENEMY_TYPES.includes(type)) return;
    const baseHp = GAME_CONFIG.hpValues[type === 'normal' ? 'worm' : 'worm_boss'];
    const healthMultiplier = gameState.gameMode === 'endless' ? 1 + (gameState.level - 1) * 0.05 : 1;
    const hp = (type === 'master' ? baseHp * GAME_CONFIG.bossMasterMultiplier : baseHp) * healthMultiplier;
    gameState.activeEnemies.push({
        id: ++nextEntityId, hp, maxHp: hp, offsetX: 0, row, currentCol: GAME_CONFIG.columns - 1,
        attackTimer: null, type
    });
}

function damageEnemy(enemy, amount) {
    if (gameState.gamePaused || gameState.gameEnded || !enemy || !Number.isFinite(amount) ||
        amount <= 0 || !gameState.activeEnemies.includes(enemy)) return false;

    enemy.hp -= amount;
    if (enemy.hp > 0) return true;

    cancelGameTask(enemy.attackTimer);
    awardScoreForEvent('enemies', enemy.type === 'master' ? 'boss' : enemy.type, enemy.id);
    gameState.activeEnemies = gameState.activeEnemies.filter(candidate => candidate !== enemy);
    gameState.enemiesDefeated++;
    if (gameState.enemiesDefeated >= gameState.totalEnemiesInWave && gameState.activeEnemies.length === 0) {
        handleLevelComplete();
    }
    return true;
}

const occupiedRows = new Set();
const projectileEnemyRows = [];
function updateCannons(now = getGameTime()) {
    occupiedRows.clear();
    for (const enemy of gameState.activeEnemies) occupiedRows.add(enemy.row);
    for (const tile of gameState.tiles) {
        const cannon = tile.object;
        if (cannon?.type === 'cannon' && occupiedRows.has(tile.row) && now >= (cannon.disabledUntil ?? 0) && now - cannon.lastShot >= 1000) {
            cannon.lastShot = now;
            fireCannon(tile);
        }
    }
}

function fireCannon(tile) {
    const level = tile.object?.type === 'cannon' ? tile.object.level ?? 1 : 1;
    const muzzle = cannonMuzzles[level - 1];
    gameState.activeProjectiles.push({
        id: ++nextEntityId, column: tile.column, xOffset: 0, row: tile.row,
        originX: muzzle.x, originY: muzzle.y, diameter: muzzle.diameter,
        damage: GAME_CONFIG.cannonDamagePerLevel[level - 1]
    });
}

function projectileBounds(projectile, tileWidth) {
    // Obrócony kwadrat pocisku dawał prostokąt AABB w getBoundingClientRect().
    const angle = projectile.xOffset * 2 * Math.PI / 180;
    const diameter = projectile.diameter === undefined ? COLLISION_GEOMETRY.projectile : projectile.diameter * tileWidth;
    const halfProjectile = diameter / 2 * (Math.abs(Math.cos(angle)) + Math.abs(Math.sin(angle)));
    const projectileX = (projectile.column + (projectile.originX ?? 0.5)) * tileWidth + projectile.xOffset;
    return { left: projectileX - halfProjectile, right: projectileX + halfProjectile };
}

function projectileHitsEnemy(projectile, enemy, tileWidth, bounds = projectileBounds(projectile, tileWidth)) {
    const halfEnemy = COLLISION_GEOMETRY[enemy.type] / 2;
    const enemyX = (GAME_CONFIG.columns - 0.5) * tileWidth - enemy.offsetX;
    return bounds.right >= enemyX - halfEnemy + COLLISION_GEOMETRY.hitInset && bounds.left <= enemyX + halfEnemy;
}

function updateProjectiles(delta = 1 / 60) {
    const { columnPitch, projectileLimit } = gameState.geometry;
    const { rows, columns, projectileSpeed } = GAME_CONFIG;
    const enemyOrigin = (columns - 0.5) * columnPitch;
    const movement = projectileSpeed * delta * 60;
    const enemiesByRow = projectileEnemyRows;
    for (let row = 0; row < rows; row++) {
        const lane = enemiesByRow[row] ??= { enemies: [], left: [], right: [], minLeft: Infinity, maxRight: -Infinity };
        lane.enemies.length = lane.left.length = lane.right.length = 0;
        lane.minLeft = Infinity;
        lane.maxRight = -Infinity;
    }
    for (const enemy of gameState.activeEnemies) {
        const lane = enemiesByRow[enemy.row];
        const half = COLLISION_GEOMETRY[enemy.type] / 2;
        const x = enemyOrigin - enemy.offsetX;
        const left = x - half + COLLISION_GEOMETRY.hitInset;
        const right = x + half;
        lane.enemies.push(enemy);
        lane.left.push(left);
        lane.right.push(right);
        if (left < lane.minLeft) lane.minLeft = left;
        if (right > lane.maxRight) lane.maxRight = right;
    }
    for (let i = gameState.activeProjectiles.length - 1; i >= 0; i--) {
        const projectile = gameState.activeProjectiles[i];
        projectile.xOffset += movement;
        const lane = enemiesByRow[projectile.row];
        const x = (projectile.column + (projectile.originX ?? 0.5)) * columnPitch + projectile.xOffset;
        let enemy;
        if (lane.enemies.length) {
            const angle = projectile.xOffset * 2 * Math.PI / 180;
            const diameter = projectile.diameter === undefined ? COLLISION_GEOMETRY.projectile : projectile.diameter * columnPitch;
            const half = diameter / 2 * (Math.abs(Math.cos(angle)) + Math.abs(Math.sin(angle)));
            const left = x - half, right = x + half;
            if (right >= lane.minLeft && left <= lane.maxRight) {
                // Kolejność kandydatów pozostaje kolejnością spawnu, także przy nakładaniu wrogów.
                for (let j = 0; j < lane.enemies.length; j++) {
                    const candidate = lane.enemies[j];
                    if (candidate.hp > 0 && right >= lane.left[j] && left <= lane.right[j]) {
                        enemy = candidate;
                        break;
                    }
                }
            }
        }
        if (enemy) {
            damageEnemy(enemy, projectile.damage ?? GAME_CONFIG.cannonDamage);
            if (!gameState.isInvasionActive || gameState.gameEnded) return;
        }
        if (enemy || x > projectileLimit) {
            gameState.activeProjectiles.splice(i, 1);
        }
    }
}

function clearProjectiles() {
    gameState.activeProjectiles = [];
}

function stopEnemyAttack(enemy) {
    cancelGameTask(enemy.attackTimer);
    enemy.attackTimer = null;
}

function attackTile(enemyId, tileId, timerId, now) {
    const enemy = findEnemyById(enemyId);
    const tile = gameState.tiles[tileId];
    if (!gameState.isInvasionActive || !enemy || !tile.object) {
        if (enemy) stopEnemyAttack(enemy);
        else cancelGameTask(timerId);
        return;
    }
    const object = tile.object;
    const baseDamage = enemy.type === 'normal' ? 1 : 2.5;
    const element = gameState.balanceVersion >= 2 ? getEnemyElement(enemy) : 'normal';
    let multiplier = 1;
    if (element === 'fire') multiplier = ['tree', 'seedling', 'woodFence'].includes(object.type) ? 2 : 1.5;
    if (element === 'shadow') multiplier = 1.25;
    if (['earth', 'forest'].includes(element) && object.type === 'stoneWall') multiplier = 1.5;
    if (element === 'poison' && ['cannon', 'quarry'].includes(object.type)) multiplier = 1.5;
    if (['ice', 'electric'].includes(element) && object.type === 'cannon') {
        object.disabledUntil = Math.max(object.disabledUntil ?? 0, now + (element === 'ice' ? 2000 : 1000));
        object.disabledEffect = element;
    }
    object.hp -= (enemy.type === 'master' ? baseDamage * GAME_CONFIG.bossMasterMultiplier : baseDamage) * multiplier;
    object.lastEnemyEffect = element;
    if (object.hp <= 0) {
        tile.object = null;
        stopEnemyAttack(enemy);
    } else {
        object.lastDamagedAt = now;
    }
}

function updateGameLoop(delta, now = getGameTime()) {
    if (gameState.gamePaused || gameState.gameEnded || !gameState.isInvasionActive) return;
    const width = gameState.geometry.tileWidth;
    const columns = GAME_CONFIG.columns;
    const contact = Math.min(COLLISION_GEOMETRY.contact, width / 2);
    const speedMultiplier = 1 + Math.max(0, gameState.level - 5) * gameState.enemySpeedIncreasePerRound;
    for (const enemy of gameState.activeEnemies) {
        const rowStart = enemy.row * columns;
        if (enemy.attackTimer !== null) {
            if (gameState.tiles[rowStart + enemy.currentCol].object) continue;
            stopEnemyAttack(enemy);
        }

        const baseSpeed = enemy.type === 'normal' ? GAME_CONFIG.enemySpeed : GAME_CONFIG.bossSpeed;
        const speed = baseSpeed * speedMultiplier * (gameState.balanceVersion >= 2 ? getMapDefinition().combatSpeedMultiplier : 1);
        enemy.offsetX += speed * delta * 60;
        const newCol = columns - 1 - Math.floor((enemy.offsetX + contact) / width);
        if (newCol < 0) {
            gameOver();
            return;
        }
        for (let col = enemy.currentCol; col >= newCol; col--) {
            const tile = gameState.tiles[rowStart + col];
            if (!tile.object) continue;
            enemy.currentCol = col;
            enemy.offsetX = Math.max(0, (columns - 1 - col) * width - contact);
            enemy.attackTimer = scheduleGameTask('attack', enemy.type === 'normal' ? 1200 : 2500, true,
                { enemyId: enemy.id, tileId: tile.id }, now);
            break;
        }
        if (enemy.attackTimer === null) enemy.currentCol = newCol;
    }
    updateCannons(now);
    if (gameState.activeProjectiles.length) updateProjectiles(delta);
}

function handleLevelComplete() {
    if (!gameState.isInvasionActive || gameState.gameEnded) return;
    gameState.isInvasionActive = false;
    clearProjectiles();
    if (gameState.level >= 10 && gameState.gameMode !== 'endless') gameWin();
    else {
        gameState.level++;
        unlockLawnmower();
        gameState.prepTime = GAME_CONFIG.preparationSeconds;
    }
}
