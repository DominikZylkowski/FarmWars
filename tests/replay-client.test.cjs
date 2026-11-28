const test = require('node:test');
const assert = require('node:assert/strict');
const { createGame } = require('./game-harness.cjs');

test('długi rejestr jest pakowany w przeglądarce, zachowuje wznowienie i wysyła małe kontynuacje zamiast całego replay', async () => {
    const calls = [];
    const game = createGame({}, { location: new URL('http://localhost/'), fetch: async (url, options) => {
        const action = url.searchParams.get('action');
        const body = JSON.parse(options.body || '{}');
        calls.push({ action, body });
        return { ok: true, json: async () => action === 'session' ? { csrf: 'token' } : action === 'start'
            ? { runId: 'a'.repeat(32), seed: 42, gameSpeed: 1, rulesVersion: 'b'.repeat(64) }
            : body.verificationId ? { saved: true }
                : { pending: true, runId: 'a'.repeat(32), verificationId: 'c'.repeat(64), verifiedMs: 100, endMs: 200 } };
    } });
    await game.run('handleStartButton()');
    game.run('finishTutorial();for(let i=0;i<50000;i++)replaySession.record({type:"hit",enemyId:i+1});');
    const saved = game.run('replaySession.export()');
    assert.equal(saved.eventEncoding, 'compact-v1');
    assert.equal(saved.events.length, 50000);
    game.run('replaySession.restore(replaySession.export());');
    const progress = [];
    await game.run('onlineRanking.saveResult("Long QA",getScoreSummary(),value=>window.longProgress=value)');
    progress.push(game.run('window.longProgress'));
    assert.deepEqual(progress, [50]);
    const results = calls.filter(call => call.action === 'result');
    assert.equal(results.length, 2);
    assert.equal(results[0].body.replay.format, 'compact-v1');
    assert.equal(results[0].body.replay.events.length, 50000);
    assert.deepEqual(Object.keys(results[1].body).sort(), ['runId', 'verificationId']);
    game.run('var oldLog=replaySession.export();oldLog.events=replayCodec.unpack({format:oldLog.eventEncoding,events:oldLog.events,endMs:0}).events;delete oldLog.eventEncoding;replaySession.restore(oldLog);');
    assert.equal(game.run('replaySession.payload().replay.format'), 'compact-v1');
});

test('start czeka na serwerowe ziarno, a akcje i pauza nie wysyłają zapytań', async () => {
    const calls = [];
    const game = createGame({}, { location: new URL('http://localhost/'), fetch: async (url, options) => {
        calls.push(url.searchParams.get('action'));
        return { ok: true, json: async () => url.searchParams.get('action') === 'session' ? { csrf: 'token' }
            : { runId: 'a'.repeat(32), seed: 12345, gameSpeed: 1, rulesVersion: 'b'.repeat(64) } };
    } });
    await game.run('handleStartButton()');
    game.run('finishTutorial()');
    game.advance(1000);
    const tileId = game.run("gameState.tiles.find(t => t.object?.type === 'grass').id");
    assert.equal(game.run(`handlePlayerAction({ type: 'collect', tileId: ${tileId} })`), true);
    game.run('setGamePaused(true)');
    const saved = JSON.parse(game.storage.get('farmwarsGameV2'));
    assert.equal(saved.verification.events[0].type, 'collect');
    assert.deepEqual(calls, ['session', 'start']);
    const resumed = createGame(Object.fromEntries(game.storage), { location: new URL('http://localhost/'), fetch: () => assert.fail('Wznowienie wysłało zapytanie') });
    resumed.document.getElementById('continueSavedGameButton').onclick();
    assert.equal(resumed.run('replaySession.export().events.length'), 1);
});


test('niezapisany wynik i replay przeżywają odświeżenie, udany zapis usuwa tylko zakończoną partię', async () => {
    const game = createGame(); game.start();
    game.run("replaySession.restore({runId:'a'.repeat(32),clientRunId:'7f01a9b1-1fe4-4c1c-88ae-c58fad01291b',events:[]});");
    game.advance(2000);
    game.run('gameOver();renderGameState();');
    const saved = JSON.parse(game.storage.get('farmwarsGameV2'));
    assert.equal(saved.state.gameEnded, true);
    const resumed = createGame(Object.fromEntries(game.storage));
    const continueButton = resumed.document.getElementById('continueSavedGameButton');
    assert.match(continueButton.textContent, /wyniku/);
    continueButton.onclick();
    assert.equal(resumed.run('gameState.gameEnded'), true);
    assert.equal(resumed.run('replaySession.clientRunId'), saved.verification.clientRunId);
    assert.equal(resumed.summary().totalScore, game.summary().totalScore);
    assert.equal(JSON.parse(resumed.storage.get('farmwarsGameV2')).verification.runId, 'a'.repeat(32));
    const form = resumed.document.getElementById('endScreen').querySelector('form');
    form.querySelector('input').value = 'Odzyskany';
    await form.onsubmit({preventDefault(){}});
    assert.equal(resumed.storage.get('farmwarsGameV2'), '');
    resumed.run('saveLocalGame();');
    assert.equal(resumed.storage.get('farmwarsGameV2'), '');
});
