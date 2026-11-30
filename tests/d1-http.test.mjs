import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve, sep } from 'node:path';
import { build } from 'esbuild';
import { Miniflare, Log, LogLevel, convertV4MiniflareOptions } from 'miniflare';
import { createEngine } from '../netlify/server/engine.mjs';
import { mapDefinitions, rulesVersion } from '../server/generated/game-runtime.mjs';
import { createD1Access } from '../cloudflare/d1-database.mjs';
import { createHandler } from '../server/api.mjs';
const { simulateBalance } = createRequire(import.meta.url)('./balance-simulation.cjs');

test('D1 + prawdziwy SQLite DO: sesje, zabezpieczenia, 100 wariantów mapa/prędkość/tryb, wygrana, wyścigi i restart', { timeout: 180000 }, async () => {
    mkdirSync('.wrangler', { recursive: true });
    const persistence = mkdtempSync('.wrangler/d1-http-');
    const bundle = await build({ entryPoints: ['cloudflare/d1-worker.mjs'], bundle: true, format: 'esm', platform: 'node',
        target: 'es2022', external: ['cloudflare:workers', 'node:*'], write: false });
    const options = { modules: true, script: bundle.outputFiles[0].text,
        compatibilityDate: '2026-11-27', compatibilityFlags: ['nodejs_compat'],
        durableObjects: { REPLAY_VERIFIERS: { className: 'D1ReplayVerifier', useSQLite: true } },
        d1Databases: { DB: '96bf7080-dbd0-4055-a5cd-12a7cfa6b914' }, resourcePersistencePath: resolve(persistence),
        serviceBindings: { ASSETS: () => new Response('assets') }, log: new Log(LogLevel.ERROR) };
    let mf;
    try {
        mf = new Miniflare(convertV4MiniflareOptions(options)); await mf.ready;
        let db = await mf.getD1Database('DB');
        const statements = readFileSync('cloudflare/d1/migrations/0001_initial.sql', 'utf8').split(';').filter(s => s.trim());
        await db.batch(statements.map(sql => db.prepare(sql)));
        async function call(action, body, session = {}, headers = {}) {
            const response = await mf.dispatchFetch(`https://game.test/api/ranking?action=${action}`, {
                method: body === undefined ? 'GET' : 'POST', headers: { 'Content-Type': 'application/json',
                    Cookie: session.cookie || '', 'X-CSRF-Token': session.csrf || '', 'CF-Connecting-IP': session.ip || '192.0.2.1', ...headers },
                body: body === undefined ? undefined : JSON.stringify(body) });
            return { status: response.status, body: await response.json(), cookie: response.headers.get('set-cookie')?.split(';')[0] };
        }
        async function open(ip = '192.0.2.1') {
            const result = await call('session', {}, { ip }); assert.equal(result.status, 200, JSON.stringify(result));
            return { cookie: result.cookie, csrf: result.body.csrf, ip };
        }
        const a = await open(), b = await open();
        assert.notEqual(a.cookie, b.cookie);
        assert.equal((await call('start', { clientRunId: 'x' }, a, { 'X-CSRF-Token': 'bad' })).status, 403);
        assert.equal((await call('session', {}, a, { Origin: 'https://evil.test' })).status, 403);
        assert.equal((await call('session', {}, a, { 'Sec-Fetch-Site': 'cross-site' })).status, 403);
        assert.equal((await call('session', { padding: 'x'.repeat(5000) }, a)).status, 413);
        assert.equal((await call('result', { padding: 'x'.repeat(2000001) }, a)).status, 413);
        assert.equal((await call('history')).status, 401);
        const starts = await Promise.all([call('start', { clientRunId: 'win' }, a), call('start', { clientRunId: 'win' }, a)]);
        assert.deepEqual(starts[0], starts[1]); assert.equal(starts[0].status, 200);
        const run = starts[0].body;
        assert.equal((await call('start', { clientRunId: 'win', mapId: 'large' }, a)).status, 409);
        assert.equal((await call('start', { clientRunId: 'bad', rows: 200 }, a)).status, 400);
        const win = simulateBalance(1, { captureReplay: true }); assert.equal(win.status, 'won');
        await db.prepare('UPDATE game_runs SET seed=1 WHERE id=?1').bind(run.runId).run();
        const payload = { runId: run.runId, nickname: 'D1 QA', replay: win.replay, summary: { totalScore: 9999999 } };
        assert.equal((await call('result', payload, a)).status, 422, 'Ścienny czas chroni replay');
        await db.prepare('UPDATE game_runs SET created_at=?1 WHERE id=?2').bind(new Date(Date.now() - 86400000).toISOString(), run.runId).run();
        assert.equal((await call('result', payload, b)).status, 404);
        assert.equal((await call('result', { ...payload, replay: { events: [], endMs: 0 } }, a)).status, 422);
        const saved = await Promise.all([call('result', payload, a), call('result', payload, a)]);
        assert.deepEqual(saved.map(x => x.status), [200, 200], JSON.stringify(saved));
        const history = await call('history', undefined, a);
        assert.equal(history.body.results[0].totalScore, win.summary.totalScore);
        assert.equal(history.body.results[0].schemaVersion, 5);
        assert.equal(history.body.results[0].points.remaining, win.summary.points.remaining);
        assert.deepEqual(history.body.results[0].remainingResources, win.summary.remainingResources);
        assert.equal(history.body.results[0].validationLevel, 'replay_verified');
        assert.equal((await call('history', undefined, b)).body.results.length, 0);
        const sharedA = await call('leaderboard', undefined, a);
        const sharedB = await call('leaderboard', undefined, b);
        assert.equal(sharedB.status, 200);
        assert.deepEqual(sharedB.body, sharedA.body);
        assert.equal(sharedB.body.results[0].totalScore, win.summary.totalScore);
        assert.equal((await call('result', { ...payload, nickname: 'Inny' }, a)).status, 409);

        // Dwa niezależne handlery symulują równoległe obiekty/izolaty. Brak blokady JS.
        const handlers = [createHandler({ transact: createD1Access({ DB: db }) }), createHandler({ transact: createD1Access({ DB: db }) })];
        const raceSession = await open('192.0.2.250');
        const raceRun = (await call('start', { clientRunId: '7f01a9b1-1fe4-4c1c-88ae-c58fad01291b', gameSpeed: 3 }, raceSession)).body;
        const raceEngine = createEngine(raceRun.seed, 3, 'race');
        const raceScore = JSON.parse(raceEngine.run('advanceGameTo(600000); JSON.stringify(getScoreSummary())'));
        await db.prepare('UPDATE game_runs SET created_at=?1 WHERE id=?2').bind(new Date(Date.now() - 86400000).toISOString(), raceRun.runId).run();
        const racePayload = { runId: raceRun.runId, nickname: 'Race A', replay: { events: [], endMs: raceScore.activeTimeSeconds * 1000 } };
        const race = await Promise.all(handlers.map((handler, i) => handler(new Request('https://game.test/api/ranking?action=result', {
            method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: raceSession.cookie, 'X-CSRF-Token': raceSession.csrf },
            body: JSON.stringify({ ...racePayload, nickname: i ? 'Race B' : 'Race A' }) }), { ip: 'race' })));
        assert.deepEqual(race.map(r => r.status).sort(), [200, 409]);
        const accepted = await db.prepare('SELECT nickname FROM game_runs WHERE id=?1').bind(raceRun.runId).first();
        assert.ok(['Race A', 'Race B'].includes(accepted.nickname));
        assert.equal((await call('result', { ...racePayload, nickname: accepted.nickname }, b)).body.code, 'RUN_NOT_FOUND');
        assert.equal((await call('recover', { runId: raceRun.runId, clientRunId: 'guessable' }, b)).status, 400);
        assert.equal((await call('recover', { runId: raceRun.runId, clientRunId: '8f01a9b1-1fe4-4c1c-88ae-c58fad01291b' }, b)).status, 404);
        assert.equal((await call('recover', { runId: raceRun.runId, clientRunId: '7f01a9b1-1fe4-4c1c-88ae-c58fad01291b' }, b)).status, 200);
        assert.equal((await call('result', { ...racePayload, nickname: accepted.nickname }, b)).status, 200);

        await mf.dispose(); mf = new Miniflare(convertV4MiniflareOptions(options)); await mf.ready; db = await mf.getD1Database('DB');
        assert.equal((await db.prepare('SELECT count(*) AS count FROM game_sessions').first()).count, 3, 'D1 przeżywa restart runtime');
        assert.equal((await call('result', payload, a)).status, 200, 'Retry po restarcie i utracie odpowiedzi');
        const endlessRun = await call('start', { clientRunId: 'endless-long', gameMode: 'endless' }, b);
        assert.equal(endlessRun.status, 200);
        assert.equal((await call('start', { clientRunId: 'endless-long', gameMode: 'standard' }, b)).status, 409);
        const longGame = simulateBalance(1, { strategy:'swarm',cannonColumns:4,playUntilMs:1200000,gameMode: 'endless', captureReplay: true });
        assert.ok(longGame.end.wave > 10);
        await db.prepare('UPDATE game_runs SET seed=1,created_at=?1 WHERE id=?2').bind(new Date(Date.now() - 86400000).toISOString(), endlessRun.body.runId).run();
        const longSaved = await call('result', { runId: endlessRun.body.runId, nickname: 'Endless D1', gameMode: 'standard', replay: longGame.replay }, b);
        assert.equal(longSaved.status, 200, JSON.stringify(longSaved));
        const longHistory = await call('history', undefined, b);
        assert.equal(longHistory.body.results[0].gameMode, 'endless');
        assert.equal(longHistory.body.results[0].reachedLevel, longGame.end.wave);
        assert.equal(longHistory.body.results[0].totalScore, longGame.summary.totalScore);
        assert.equal(longHistory.body.results[0].points.remaining, longGame.summary.points.remaining);
        assert.deepEqual(longHistory.body.results[0].remainingResources, longGame.summary.remainingResources);

        let index = 10;
        for (const gameMode of ['standard', 'endless']) for (const map of mapDefinitions) for (const speed of [0.75, 1, 1.25, 1.5, 1.75, 2, 2.25, 2.5, 2.75, 3]) {
            const session = await open(`198.51.100.${index++}`);
            const registered = await call('start', { clientRunId: 'map', gameSpeed: speed, mapId: map.id, gameMode }, session);
            assert.equal(registered.status, 200, JSON.stringify(registered));
            const engine = createEngine(registered.body.seed, speed, 'map', map.id, gameMode);
            const score = JSON.parse(engine.run('advanceGameTo(600000); JSON.stringify(getScoreSummary())'));
            await db.prepare('UPDATE game_runs SET created_at=?1 WHERE id=?2').bind(new Date(Date.now() - 86400000).toISOString(), registered.body.runId).run();
            const result = await call('result', { runId: registered.body.runId, nickname: 'Map D1',
                replay: { events: [], endMs: score.activeTimeSeconds * 1000 } }, session);
            assert.equal(result.status, 200, JSON.stringify(result));
            const records = await call(`history&mapId=${map.id}`, undefined, session);
            assert.equal(records.body.results[0].mapId, map.id);
            assert.equal(records.body.results[0].gameMode, gameMode);
            assert.equal(records.body.results[0].totalScore, score.totalScore);
        }
        // Stały zegar zapobiega losowemu resetowi limitu na granicy minuty.
        const limitTime = Date.now();
        const limitedHandler = createHandler({ transact: createD1Access({ DB: db }), clock: () => limitTime });
        let limitedCookie = '';
        async function limitedCall() {
            const response = await limitedHandler(new Request('https://game.test/api/ranking?action=session', {
                method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: limitedCookie }, body: '{}'
            }), { ip: '192.0.2.252' });
            limitedCookie = response.headers.get('set-cookie')?.split(';')[0] || limitedCookie;
            return response.status;
        }
        for (let i = 0; i < 20; i++) assert.equal(await limitedCall(), 200);
        assert.equal(await limitedCall(), 429);
        assert.equal((await mf.dispatchFetch('https://game.test/api/private')).status, 404);
        assert.equal(await (await mf.dispatchFetch('https://game.test/')).text(), 'assets');
        assert.equal((await (await mf.dispatchFetch('https://game.test/__health')).json()).database, 'd1');
        assert.equal((await db.prepare('SELECT count(*) AS count FROM game_runs WHERE summary IS NOT NULL').first()).count, 103);
        assert.equal(rulesVersion.length, 64);
    } finally {
        if (mf) await mf.dispose();
        const target = resolve(persistence);
        assert.ok(target.startsWith(resolve('.wrangler') + sep));
        rmSync(target, { recursive: true, force: true });
    }
});
