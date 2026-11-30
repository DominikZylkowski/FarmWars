const test = require('node:test');
const assert = require('node:assert/strict');
const { createGame } = require('./game-harness.cjs');
const { simulateBalance } = require('./balance-simulation.cjs');

test('kosiarka odblokowuje się dopiero po rundzie 3, ma jeden timer i zbiera jedno istniejące złoże', () => {
    const game = createGame(); game.start();
    game.run('gameState.balanceVersion=1;');
    for (let round = 1; round <= 3; round++) {
        assert.equal(game.run('gameState.lawnmowerLevel'), 0);
        assert.equal(game.document.getElementById('lawnmowerButton').disabled, true);
        game.run('gameState.isInvasionActive = true; handleLevelComplete(); renderGameState();');
    }
    assert.equal(game.run('gameState.lawnmowerLevel'), 1);
    assert.equal(game.document.getElementById('lawnmowerButton').disabled, false);
    game.run('unlockLawnmower(); unlockLawnmower();');
    assert.equal(game.run("[...gameTimers.values()].filter(t => t.type === 'lawnmower').length"), 1);
    game.run("gameState.tiles.forEach(t => t.object = null); gameState.tiles[0].object = createBoardObject('grass', {hp:1, size:3}); gameState.tiles[1].object = createBoardObject('stone', {hp:1,size:2});");
    game.advance(3990);
    assert.equal(game.run('gameState.tiles.filter(t => t.object).length'), 2);
    game.advance(20);
    assert.equal(game.run('gameState.tiles.filter(t => t.object).length'), 1);
    assert.ok([2, 3].includes(game.run('gameState.seedCount + gameState.stoneCount')));
    game.advance(4000);
    assert.equal(game.run('gameState.tiles.filter(t => t.object).length'), 0);
    assert.equal(game.run('gameState.seedCount + gameState.stoneCount'), 5);
});

test('kosiarka: koszty, 5 poziomów, pauza, wznowienie i maksymalny poziom', () => {
    const game = createGame(); game.start();
    game.run('gameState.balanceVersion=1;gameState.level = 4; unlockLawnmower(); gameState.stoneCount = 39; renderGameState();');
    assert.equal(game.run('upgradeLawnmower()'), false);
    game.run('gameState.stoneCount = 480;');
    for (let level = 2; level <= 5; level++) {
        assert.equal(game.run("handlePlayerAction({type:'upgradeLawnmower'})"), true);
        assert.equal(game.run('gameState.lawnmowerLevel'), level);
        assert.equal(game.run("[...gameTimers.values()].find(t=>t.type==='lawnmower').interval"), [4000,3000,2000,1500,1000][level - 1]);
    }
    assert.equal(game.run('gameState.stoneCount'), 0);
    assert.equal(game.run('upgradeLawnmower()'), false);
    game.run("gameState.tiles.forEach(t=>t.object=null); gameState.tiles[0].object=createBoardObject('grass',{hp:1,size:2}); setGamePaused(true);");
    game.advance(5000);
    assert.equal(game.run('gameState.seedCount'), 0);
    game.run('const mowerSave=exportGameState(); restoreGameView(mowerSave); setGamePaused(false);');
    game.advance(1010);
    assert.equal(game.run('gameState.seedCount'), 2);
    assert.equal(game.run('gameState.lawnmowerLevel'), 5);
    game.run('gameOver();');
    game.advance(5000);
    assert.equal(game.run('gameTimers.size'), 0);
});

test('stary zapis nie dodaje automatycznego zbierania w rozpoczętej partii', () => {
    const game = createGame(); game.start();
    game.run('const legacy=exportGameState(); delete legacy.state.lawnmowerEnabled; delete legacy.state.lawnmowerLevel; delete legacy.state.lawnmowerRandomState; restoreGameView(legacy); gameState.level=4;unlockLawnmower();');
    assert.equal(game.run('gameState.lawnmowerEnabled'), false);
    assert.equal(game.run('gameState.lawnmowerLevel'), 0);
});

test('ręczne zebranie nasion dodaje ten sam bufor powiadomień co kamień', () => {
    const game = createGame(); game.start();
    game.run("const tile=gameState.tiles.find(t=>t.object?.type==='grass'); const collected=tile.object.size; collectResource(tile.id);");
    assert.equal(game.run('pendingProduction.seeds'), game.run('collected'));
    game.run('renderGameState();');
    assert.equal(game.run('pendingProduction.seeds'), 0);
});

test('serwer odtwarza pełną legalną partię z ulepszeniami kosiarki', async () => {
    const { replayResult, rulesVersion } = await import('../server/engine.mjs');
    const fixture = simulateBalance(1, { strategy:'mixed', captureReplay: true, lawnmowerUpgrades: true });
    assert.ok(fixture.replay.events.some(e => e.type === 'upgradeLawnmower'));
    const summary = replayResult({ seed: 1, initial_speed: 1, client_run_id: 'mower-replay', map_id: 'normal',
        rules_version: rulesVersion, created_at: new Date(Date.now() - 86400000) }, fixture.replay);
    assert.equal(summary.totalScore, fixture.summary.totalScore);
    assert.deepEqual(summary.points, fixture.summary.points);
});


test('animacja zbioru jest wyłącznie wizualna, pauzuje i znika po końcu oraz nowej grze', () => {
    const game = createGame(); game.start();
    game.run("gameState.balanceVersion=1;gameState.level=4;unlockLawnmower();gameState.tiles.forEach(t=>t.object=null);gameState.tiles[24].object=createBoardObject('grass',{hp:1,size:3});collectWithLawnmower();renderGameState();");
    assert.equal(game.run('gameState.seedCount'), 3);
    assert.equal(game.run('moleCollectionViews.length'), 1);
    game.advance(400);
    const before = game.run('moleCollectionViews[0].mole.style.transform');
    game.run('setGamePaused(true);');
    game.advance(5000);
    assert.equal(game.run('moleCollectionViews[0].mole.style.transform'), before);
    assert.equal(game.run('gameState.seedCount'), 3);
    game.run('setGamePaused(false);');
    game.advance(800);
    assert.equal(game.run('moleCollectionViews.length'), 0);
    game.run("gameState.tiles[24].object=createBoardObject('stone',{hp:1,size:2});collectWithLawnmower();renderGameState();gameOver();renderGameState();");
    assert.equal(game.run('moleCollectionViews.length'), 0);
    assert.equal(game.run('pendingMoleCollections.length'), 0);
    game.run('returnToMainMenu();');
    assert.equal(game.run('moleCollectionViews.length'), 0);
});
