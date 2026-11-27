const test = require('node:test');
const assert = require('node:assert/strict');
const { createGame } = require('./game-harness.cjs');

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
