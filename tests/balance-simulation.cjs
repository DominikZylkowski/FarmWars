const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const scripts = ['config', 'score', 'runtime', 'game_model', 'war_logic']
    .map(name => fs.readFileSync(path.join(__dirname, '../js', `${name}.js`), 'utf8')).join('\n');

// Uses real game actions, prices, production, combat and timers. No free resources,
// enemy stalling or state restoration. At most four enemy clicks per real second
// and one construction/upgrade action per second; deposits are collected each second.
// Collection is idealized: every available deposit is picked up at that interval.
function simulateBalance(seed, options = {}) {
    const context = vm.createContext({ options, seed, verificationSteps: 0, verificationDeadline: Infinity });
    vm.runInContext(options.legacy ? require('./legacy-combat-source.cjs').legacySource : scripts, context);
    return JSON.parse(vm.runInContext(`
        if (options.grassPerSpawn) GAME_CONFIG.grassPerSpawn = options.grassPerSpawn;
        if (options.previousRules) {
            GAME_CONFIG.flowBalance.baseStoneCount = 11;
            GAME_CONFIG.flowBalance.standardRounds = 10;
            GAME_CONFIG.flowBalance.enemyCountMultiplier = 1;
            GAME_CONFIG.moleAttackChance = 0.35;
        }
        if (options.enemySpeedIncreasePerRound !== undefined) GAME_CONFIG.enemySpeedIncreasePerRound = options.enemySpeedIncreasePerRound;
        if (options.quarryYield) GAME_CONFIG.quarryStonePerLevel = options.quarryYield;
        if (options.treeSeedCosts) {
            GAME_CONFIG.treeUpgradeSeedCosts = options.treeSeedCosts;
        }
        initializeGameModel(seed, 1700000000000, { mapId: options.mapId ?? 'normal', gameSpeed: options.gameSpeed ?? 1, gameMode: options.gameMode, balanceVersion: options.balanceVersion ?? 3 });
        // Tylko regresja dawnej geometrii widoku; produkcyjny silnik tego nie przyjmuje.
        if (options.projectileLimit !== undefined) gameState.geometry.projectileLimit = options.projectileLimit;
        if (options.balanceVersion !== undefined) gameState.balanceVersion = options.balanceVersion;
        if (options.lawnmowerEnabled !== undefined) gameState.lawnmowerEnabled = options.lawnmowerEnabled;
        else if (options.resourceBonusEnabled === false || options.enemySpeedIncreasePerRound === 0) gameState.lawnmowerEnabled = false;
        if (options.resourceBonusEnabled !== undefined) gameState.resourceBonusEnabled = options.resourceBonusEnabled;
        gameState.gameStarted = true;
        startScore('balance');
        setSimulationPaused(false, 0);
        const initialResources = {
            grass: gameState.tiles.filter(tile => tile.object?.type === 'grass').length,
            stone: gameState.tiles.filter(tile => tile.object?.type === 'stone').length,
            seedsAvailable: gameState.tiles.reduce((sum, tile) => sum + (tile.object?.type === 'grass' ? tile.object.size : 0), 0),
            stoneAvailable: gameState.tiles.reduce((sum, tile) => sum + (tile.object?.type === 'stone' ? tile.object.size : 0), 0)
        };
        const rows = Array.from({ length: GAME_CONFIG.rows }, (_, row) => row * GAME_CONFIG.columns);
        const trees = rows.map(start => start);
        const quarries = rows.map(start => start + 1);
        const cannonColumns = options.cannonColumns ?? 2;
        const cannons = options.strategy ? Array.from({length:cannonColumns}, (_, i) => rows.map(start => start + 2 + i)).flat()
            : rows.flatMap(start => Array.from({length:cannonColumns}, (_, i) => start + 2 + i));
        const walls = rows.map(start => start + 2 + cannonColumns);
        let firstMax = null;
        let finalPreparation = null;
        let lastPreparation = null;
        let hits = 0;
        let exploitStep = 0;
        const milestones = {};
        const preparations = [];
        const events = [];
        const waveStats = {};
        const trackedBuildings = new Map();
        const activity = { built: 0, upgraded: 0, removed: 0, lost: 0, idleMs: 0 };
        let lastActionAt = 0;
        let lastSampleAt = 0;
        let observedWave = 1;
        function sampleWave(real) {
            if (!options.audit) return;
            const wave = gameState.level;
            if (wave !== observedWave && waveStats[observedWave]) waveStats[observedWave].finishedAt = real / 1000;
            observedWave = wave;
            const stats = waveStats[wave] ??= { wave, startedAt: real / 1000, combatStartedAt: null, hits: 0, peakEnemies: 0 };
            if (real > lastSampleAt) {
                if (real-lastActionAt>1000) activity.idleMs += real-lastSampleAt;
                lastSampleAt=real;
            }
            for (const [id, built] of trackedBuildings) {
                if (gameState.tiles[built.tileId].object?.id !== id) {
                    trackedBuildings.delete(id);activity.lost++;stats.lost=(stats.lost??0)+1;
                }
            }
            if (gameState.isInvasionActive && stats.combatStartedAt === null) stats.combatStartedAt = real / 1000;
            stats.peakEnemies = Math.max(stats.peakEnemies, gameState.activeEnemies.length);
            stats.stone = gameState.stoneCount;
            stats.wood = gameState.woodCount;
            stats.cannons = gameState.tiles.filter(t => t.object?.type === 'cannon').length;
            stats.upgrades=activity.upgraded;stats.lostTotal=activity.lost;stats.idleSeconds=activity.idleMs/1000;
            stats.farmHealth=gameState.farmHealth;stats.breaches=gameState.breaches;
            stats.defenseValue=[...trackedBuildings.values()].filter(b=>['cannon','woodFence','stoneWall'].includes(b.type))
                .reduce((sum,b)=>({wood:sum.wood+b.wood,stone:sum.stone+b.stone}),{wood:0,stone:0});
            if (gameState.gameEnded) stats.finishedAt = currentRealTime / 1000;
        }
        function act(action) {
            const wave = gameState.level;
            const object=gameState.tiles[action.tileId]?.object;
            const upgrade=options.audit && action.type==='upgrade' ? getProducerUpgrade(object) : null;
            const applied = applyGameAction(action);
            if(applied && options.audit){
                lastActionAt=currentRealTime;
                if(action.type==='place'){
                    const placed=gameState.tiles[action.tileId].object;activity.built++;
                    trackedBuildings.set(placed.id,{tileId:action.tileId,type:placed.type,wood:placed.placementCost?.wood??0,stone:placed.placementCost?.stone??0});
                }
                if(action.type==='upgrade'){
                    activity.upgraded++;const built=trackedBuildings.get(action.objectId);
                    if(built && ['wood','stone'].includes(upgrade?.resource))built[upgrade.resource]+=upgrade.cost;
                }
                if(action.type==='remove'){activity.removed++;trackedBuildings.delete(object.id);}
            }
            if (applied && options.audit && action.type === 'hit' && waveStats[wave]) waveStats[wave].hits++;
            if (applied && options.captureReplay) events.push({ ...action, at: scoreState.activeTimeMs });
            return applied;
        }
        function buy(ids, type) {
            for (const id of ids) {
                if (!gameState.tiles[id].object && act({ type: 'place', tileId: id, item: type })) return true;
            }
            return false;
        }
        function upgrade(ids) {
            const ordered = [...ids].sort((a, b) =>
                (gameState.tiles[a].object?.level ?? 1) - (gameState.tiles[b].object?.level ?? 1));
            for (const id of ordered) {
                const object = gameState.tiles[id].object;
                if (object && act({ type: 'upgrade', tileId: id, objectId: object.id })) return true;
            }
            return false;
        }
        function isMaxed() {
            return [...trees, ...quarries, ...cannons].every(id => gameState.tiles[id].object?.level === 5) &&
                walls.every(id => gameState.tiles[id].object?.type === 'stoneWall');
        }
        function report(real) {
            return { realSeconds: real / 1000, wave: gameState.level, preparation: !gameState.isInvasionActive,
                maxed: isMaxed(), stone: gameState.stoneCount, seeds: gameState.seedCount, wood: gameState.woodCount,
                farmHealth: gameState.farmHealth, breaches: gameState.breaches,
                trees: trees.map(id => gameState.tiles[id].object?.level ?? 0),
                quarries: quarries.map(id => gameState.tiles[id].object?.level ?? 0),
                cannons: cannons.map(id => gameState.tiles[id].object?.level ?? 0) };
        }
        function build() {
            if (options.strategy && options.strategy !== 'economy') return buildStrategy();
            if (options.maintainDefense) {
                for (const id of [...walls, ...cannons]) {
                    const object = gameState.tiles[id].object;
                    if (object && object.hp < getBuildingMaxHp(object) * 0.75 &&
                        act({ type: 'repair', tileId: id, objectId: object.id })) return;
                }
            }
            for (const id of walls) {
                const object = gameState.tiles[id].object;
                if (object && object.hp <= 12.5 && act({ type: 'repair', tileId: id, objectId: object.id })) return;
            }
            const economyEnabled = gameState.level >= (options.economyDelayWave ?? 1);
            if (economyEnabled) {
                if (options.defenseFirst && gameState.level >= 2 &&
                    quarries.some(id => gameState.tiles[id].object?.type === 'quarry') &&
                    trees.filter(id => gameState.tiles[id].object?.type === 'tree').length >= 2 &&
                    cannons.filter(id => gameState.tiles[id].object?.type === 'cannon').length < GAME_CONFIG.rows) {
                    buy(cannons, 'cannon');
                    return;
                }
                if (buy(trees, 'seedling') || buy(quarries, 'quarry')) return;
                if (options.lawnmowerUpgrades && gameState.level >= 4 && gameState.lawnmowerLevel === 0 && act({ type: 'upgradeLawnmower' })) return;
                if (options.defenseFirst && gameState.level >= 2 && buy(cannons, 'cannon')) return;
                if (upgrade(trees) || upgrade(quarries)) return;
            }
            if (buy(cannons, 'cannon') || buy(walls, 'stoneWall') || upgrade(cannons)) return;
            if (options.maintainDefense && upgrade(walls)) return;
            if (options.lawnmowerUpgrades && gameState.lawnmowerLevel > 0 && act({ type: 'upgradeLawnmower' })) return;
        }
        function buildStrategy() {
            if(options.strategy==='exploit' && ++exploitStep%3===0){
                const tile=gameState.tiles.find(t=>t.object?.type==='seedling');
                if(tile && act({type:'remove',tileId:tile.id}))return;
            }
            const objects = ids => ids.map(id => gameState.tiles[id].object).filter(Boolean);
            const treeCount = objects(trees).filter(o=>o.type==='tree'||o.type==='seedling').length;
            const quarryCount = objects(quarries).length;
            const cannonCount = objects(cannons).length;
            if (!treeCount && buy(trees,'seedling')) return;
            if (options.strategy==='defense' && !cannonCount && buy(cannons,'cannon')) return;
            if (!quarryCount && buy(quarries,'quarry')) return;
            if (!cannonCount && buy(cannons,'cannon')) return;
            for (const id of [...walls,...cannons]) {
                const object=gameState.tiles[id].object;
                if (object && object.hp < getBuildingMaxHp(object)*0.6 && act({type:'repair',tileId:id,objectId:object.id})) return;
            }
            const goal=Math.min(GAME_CONFIG.rows, Math.ceil((1+Math.floor(Math.max(0,gameState.level-2)/3))*GAME_CONFIG.rows/5));
            if(treeCount<goal && buy(trees,'seedling'))return;
            if(quarryCount<goal && buy(quarries,'quarry'))return;
            const economyLevel=Math.min(4,1+Math.floor(gameState.level/3));
            const improve=ids=>upgrade(ids.filter(id=>(gameState.tiles[id].object?.level??5)<economyLevel));
            if(options.strategy!=='defense' && (improve(trees)||improve(quarries)))return;
            if(options.strategy==='upgrade' && cannonCount>=GAME_CONFIG.rows && upgrade(cannons))return;
            if(options.strategy==='mixed' && cannonCount>=GAME_CONFIG.rows &&
                upgrade(cannons.filter(id=>(gameState.tiles[id].object?.level??5)<Math.ceil(gameState.level/3))))return;
            if(options.strategy==='turtle' && (buy(walls,'stoneWall')||upgrade(walls)))return;
            if(buy(cannons,'cannon'))return;
            if(buy(walls,options.strategy==='swarm'?'woodFence':'stoneWall'))return;
            if(options.strategy!=='swarm' && upgrade(cannons))return;
            if(improve(trees)||improve(quarries))return;
            if(options.strategy!=='swarm' && upgrade(walls))return;
            if(options.lawnmowerUpgrades && act({type:'upgradeLawnmower'}))return;
        }
        let real = 0;
        for (real = 250; real <= (options.maxRealTimeMs ?? 3600000) && !gameState.gameEnded; real += 250) {
            advanceGameTo(real);
            sampleWave(real);
            if (gameState.gameEnded) break;
            if (real > (options.playUntilMs ?? Infinity) || gameState.level > (options.stopActionsAfterWave ?? Infinity)) continue;
            if (real % (options.collectionInterval ?? 1000) === 0) {
                let collected = 0;
                for (const tile of gameState.tiles) {
                    if (collected >= (options.collectionLimit ?? Infinity)) break;
                    if (['grass', 'stone'].includes(tile.object?.type) && act({ type: 'collect', tileId: tile.id })) collected++;
                }
            }
            if (real % 1000 === 0 && (!options.mistakes || (real/1000+seed)%4!==0)) {
                build();
                for (const type of ['seedling', 'tree', 'quarry', 'cannon']) {
                    if (!milestones[type] && gameState.tiles.some(tile => tile.object?.type === type)) {
                        milestones[type] = { realSeconds: real / 1000, simulationSeconds: getGameTime() / 1000, wave: gameState.level };
                    }
                }
            }
            const enemy = [...gameState.activeEnemies].sort((a, b) => b.offsetX - a.offsetX)[0];
            if (enemy && (!options.mistakes || (Math.floor(real/1000)+seed)%5!==0) && gameState.level <= (options.clickUntilWave ?? Infinity) && real % (options.clickInterval ?? 250) === 0) { act({ type: 'hit', enemyId: enemy.id }); hits++; }
            sampleWave(real);
            if (gameState.gameEnded) break;
            if (!firstMax && isMaxed()) firstMax = report(real);
            if (!gameState.isInvasionActive && !preparations.some(entry => entry.wave === gameState.level)) preparations.push(report(real));
            if (gameState.level === 10 && !gameState.isInvasionActive) {
                finalPreparation ??= report(real);
                lastPreparation = report(real);
            }
        }
        JSON.stringify({ seed, status: scoreState.status, initialResources, preparations, firstMax, finalPreparation, lastPreparation, hits, milestones,
            end: report(currentRealTime),
            ...(options.audit ? { waveStats: Object.values(waveStats), activity,
                failureReason: scoreState.status==='lost'?'Przebicie linii i utrata ochrony farmy':null } : {}),
            ...(options.captureReplay ? { replay: { events, endMs: scoreState.activeTimeMs }, summary: getScoreSummary() } : {}) });
    `, context));
}

module.exports = { simulateBalance };
