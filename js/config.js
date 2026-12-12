// ------------------------- Konfiguracja gry -------------------------
const MAP_SIZES = Object.freeze(Object.fromEntries([
    ['normal', 'Normalna', 5, 10], ['large', 'Duża', 6, 12],
    ['veryLarge', 'Bardzo duża', 7, 14], ['huge', 'Ogromna', 8, 16],
    ['gigantic', 'Gigantyczna', 10, 20]
].map(([id, name, rows, columns]) => [id, Object.freeze({ id, name, rows, columns,
    resourceMultiplier: rows * columns / 50, enemyMultiplier: rows * columns / 50,
    combatSpeedMultiplier: Math.sqrt(columns / 10) })])));
let activeMapId = 'normal';
function getMapDefinition(id = activeMapId) {
    if (!Object.hasOwn(MAP_SIZES, id)) throw new TypeError('Nieznana wielkość mapy.');
    return MAP_SIZES[id];
}

const GAME_CONFIG = {
    flowBalance: {
        standardRounds: 15,
        baseStoneCount: 13,
        enemyCountMultiplier: 1.15,
        preparationSeconds: 90,
        preparationByWave: [90, 75, 70, 65, 90, 70, 65, 60, 85, 75],
        startingResources: { seeds: 20, wood: 110, stone: 150 },
        farmHealth: 3,
        earlyEnemyHp: 6,
        playerHitDamage: 3,
        playerHitIntervalMs: 200,
        learningEnemyHp: 8,
        learningBossHp: 24,
        combatProductionMultiplier: 0.75,
        mapPressure: 0.15,
        masterHpMultiplier: 2,
        endlessHpPerRound: 0.025,
        statusEffectRecoveryMs: 5000,
        idleScoreAllowance: 180,
        timeCreditPerKill: 3,
        itemCreditPerTile: 2,
        reserveCreditPerTile: 10,
        reserveCreditPerKill: 5,
        secretBonus: 250,
        treeProductionInterval: 18000,
        quarryProductionInterval: 18000,
        treeWoodPerLevel: [6, 8, 11, 14, 18],
        quarryStonePerLevel: [7, 10, 14, 19, 25],
        producerUpgradeCosts: [25, 45, 75, 110],
        cannonDamagePerLevel: [3, 5, 7, 10, 14],
        cannonUpgradeCosts: [35, 60, 90, 130],
        hpValues: { tree: 10, cannon: 18, woodFence: 24, stoneWall: 35, quarry: 35, worm: 10, worm_boss: 30 },
        cannonHpPerLevel: [18, 22, 27, 33, 40],
        hedgehogHpPerLevel: [35, 50, 70, 95, 125],
        shop: { cannon: { wood: 40, stone: 80 }, woodFence: { wood: 50 }, stoneWall: { stone: 90 } },
        waves: [
            { normal: 5, boss: 0, master: 0 }, { normal: 8, boss: 0, master: 0 },
            { normal: 11, boss: 1, master: 0 }, { normal: 12, boss: 2, master: 0 },
            { normal: 12, boss: 2, master: 0 }, { normal: 18, boss: 3, master: 1 },
            { normal: 22, boss: 4, master: 2 }, { normal: 28, boss: 6, master: 3 },
            { normal: 22, boss: 5, master: 2 }, { normal: 28, boss: 12, master: 8 }
        ],
        waveIntervals: [2800, 2500, 2100, 1500, 2400, 1600, 1400, 1000, 1800, 450],
        wavePacks: [1, 1, 2, 3, 2, 3, 3, 4, 3, 4],
        waveNames: ['Pierwsze kroki', 'Rozbudowa', 'Pierwszy boss', 'Natarcie', 'Odbudowa',
            'Przełamanie', 'Rosnąca presja', 'Oblężenie', 'Przegrupowanie', 'Finał']
    },
    rulesetId: 'farmwars-1',
    freeLocalPurchases: false,
    baseGameSpeed: 1.1,
    removalRefundRate: 0.25,
    preparationSeconds: 120,
    gameSpeeds: Object.freeze([0.75, 1, 1.25, 1.5, 1.75, 2, 2.25, 2.5, 2.75, 3]),
    get rows() { return getMapDefinition().rows; },
    get columns() { return getMapDefinition().columns; },
    tileClassNames: ['game-tile--light', 'game-tile--dark'],
    baseGrassCount: 6,
    grassPerSpawn: 2,
    grassSizeThresholds: [0.25, 0.65],
    baseStoneCount: 11,
    firstWaveStoneLimit: 28,
    spawnIntervals: {
        grass: 10000,
        stone: 25000  
    },
    treeGrowthTime: 15000,
    treeProductionInterval: 15000,
    treeWoodPerLevel: [6, 8, 10, 12, 15],
    quarryProductionInterval: 15000,
    // Wczesne inwestycje w produkcję pozwalają domknąć pełny rozwój przed 10. falą.
    quarryStonePerLevel: [7, 11, 17, 23, 28],
    producerUpgradeCosts: [25, 50, 75, 100],
    treeUpgradeSeedCosts: [4, 8, 12, 16],
    hpValues: { 
        tree: 5, 
        cannon: 10, 
        woodFence: 8, 
        stoneWall: 25,
        quarry: 25,
        worm: 10,
        worm_boss: 30 
    },
    waves: {
        1: { normal: 5, boss: 0 },
        2: { normal: 10, boss: 0 },
        3: { normal: 15, boss: 1 },
        4: { normal: 20, boss: 2 },
        5: { normal: 25, boss: 3 },
        6: { normal: 30, boss: 5 },
        7: { normal: 35, boss: 7 },
        8: { normal: 40, boss: 10 },
        9: { normal: 45, boss: 15 },
        10: { normal: 50, boss: 20 }
    },
    enemySpeed: 0.6875,
    bossSpeed: 0.5625,
    enemySpeedIncreasePerRound: 0.05,
    bossMasterMultiplier: 2.5,
    projectileSpeed: 4, 
    cannonDamage: 3,
    cannonDamagePerLevel: [3, 4, 5, 6, 8],
    cannonUpgradeCosts: [50, 100, 150, 200],
    hedgehogHpPerLevel: [25, 40, 60, 85, 115],
    hedgehogUpgradeCosts: [40, 60, 90, 120],
    lawnmowerIntervals: [4000, 3000, 2000, 1500, 1000],
    lawnmowerUpgradeCosts: [40, 80, 140, 220],
    molePurchaseCost: 50,
    moleUpgradeSeedCosts: [25, 40, 60, 90],
    moleAttackIntervals: [18000, 16000, 14000, 12000, 10000],
    moleAttackChance: 0.5,
    scoring: {
        remaining: { seeds: 3, wood: 2, stone: 1 },
        pointsPerSecond: 1,
        items: { cannon: 10, seedling: 10, woodFence: 10, stoneWall: 10 },
        enemies: { normal: 20, boss: 35 },
        resources: { tree: 12 }
    }
};

function createGameState(balanceVersion = 3) {
    const prepTime = balanceVersion >= 3 ? GAME_CONFIG.flowBalance.preparationSeconds : GAME_CONFIG.preparationSeconds;
    const resourceScale = balanceVersion >= 3 ? GAME_CONFIG.rows / 5 : getMapDefinition().resourceMultiplier;
    const timedStoneDeposits = Math.ceil(prepTime * 1000 / GAME_CONFIG.spawnIntervals.stone) - 1;
    return {
        mapId: activeMapId,
        gameMode: 'standard',
        standardRounds: balanceVersion >= 3 ? GAME_CONFIG.flowBalance.standardRounds : 10,
        waveEnemyCountMultiplier: balanceVersion >= 3 ? GAME_CONFIG.flowBalance.enemyCountMultiplier : 1,
        resourceBonusEnabled: true,
        balanceVersion,
        farmHealth: balanceVersion >= 3 ? GAME_CONFIG.flowBalance.farmHealth : 1,
        breaches: 0,
        nextPlayerHitAt: 0,
        moleAttackAt: 0,
        moleBaseAttackChance: balanceVersion >= 3 ? GAME_CONFIG.moleAttackChance : 0.35,
        lawnmowerEnabled: true,
        lawnmowerLevel: 0,
        lawnmowerRandomState: 1,
        enemySpeedIncreasePerRound: GAME_CONFIG.enemySpeedIncreasePerRound,
        mapRows: GAME_CONFIG.rows,
        mapColumns: GAME_CONFIG.columns,
        resourceSpawnRemainders: { grass: 0, stone: 0 },
        gameStarted: false,
        level: 1,
        seedCount: balanceVersion >= 3 ? Math.round(GAME_CONFIG.flowBalance.startingResources.seeds * GAME_CONFIG.rows / 5) : 0,
        stoneCount: balanceVersion >= 3 ? Math.round(GAME_CONFIG.flowBalance.startingResources.stone * GAME_CONFIG.rows / 5) : 0,
        woodCount: balanceVersion >= 3 ? Math.round(GAME_CONFIG.flowBalance.startingResources.wood * GAME_CONFIG.rows / 5) : 0,
        prepTime,
        firstWaveStoneBonus: Math.max(0, Math.round(GAME_CONFIG.firstWaveStoneLimit * resourceScale) -
            Math.round((balanceVersion >= 3 ? GAME_CONFIG.flowBalance.baseStoneCount : GAME_CONFIG.baseStoneCount) * resourceScale) -
            Math.floor(timedStoneDeposits * resourceScale)),
        gamePaused: true,
        gameEnded: false,
        isInvasionActive: false,
        enemiesDefeated: 0,
        totalEnemiesInWave: 0,
        tiles: [],
        geometry: { tileWidth: 100, columnPitch: 100, projectileLimit: 1000 },
        activeEnemies: [],
        activeProjectiles: [],
        tutorialVisible: false,
        tutorialStep: 0,
        tutorialCompleted: false,
        gameSpeed: 1
    };
}

const gameState = createGameState();

function balanceValue(key) {
    return gameState.balanceVersion >= 3 && Object.hasOwn(GAME_CONFIG.flowBalance, key)
        ? GAME_CONFIG.flowBalance[key] : GAME_CONFIG[key];
}

function getPreparationSeconds(level = gameState.level) {
    if (gameState.balanceVersion < 3) return GAME_CONFIG.preparationSeconds;
    return GAME_CONFIG.flowBalance.preparationByWave[Math.min(9, (level - 1) % 10)];
}

function getResourceMapMultiplier() {
    return gameState.balanceVersion >= 3 ? GAME_CONFIG.rows / 5 : getMapDefinition().resourceMultiplier;
}

function getEffectiveGameSpeed(speed = gameState.gameSpeed) {
    return Number((speed * GAME_CONFIG.baseGameSpeed).toFixed(6));
}

function getStoredGameSpeed() {
    const stored = safeGetStoredValue('gameSpeed');
    const speed = stored === null ? 1 : Number(stored);
    return GAME_CONFIG.gameSpeeds.includes(speed) ? speed : 1;
}

function getGameDifficulty(speed = gameState.gameSpeed) {
    if (speed === 0.75) return 'Easy';
    if (speed <= 1.5) return 'Normal';
    if (speed <= 2.25) return 'Hard';
    return 'Very Hard';
}

let localIdSequence = 0;

function createLocalId(prefix) {
    if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
    if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
        const bytes = crypto.getRandomValues(new Uint8Array(16));
        return `${prefix}-${Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')}`;
    }
    // Zgodność ze starszymi przeglądarkami; identyfikator lokalny, nie token dostępu.
    return `${prefix}-${Date.now().toString(36)}-${++localIdSequence}-${Math.random().toString(36).slice(2)}`;
}

function safeGetStoredValue(key) {
    try {
        return window.localStorage.getItem(key);
    } catch (error) {
        return null;
    }
}

function safeSetStoredValue(key, value) {
    try {
        window.localStorage.setItem(key, String(value));
    } catch (error) {
        // Gra działa również wtedy, gdy przeglądarka blokuje localStorage.
    }
}

const shopItems = {
    cannon: { wood: 60, stone: 120 },
    seedling: { seeds: 20 },
    woodFence: { wood: 100 },
    stoneWall: { stone: 120 },
    quarry: { stone: 30, wood: 50 }
};


GAME_CONFIG.hpColors = {
    high: '#2ecc71',   
    medium: '#f1c40f', 
    low: '#e74c3c'    
};

const itemImages = {
    cannon: 'assets/images/cannon_lvl_1.webp',
    seedling: 'assets/images/seedling.webp',
    tree: 'assets/images/tree_lvl_1.webp',
    woodFence: 'assets/images/woodFence.webp',
    stoneWall: 'assets/images/hedgehog_lvl_1.webp',
    quarry: 'assets/images/quarry_lvl_1.webp',
    cannonball: 'assets/images/cannonball.webp' 
};

const bossMasterImage = 'assets/images/worm_boss_master.webp';
const quarryLevelImages = [1, 2, 3, 4, 5].map(level => `assets/images/quarry_lvl_${level}.webp`);
const treeLevelImages = [1, 2, 3, 4, 5].map(level => `assets/images/tree_lvl_${level}.webp`);
const hedgehogLevelImages = [1, 2, 3, 4, 5].map(level => `assets/images/hedgehog_lvl_${level}.webp`);
const cannonLevelImages = [1, 2, 3, 4, 5].map(level => `assets/images/cannon_lvl_${level}.webp`);
// Coordinates within the square tile, including each image's transparent margins.
const cannonMuzzles = [
    { x: 0.71, y: 0.407, diameter: 0.10 },
    { x: 0.735, y: 0.395, diameter: 0.11 },
    { x: 0.78, y: 0.384, diameter: 0.12 },
    { x: 0.811, y: 0.369, diameter: 0.14 },
    { x: 0.895, y: 0.337, diameter: 0.16 }
];
const wormSkinImages = [1, 2, 3, 4, 5, 6].map(version => `assets/images/worm_ver_${version}.webp`);
const bossSkinImages = [1, 2, 3, 4, 5].map(version => `assets/images/worm_boss_ver_${version}.webp`);

function getEnemyImage(enemy) {
    if (enemy.type === 'master') return bossMasterImage;
    const skins = enemy.type === 'boss' ? bossSkinImages : wormSkinImages;
    // Skin zależy od ID, więc wczytanie zapisu nie zmienia wyglądu ani losowania fal.
    return skins[getEnemySkinIndex(enemy)];
}

function getEnemySkinIndex(enemy) {
    if (enemy.skinIndex !== undefined) return enemy.skinIndex;
    const count = enemy.type === 'boss' ? bossSkinImages.length : wormSkinImages.length;
    const mixedId = Math.imul(enemy.id, 0x9e3779b1);
    return ((mixedId ^ (mixedId >>> 16)) >>> 0) % count;
}

function getEnemyElement(enemy) {
    if (enemy.type === 'master') return 'shadow';
    return (enemy.type === 'boss'
        ? ['shadow', 'earth', 'ice', 'poison', 'fire']
        : ['normal', 'ice', 'forest', 'electric', 'fire', 'shadow'])[getEnemySkinIndex(enemy)];
}

const ENEMY_EFFECT_LABELS = { normal: 'Zwykły', ice: 'Lód: zamraża armatę na 2 s',
    fire: 'Ogień: +50% obrażeń, podwójne przeciw drewnu', forest: 'Leśny: +50% obrażeń przeciw jeżom',
    electric: 'Prąd: zakłóca armatę na 1 s', shadow: 'Mrok: +25% obrażeń',
    earth: 'Ziemia: +50% obrażeń przeciw jeżom', poison: 'Kwas: +50% obrażeń przeciw maszynom' };

function getBuildingImage(type, level = 1) {
    if (type === 'stoneWall') return hedgehogLevelImages[level - 1] ?? itemImages.stoneWall;
    if (type === 'cannon') return cannonLevelImages[level - 1] ?? itemImages.cannon;
    if (type === 'quarry') return quarryLevelImages[level - 1] ?? itemImages.quarry;
    if (type === 'tree') return treeLevelImages[level - 1] ?? itemImages.tree;
    return itemImages[type];
}
