const test = require('node:test');
const assert = require('node:assert/strict');
const { createGame } = require('./game-harness.cjs');

test('trawa daje średnio 12% więcej nasion, stary zapis zachowuje poprzedni plon', () => {
    const game = createGame(); game.start();
    const total = version => game.run(`gameState.balanceVersion=${version};let seedYield${version}=0;
        for(let i=0;i<1000;i++){gameState.tiles.forEach(t=>t.object=null);
            let rollIndex=0;gameRandom=()=>++rollIndex===1?0:(i+0.5)/1000;
            spawnRandomResource('grass');seedYield${version}+=gameState.tiles[0].object.size;}
        seedYield${version};`);
    assert.equal(total(1), 1875);
    assert.equal(total(2), 2100);
});

test('zakup kreta: blokada do rundy 4, pełna cena, jeden timer i zapis', () => {
    const game = createGame(); game.start();
    game.run('gameState.seedCount=1000;');
    assert.equal(game.run('upgradeLawnmower()'), false);
    game.run('gameState.level=4;unlockLawnmower();');
    assert.equal(game.run('gameState.lawnmowerLevel'), 0);
    assert.equal(game.run('upgradeLawnmower()'), true);
    assert.equal(game.run('gameState.seedCount'), 950);
    game.run('unlockLawnmower();restoreGameView(exportGameState());');
    assert.equal(game.run("[...gameTimers.values()].filter(t=>t.type==='lawnmower').length"), 1);
    assert.equal(game.run('gameState.lawnmowerLevel'), 1);
});

test('efekty zgodne z grafiką: lód i prąd blokują strzelanie, ogień uszkadza drewno', () => {
    for (const [element, duration] of [['ice', 2000], ['electric', 1000]]) {
        const game = createGame(); game.start();
        game.run(`gameState.tiles.forEach(t=>t.object=null);gameState.isInvasionActive=true;
            for(let i=0;i<60;i++)spawnEnemy(0,'normal');
            const attacker=gameState.activeEnemies.find(e=>getEnemyElement(e)==='${element}');
            const tile=gameState.tiles[0];tile.object=createBoardObject('cannon',{hp:100,lastShot:0,level:1});
            attackTile(attacker.id,tile.id,null,1000);renderGameState();`);
        assert.equal(game.run('tile.object.disabledUntil'), 1000 + duration);
        game.run('updateCannons(1000);');
        assert.equal(game.run('gameState.activeProjectiles.length'), 0);
        game.run(`updateCannons(${1000 + duration});`);
        assert.equal(game.run('gameState.activeProjectiles.length'), 1);
        game.run('restoreGameView(exportGameState());');
        assert.equal(game.run('gameState.tiles[0].object.disabledEffect'), element);
    }
    const game = createGame(); game.start();
    game.run(`gameState.isInvasionActive=true;for(let i=0;i<60;i++)spawnEnemy(0,'normal');
        const fire=gameState.activeEnemies.find(e=>getEnemyElement(e)==='fire');
        gameState.tiles[0].object=createBoardObject('woodFence',{hp:8});attackTile(fire.id,0,null,1000);`);
    assert.equal(game.run('gameState.tiles[0].object.hp'), 6);
});

test('kret losowo zabiera jednego wroga, ma cooldown, animację i odporność Mastera', () => {
    const game = createGame(); game.start();
    game.run(`gameState.level=4;gameState.seedCount=50;upgradeLawnmower();gameState.isInvasionActive=true;
        gameState.tiles.forEach(t=>t.object=null);spawnEnemy(0,'normal');spawnEnemy(1,'master');
        gameState.totalEnemiesInWave=2;
        for(let i=0;i<100&&gameState.activeEnemies.length===2;i++){gameState.moleAttackAt=0;collectWithLawnmower();}
        renderGameState();`);
    assert.equal(game.run('gameState.activeEnemies.length'), 1);
    assert.equal(game.run('gameState.activeEnemies[0].type'), 'master');
    assert.equal(game.run('moleCollectionViews.some(v=>v.type===\'enemy\')'), true);
    game.run('collectWithLawnmower();');
    assert.equal(game.run('gameState.activeEnemies.length'), 1);
    assert.ok(game.run('gameState.moleAttackAt > getGameTime()'));
    assert.equal(game.run('gameState.enemiesDefeated'), 1);
    assert.equal(game.run('getScoreSummary().points.enemies'), 20);
});

test('nowy kret nie zbiera trawy i kamienia; wszystkie ulepszenia kosztują nasiona', () => {
    const game = createGame(); game.start();
    game.run(`gameState.level=4;gameState.seedCount=265;gameState.stoneCount=123;
        upgradeLawnmower();for(let i=0;i<4;i++)upgradeLawnmower();
        gameState.tiles.forEach(t=>t.object=null);
        gameState.tiles[0].object=createBoardObject('grass',{hp:0,size:3});
        gameState.tiles[1].object=createBoardObject('stone',{hp:0,size:3});
        collectWithLawnmower();`);
    assert.equal(game.run('gameState.lawnmowerLevel'), 5);
    assert.equal(game.run('gameState.seedCount'), 0);
    assert.equal(game.run('gameState.stoneCount'), 123);
    assert.equal(game.run('gameState.tiles.filter(t=>t.object).length'), 2);
    assert.equal(game.run("[...gameTimers.values()].find(t=>t.type==='lawnmower').interval"), 10000);
    game.run(`gameState.isInvasionActive=true;spawnEnemy(0,'boss');spawnEnemy(1,'master');
        for(let i=0;i<100;i++){gameState.moleAttackAt=0;collectWithLawnmower();}`);
    assert.equal(game.run('gameState.activeEnemies.length'), 2);
});
