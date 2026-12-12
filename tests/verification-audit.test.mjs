import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { replayResult, replayChunk, rulesVersion, endlessRulesVersion } from '../server/engine.mjs';
import { mapDefinitions } from '../server/generated/game-runtime.mjs';
import replayCodec from '../js/replay_codec.js';
import { createHandler } from '../server/api.mjs';
const require = createRequire(import.meta.url);
const { simulateBalance } = require('./balance-simulation.cjs');
const { createGame } = require('./game-harness.cjs');
const run = (speed = 1, mapId = 'normal', mode = 'standard') => ({ seed: 1, initial_speed: speed,
    client_run_id: 'balance', map_id: mapId, rules_version: mode === 'endless' ? endlessRulesVersion : rulesVersion,
    created_at: new Date(Date.now() - 86400000) });

test('diagnostyka API: kod zgłoszenia łączy odpowiedź z logiem, sekret sterownika pozostaje ukryty', async () => {
    const logs = [];
    const warn = console.warn, error = console.error;
    console.warn = (...values) => logs.push(values.join(' '));
    console.error = (...values) => logs.push(values.join(' '));
    try {
        const handler = createHandler({ transact: async () => { throw Object.assign(new Error('postgres://secret-password'), { code: '08006' }); } });
        const response = await handler(new Request('https://game.test/api/ranking?action=session', {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}'
        }));
        const body = await response.json();
        assert.equal(response.status, 503);
        assert.equal(response.headers.get('Retry-After'), '2');
        assert.equal(response.headers.get('X-Request-ID'), body.requestId);
        assert.ok(logs.some(line => line.includes(body.requestId)));
        assert.ok(logs.some(line => line.includes('08006')));
        assert.doesNotMatch(logs.join('\n') + JSON.stringify(body), /secret-password|postgres:\/\//);
    } finally { console.warn = warn; console.error = error; }
});

test('checkpoint sprzed wdrożenia jest bezpiecznie odtwarzany od początku bez zmiany reguł i wyniku', () => {
    const game = simulateBalance(1, { strategy: 'mixed', mapId: 'large', captureReplay: true });
    const input = run(1, 'large');
    const first = replayChunk(input, game.replay);
    assert.equal(first.done, false);
    const old = JSON.parse(JSON.stringify(first.checkpoint));
    delete old.runtimeClock;
    let result = replayChunk(input, game.replay, old);
    assert.equal(result.verifiedMs, first.verifiedMs);
    let chunks = 0;
    while (!result.done && chunks++ < 512) result = replayChunk(input, game.replay, JSON.parse(JSON.stringify(result.checkpoint)));
    assert.equal(result.done, true);
    assert.equal(result.summary.totalScore, game.summary.totalScore);
});

test('regresja: legalna wygrana przy granicy zależnej od okna daje INVALID_REPLAY / UNFINISHED_GAME', () => {
    const broken = simulateBalance(1, { strategy: 'mixed', projectileLimit: 1780, captureReplay: true });
    assert.equal(broken.status, 'won');
    assert.throws(() => replayResult(run(), broken.replay), error =>
        error.code === 'INVALID_REPLAY' && error.diagnostics.reason === 'UNFINISHED_GAME');
});

test('widok: granica pocisków jest identyczna z serwerem przy starcie i wznowieniu na wszystkich mapach', () => {
    for (const map of mapDefinitions) for (const width of [844, 1280, 1920, 3840]) {
        const game = createGame({}, { balanceVersion: 3, baseGameSpeed: 1.1, innerWidth: width });
        game.run(`selectMapSize('${map.id}');`);
        game.start();
        assert.equal(game.run('gameState.geometry.projectileLimit'), map.columns * 100);
        game.run('gameState.geometry.projectileLimit=1780; restoreGameView(exportGameState());');
        assert.equal(game.run('gameState.geometry.projectileLimit'), map.columns * 100);
    }
});

test('klient: pełna wygrana, ułamkowy zegar, pauzy, wznowienie i replay zachowują wynik', () => {
    const fixture = simulateBalance(1, { strategy: 'mixed', captureReplay: true });
    const game = createGame({}, { balanceVersion: 3, baseGameSpeed: 1.1 });
    game.run(`initializeGameModel(1,0); replaySession.restore({runId:'${'a'.repeat(32)}',events:[]});`);
    game.elapseWithoutFrame(137.255);
    game.start();
    let previous = 0;
    for (const [index, { at, ...action }] of fixture.replay.events.entries()) {
        game.elapseWithoutFrame(at - previous);
        previous = at;
        if (index % 37 === 0) {
            game.run('setGamePaused(true)');
            game.elapseWithoutFrame(1873.335);
            game.run('restoreGameView(exportGameState()); setGamePaused(false);');
        }
        assert.equal(game.run(`handlePlayerAction(${JSON.stringify(action)})`), true, `action ${index}`);
    }
    game.elapseWithoutFrame(fixture.replay.endMs - previous + 1);
    game.run('advanceGameTo(performance.now());');
    assert.equal(game.summary().status, 'won');
    const verified = replayResult(run(), replayCodec.unpack(game.run('replaySession.payload().replay')));
    assert.deepEqual(verified.points, game.summary().points);
    assert.equal(verified.totalScore, game.summary().totalScore);
});

test('audyt: 5 map × 10 szybkości × 2 tryby, legalne pełne partie i zgodne checkpointy', { timeout: 180000 }, () => {
    const rows = [];
    for (const mode of ['standard', 'endless']) for (const map of mapDefinitions) {
        for (const speed of [0.75, 1, 1.25, 1.5, 1.75, 2, 2.25, 2.5, 2.75, 3]) {
            const game = simulateBalance(1, { mapId: map.id, gameSpeed: speed, gameMode: mode,
                strategy: 'mixed', ...(mode === 'endless' ? { stopActionsAfterWave: 10 } : {}), captureReplay: true });
            assert.ok(['won', 'lost'].includes(game.status), `${mode}/${map.id}/${speed}: ${game.status}`);
            let result, checkpoint = null, chunks = 0;
            do {
                result = replayChunk(run(speed, map.id, mode), game.replay, checkpoint);
                if (!result.done) checkpoint = JSON.parse(JSON.stringify(result.checkpoint));
                chunks++;
            } while (!result.done && chunks < 512);
            assert.equal(result.done, true);
            assert.equal(result.summary.totalScore, game.summary.totalScore, `${mode}/${map.id}/${speed}`);
            assert.deepEqual(result.summary.points, game.summary.points);
            assert.deepEqual(result.summary.remainingResources, game.summary.remainingResources);
            rows.push({ mapId: map.id, speed, mode, status: game.status, score: result.summary.totalScore,
                events: game.replay.events.length, endMs: game.replay.endMs, chunks });
        }
    }
    mkdirSync('reports/verification-audit', { recursive: true });
    writeFileSync('reports/verification-audit/matrix.json', JSON.stringify({ measuredAt: new Date().toISOString(),
        rulesVersion, methodology: 'Independent VM legal actions, native server replay with JSON checkpoint roundtrips. Local tests, not production CPU.', rows }, null, 2) + '\n');
});
