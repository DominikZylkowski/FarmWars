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
