import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createEngine } from '../netlify/server/engine.mjs';
import { replayResult } from '../server/engine.mjs';
import { rulesVersion as oldVersion } from '../server/legacy/pre-flow-update.mjs';
const require = createRequire(import.meta.url);
const { createGame } = require('./game-harness.cjs');
const { simulateBalance } = require('./balance-simulation.cjs');
const game = () => { const result=createGame({}, {balanceVersion:3});result.start();return result; };

test('v3: od początku można zbudować drzewo, kamieniołom i armatę', () => {
    const g=game();
    assert.equal(g.run('gameState.balanceVersion'),3);
    assert.equal(g.run('gameState.prepTime'),90);
    assert.equal(g.run("['seedling','quarry','cannon'].every(item=>{const tile=gameState.tiles.find(t=>!t.object);return placeItem(tile.id,item);})"),true);
});

test('v3: trzy punkty ochrony; przebicie nie daje punktów za zabicie', () => {
    const g=game();
    g.run('gameState.tiles.forEach(t=>t.object=null);gameTimers.clear();gameState.isInvasionActive=true;gameState.totalEnemiesInWave=10;');
    for(let i=0;i<3;i++){
        g.run("spawnEnemy(0,'normal');gameState.activeEnemies.at(-1).offsetX=5000;updateGameLoop(0.01,0);");
        assert.equal(g.run('gameState.farmHealth'),2-i);
        assert.equal(g.run('gameState.gameEnded'),i===2);
    }
    assert.equal(g.run('scoreState.enemiesDefeated'),0);
    assert.equal(g.run('gameState.breaches'),3);
    assert.doesNotThrow(()=>g.run('restoreGameView(exportGameState());'));
});

test('v3: próg ręcznych trafień rośnie stopniowo, bez osłabiania gracza w rundzie 3', () => {
    const e=createEngine(42);
    const hits=JSON.parse(e.run(`JSON.stringify(Array.from({length:6},(_,i)=>{
        gameState.level=i+1;gameState.isInvasionActive=true;spawnEnemy(0,'normal');
        return Math.ceil(gameState.activeEnemies.at(-1).hp/GAME_CONFIG.flowBalance.playerHitDamage);}));`));
    assert.deepEqual(hits,[2,2,3,3,4,4]);
});

test('v3: autoclicker nie omija czasu odnowienia ataku', () => {
    const e=createEngine(42);
    const accepted=e.run(`gameState.isInvasionActive=true;spawnEnemy(0,'normal');
        const target=gameState.activeEnemies[0];target.hp=target.maxHp=100;
        let accepted=0;for(let i=0;i<1000;i++)if(applyGameAction({type:'hit',enemyId:target.id}))accepted++;
        accepted;`);
    assert.equal(accepted,1);
    assert.equal(e.run('gameState.activeEnemies[0].hp'),97);
    e.run('advanceGameTo(200/getEffectiveGameSpeed());');
    assert.equal(e.run('applyGameAction({type:\'hit\',enemyId:gameState.activeEnemies[0].id})'),true);
});

test('v3: cykl napięcia i odpoczynku, pierwszy Master w rundzie 6', () => {
    const e=createEngine(42);
    const waves=JSON.parse(e.run(`JSON.stringify(Array.from({length:10},(_,i)=>{
        gameState.level=i+1;const w=getWaveDefinition();return {...w,pressure:(w.normal+w.boss+w.master)/getWaveSpawnInterval()};}));`));
    assert.ok(waves[3].pressure>waves[2].pressure);
    assert.ok(waves[4].pressure<waves[3].pressure);
    assert.ok(waves[7].pressure>waves[6].pressure);
    assert.ok(waves[8].pressure<waves[7].pressure);
    assert.ok(waves[9].pressure>waves[8].pressure);
    assert.ok(waves.slice(0,5).every(w=>w.master===0));
    assert.equal(waves[5].master,1);
});

test('v3: większa mapa nie rozrzedza napływu na linię; Masterzy tworzą końcową grupę', () => {
    let previous=0;
    for(const map of ['normal','large','veryLarge','huge','gigantic']){
        const e=createEngine(42,1,'formation',map);
        const pressure=e.run('gameState.level=10;1000/getWaveSpawnInterval()/GAME_CONFIG.rows;');
        assert.ok(pressure>=previous);previous=pressure;
        e.run('handleInvasionStart();');
        assert.equal(e.run(`const queue=[...gameTimers.values()].find(t=>t.type==='wave').data.queue;
            const masters=Math.round(getWaveDefinition().master*getWaveEnemyMultiplier());
            queue.slice(-masters).every(type=>type==='master')&&queue.slice(0,-masters).every(type=>type!=='master');`),true);
    }
});

test('v3: produkcja, koszty ulepszeń i naprawy odpowiadają wspólnej konfiguracji', () => {
    const g=game();
    g.run("gameState.tiles.forEach(t=>t.object=null);gameState.stoneCount=10000;gameState.woodCount=10000;placeItem(0,'cannon');");
    for(let level=1;level<=5;level++){
        assert.equal(g.run('gameState.tiles[0].object.hp'),[18,22,27,33,40][level-1]);
        g.run('fireCannon(gameState.tiles[0]);');
        assert.equal(g.run('gameState.activeProjectiles.at(-1).damage'),[3,5,7,10,14][level-1]);
        assert.doesNotThrow(()=>g.run('restoreGameView(exportGameState());'));
        if(level<5)g.run('upgradeBuilding(0,gameState.tiles[0].object.id);');
    }
    g.run('gameState.tiles[0].object.hp=39;');
    assert.ok(g.run('getBuildingRepair(gameState.tiles[0].object).cost')<10);
    assert.equal(g.run('getProductionYield(10)'),10);
    g.run('gameState.isInvasionActive=true;');
    assert.equal(g.run('getProductionYield(10)'),7);
});

test('v3: lód nie może odnawiać zamrożenia bez końca', () => {
    const g=game();
    g.run(`gameState.level=5;gameState.isInvasionActive=true;spawnEnemy(0,'normal');
        const enemy=gameState.activeEnemies[0];enemy.skinIndex=1;
        gameState.tiles[0].object=createBoardObject('cannon',{hp:18,lastShot:0,level:1});
        attackTile(enemy.id,0,null,1000);attackTile(enemy.id,0,null,2500);`);
    assert.equal(g.run('gameState.tiles[0].object.disabledUntil'),3000);
    assert.equal(g.run('gameState.tiles[0].object.effectResistUntil'),6000);
    g.run('updateCannons(3000);');
    assert.equal(g.run('gameState.activeProjectiles.length'),1);
});

test('v3: bezczynność, zapasy i budowanie w kółko mają ograniczony bonus', () => {
    const g=game();
    g.run("for(let id=1;id<=1000;id++)awardScoreForEvent('items','cannon',id);gameState.seedCount=gameState.woodCount=gameState.stoneCount=1000000;finishScore('lost',600000);");
    assert.equal(g.run('scoreState.itemsCrafted'),100);
    assert.equal(g.run('scoreState.points.time'),180);
    assert.equal(g.run('scoreState.points.remaining'),600);
    assert.equal(g.run('getScoreSummary().schemaVersion'),5);
    assert.doesNotThrow(()=>g.run('validateScoreSummary(getScoreSummary());'));
});

test('v3: sekret jest małym jednorazowym bonusem, a nie głównym źródłem punktów', () => {
    const g=game();
    assert.equal(g.run('awardFarmSecretBonus()'),true);
    assert.equal(g.run('awardFarmSecretBonus()'),false);
    assert.equal(g.run('scoreState.points.secret'),250);
    g.run("gameOver();");
    assert.doesNotThrow(()=>g.run('validateScoreSummary(getScoreSummary());'));
});

test('v3: nowy ranking oddziela stare premie, a archiwum zachowuje stare wyniki', async () => {
    const g=game();
    g.run(`rankingRepository.getHistory=async()=>[
        {schemaVersion:4,playerId:'a',totalScore:1000,mapId:'normal',gameMode:'standard'},
        {schemaVersion:5,playerId:'a',totalScore:100,mapId:'normal',gameMode:'standard'}];`);
    assert.equal((await g.run("rankingRepository.getLeaderboard('normal','standard')"))[0].totalScore,100);
    assert.equal((await g.run("rankingRepository.getLeaderboard('normal','standard','legacy')"))[0].totalScore,1000);
    assert.equal((await g.run('rankingRepository.getHistory()')).length,2);
});

test('v3: pięć map i dziesięć prędkości zachowują ten sam stan w czasie gry', () => {
    for(const map of ['normal','large','veryLarge','huge','gigantic']){
        let reference;
        for(const speed of [0.75,1,1.25,1.5,1.75,2,2.25,2.5,2.75,3]){
            const e=createEngine(42,speed,'time-invariant',map);
            const state=JSON.parse(e.run(`advanceGameTo(60000/getEffectiveGameSpeed());
                const snapshot=JSON.parse(JSON.stringify(gameState));delete snapshot.gameSpeed;JSON.stringify(snapshot);`));
            if(reference)assert.deepEqual(state,reference,`${map} ${speed}`);else reference=state;
        }
    }
});

test('v2: rozpoczęta partia jest weryfikowana przez zachowany silnik v2', () => {
    const result=simulateBalance(1,{balanceVersion:2,captureReplay:true});
    const summary=replayResult({seed:1,initial_speed:1,client_run_id:'v2',map_id:'normal',rules_version:oldVersion,
        created_at:new Date(Date.now()-86400000)},result.replay);
    assert.equal(summary.totalScore,result.summary.totalScore);
    assert.deepEqual(summary.points,result.summary.points);
});
