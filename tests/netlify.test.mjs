import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { PGlite } from '@electric-sql/pglite';
import { createHandler } from '../netlify/functions/api.mjs';
import { createEngine, replayResult, rulesVersion, validateReplay } from '../netlify/server/engine.mjs';
import { lossReplay } from './replay-fixtures.mjs';
const require = createRequire(import.meta.url);
const { simulateBalance } = require('./balance-simulation.cjs');
const { createGame } = require('./game-harness.cjs');
const migration = (fs.readFileSync('netlify/database/migrations/0001_initial.sql', 'utf8') + fs.readFileSync('netlify/database/migrations/0002_map_sizes.sql', 'utf8'));

function runData(seed = 42, speed = 3) {
    return { seed, initial_speed: speed, client_run_id: 'test', rules_version: rulesVersion, created_at: new Date(Date.now() - 86400000) };
}

test('serwer używa aktualnej gospodarki, szybkości, budynków i Masterów', () => {
    const engine = createEngine(42);
    assert.equal(engine.run('GAME_CONFIG.baseGameSpeed'), 1.1);
    assert.equal(engine.run('GAME_CONFIG.baseStoneCount'), 11);
    assert.equal(engine.run("getShopCost('cannon').wood"), 40);
    assert.equal(engine.run("getShopCost('cannon').stone"), 80);
    assert.equal(engine.run('shopItems.seedling.seeds'), 20);
    assert.equal(engine.run('GAME_CONFIG.grassPerSpawn'), 2);
    assert.equal(engine.run('GAME_CONFIG.cannonDamagePerLevel[4]'), 8);
    assert.equal(engine.run('GAME_CONFIG.quarryStonePerLevel[4]'), 28);
    engine.run('gameState.level = 10; handleInvasionStart();');
    assert.equal(engine.run('gameState.totalEnemiesInWave'), 48);
});

test('pełna legalna strategia wygrywa 10 fal i jest odtwarzana z identycznym wynikiem', () => {
    const game = simulateBalance(1, { captureReplay: true });
    assert.equal(game.status, 'won');
    assert.ok(game.replay.events.some(event => event.type === 'upgrade'));
    const result = replayResult(runData(1, 1), game.replay);
    assert.equal(result.status, 'won');
    assert.equal(result.reachedLevel, 10);
    assert.equal(result.totalScore, game.summary.totalScore);
    assert.deepEqual(result.points, game.summary.points);
});

test('fałszywy wynik, nielegalne akcje i przyspieszenie czasu nie przechodzą weryfikacji', () => {
    assert.throws(() => replayResult(runData(), { events: [], endMs: 0 }), error => error.code === 'INVALID_REPLAY');
    assert.throws(() => replayResult(runData(), { events: [{ at: 0, type: 'hit', enemyId: 999999 }], endMs: 200000 }), error => error.code === 'INVALID_REPLAY');
    assert.throws(() => replayResult({ ...runData(), created_at: new Date() }, { events: [], endMs: 200000 }), /Czas gry/);
    assert.throws(() => validateReplay({ events: [{ at: 0, type: '__proto__' }], endMs: 0 }));
    assert.throws(() => validateReplay({ events: [{ at: 1, type: 'hit', enemyId: 1, damage: 999 }], endMs: 1 }));
    assert.throws(() => replayResult({ ...runData(), rules_version: 'old' }, { events: [], endMs: 0 }), /Reguły/);
    const fixture = lossReplay(42);
    assert.equal(replayResult(runData(), fixture.replay).totalScore, fixture.summary.totalScore);
});

test('prawdziwy rejestr przeglądarki przechodzi replay po pauzie, zmianie szybkości i przeładowaniu', async () => {
    const browser = { balanceVersion:3, baseGameSpeed: 1.1, location: new URL('http://localhost/'), fetch: async url => ({ ok: true,
        json: async () => url.searchParams.get('action') === 'session' ? { csrf: 'token' }
            : { runId: 'a'.repeat(32), seed: 42, gameSpeed: 3, rulesVersion } }) };
    const game = createGame({ gameSpeed: '3' }, browser);
    await game.run('handleStartButton()');
    game.run('finishTutorial()');
    game.advance(1000);
    game.run("handlePlayerAction({ type: 'collect', tileId: gameState.tiles.find(t => t.object?.type === 'grass').id })");
    game.run('setGameSpeed(1.5); setGamePaused(true)');
    game.advance(5000);
    const resumed = createGame(Object.fromEntries(game.storage), browser);
    resumed.document.getElementById('continueSavedGameButton').onclick();
    resumed.advance(1000);
    resumed.run('setGameSpeed(3)');
    resumed.advance(300000, 1);
    const payload = JSON.parse(resumed.run('JSON.stringify(replaySession.payload())'));
    const replayed = replayResult(runData(), payload.replay);
    assert.equal(replayed.status, 'lost');
    assert.equal(replayed.totalScore, resumed.summary().totalScore);
    assert.deepEqual(replayed.points, resumed.summary().points);
});

test('PostgreSQL i HTTP: sesje, CSRF, replay, retry, historia, izolacja i awaria', async () => {
    const db = new PGlite();
    try {
        await db.exec(migration);
        let queue = Promise.resolve();
        const transact = work => {
            const next = queue.then(async () => {
                await db.query('BEGIN');
                try { const value = await work(db); await db.query('COMMIT'); return value; }
                catch (error) { await db.query('ROLLBACK'); throw error; }
            });
            queue = next.catch(() => {});
            return next;
        };
        let now = Date.now();
        const handler = createHandler({ transact, clock: () => now });
        async function request(action, body, session = {}, headers = {}) {
            const response = await handler(new Request(`http://localhost/api/ranking?action=${action}`, {
                method: body === undefined ? 'GET' : 'POST',
                headers: { ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
                    ...(session.cookie ? { Cookie: session.cookie, 'X-CSRF-Token': session.csrf } : {}), ...headers },
                body: body === undefined ? undefined : JSON.stringify(body)
            }), { ip: 'test' });
            return { status: response.status, body: await response.json(), cookie: response.headers.get('set-cookie')?.split(';')[0] };
        }
        async function open() {
            const response = await request('session', {});
            assert.equal(response.status, 200);
            return { cookie: response.cookie, csrf: response.body.csrf };
        }
        const [a, b] = await Promise.all([open(), open()]);
        assert.notEqual(a.cookie, b.cookie);
        assert.equal((await request('start', { clientRunId: 'test' })).status, 401);
        assert.equal((await request('start', { clientRunId: 'test' }, a, { 'X-CSRF-Token': 'wrong' })).status, 403);
        assert.equal((await request('session', {}, a, { Origin: 'https://evil.test' })).status, 403);
        const starts = await Promise.all([request('start', { clientRunId: 'test', gameSpeed: 3 }, a), request('start', { clientRunId: 'test', gameSpeed: 3 }, a)]);
        assert.equal(starts[0].status, 200);
        assert.deepEqual(starts[0].body, starts[1].body);
        const run = starts[0].body;
        assert.equal((await request('start', { clientRunId: 'test', gameSpeed: 2 }, a)).status, 409);
        const fixture = lossReplay(run.seed);
        now += fixture.replay.endMs + 2000;
        const input = { runId: run.runId, nickname: "Test ' SQL", replay: fixture.replay, summary: { totalScore: 99999999, status: 'won' } };
        assert.equal((await request('result', input, b)).status, 404);
        const results = await Promise.all([request('result', input, a), request('result', input, a)]);
        assert.deepEqual(results.map(result => result.status), [200, 200]);
        assert.equal((await request('result', { ...input, nickname: 'Inny' }, a)).status, 409);
        const history = await request('history', undefined, a);
        assert.equal(history.body.results.length, 1);
        assert.equal(history.body.results[0].totalScore, fixture.summary.totalScore);
        assert.equal(history.body.results[0].validationLevel, 'replay_verified');
        assert.equal((await request('history', undefined, b)).body.results.length, 0);
        const sharedA = await request('leaderboard', undefined, a);
        const sharedB = await request('leaderboard', undefined, b);
        assert.equal(sharedB.status, 200);
        assert.deepEqual(sharedB.body, sharedA.body);
        assert.equal(sharedB.body.results[0].totalScore, fixture.summary.totalScore);
        assert.equal((await request('leaderboard&mapId=large', undefined, b)).body.results.length, 0);
        assert.equal((await request('leaderboard&mapId=invalid', undefined, b)).status, 400);
        assert.equal((await request('session', { padding: 'x'.repeat(5000) })).status, 413);
        assert.equal((await request('session', undefined)).status, 405);
        now += 31 * 86400000;
        assert.equal((await request('history', undefined, a)).status, 401);
        const failure = createHandler({ transact: async () => { throw new Error('SECRET SQLSTATE'); } });
        const response = await failure(new Request('http://localhost/api/ranking?action=session', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }));
        assert.equal(response.status, 503);
        assert.doesNotMatch(await response.text(), /SECRET|SQLSTATE/);
        const limited = await open();
        for (let index = 0; index < 19; index++) assert.equal((await request('session', {}, limited)).status, 200);
        assert.equal((await request('session', {}, limited)).status, 429);
    } finally { await db.close(); }
});
