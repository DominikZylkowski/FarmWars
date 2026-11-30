import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { resolve, sep } from 'node:path';
import { build } from 'esbuild';
import { Miniflare, Log, LogLevel, convertV4MiniflareOptions } from 'miniflare';
import { PGlite } from '@electric-sql/pglite';
import { createHandler } from '../server/api.mjs';
import codec from '../js/replay_codec.js';
import { endlessRulesVersion as fixtureRulesVersion } from '../server/legacy/four-hour-rules.mjs';
const fixture = JSON.parse(gunzipSync(readFileSync('tests/fixtures/four-hour-endless.json.gz')));

async function exercise(dispatch, query, restart, name, speed = 1) {
    let session = {};
    const call = async (action, body, credentials = session) => {
        const response = await dispatch(new Request(`https://game.test/api/ranking?action=${action}`, {
            method: body === undefined ? 'GET' : 'POST', headers: { 'Content-Type': 'application/json',
                Cookie: credentials.cookie || '', 'X-CSRF-Token': credentials.csrf || '', 'CF-Connecting-IP': '192.0.2.9' },
            body: body === undefined ? undefined : JSON.stringify(body) }));
        return { status: response.status, body: await response.json(), cookie: response.headers.get('set-cookie')?.split(';')[0] };
    };
    const opened = await call('session', {});
    session = { cookie: opened.cookie, csrf: opened.body.csrf };
    const start = await call('start', { clientRunId: `four-hours-${speed}`, mapId: 'gigantic', gameMode: 'endless', gameSpeed: speed });
    assert.equal(start.status, 200);
    const id = start.body.runId;
    // Fixture jest zapisem historycznej partii, nie rozgrywką według nowych reguł.
    await query('UPDATE game_runs SET seed=1,created_at=$1,rules_version=$3 WHERE id=$2', [new Date(Date.now() - 86400000), id, fixtureRulesVersion]);
    const replay = speed === 1 ? fixture.replay : { events: fixture.replay.events.map(e => ({ ...e, at: e.at / speed })), endMs: fixture.replay.endMs / speed };
    const input = { runId: id, nickname: 'Four hours QA', replay: codec.pack(replay), summary: { totalScore: 999999999 } };
    const bytes = Buffer.byteLength(JSON.stringify(input));
    assert.ok(bytes < 1900000);
    const durations = [], started = performance.now();
    let t = performance.now(), result = await call('result', input);
    durations.push(performance.now() - t);
    assert.equal(result.status, 202, JSON.stringify(result));
    assert.equal((await call('history')).body.results.some(row => row.runId === id), false);
    const token = result.body.verificationId;
    assert.equal((await call('result', { runId: id, verificationId: token }, { ...session, csrf: 'wrong' })).status, 403);
    const other = await call('session', {}, {});
    assert.equal((await call('result', { runId: id, verificationId: token }, { cookie: other.cookie, csrf: other.body.csrf })).status, 404);
    assert.equal((await call('result', { runId: id, verificationId: token, checkpoint: fixture.summary })).status, 400);
    assert.equal((await call('result', { ...input, nickname: 'Changed QA' })).status, 409);
    let index = 0;
    while (result.body.pending && index++ < 120) {
        if (index === 3) await restart();
        t = performance.now();
        result = await call('result', { runId: id, verificationId: token });
        durations.push(performance.now() - t);
        assert.ok([200, 202].includes(result.status), JSON.stringify(result));
    }
    assert.equal(result.status, 200);
    assert.deepEqual(result.body, { saved: true });
    const history = (await call('history')).body.results.filter(row => row.runId === id);
    assert.equal(history.length, 1);
    assert.equal(history[0].totalScore, fixture.summary.totalScore);
    assert.deepEqual(history[0].points, fixture.summary.points);
    assert.deepEqual(history[0].remainingResources, fixture.summary.remainingResources);
    assert.equal(history[0].reachedLevel, fixture.wave);
    assert.equal((await call('result', { runId: id, verificationId: token })).status, 200);
    assert.equal((await call('result', input)).status, 200);
    const remaining = await query('SELECT count(*) AS count FROM game_verifications', []);
    assert.equal(Number(remaining.rows[0].count), 0);
    return { adapter: name, speed, activeHours: replay.endMs / 3600000, simulationHours: fixture.summary.simulationTimeSeconds / 3600, actions: fixture.replay.events.length,
        rawBytes: Buffer.byteLength(JSON.stringify(replay)), packedBytes: bytes,
        chunks: durations.length, maxRequestWallMs: Math.max(...durations), totalWallMs: performance.now() - started,
        score: history[0].totalScore, wave: history[0].reachedLevel, restart: 'passed', isolation: 'passed', idempotency: 'passed' };
}

test('ponad 4 h / 43 tys. legalnych akcji: Netlify/PostgreSQL i workerd/D1/SQLite DO, restart i zapis', { timeout: 240000 }, async () => {
    mkdirSync('.wrangler', { recursive: true });
    const path = resolve(mkdtempSync('.wrangler/long-game-'));
    const pg = new PGlite();
    let mf;
    try {
        for (const migration of ['0001_initial.sql', '0002_map_sizes.sql']) await pg.exec(readFileSync(`netlify/database/migrations/${migration}`, 'utf8'));
        const transact = work => pg.transaction(work);
        let handler = createHandler({ transact });
        const rows = [await exercise(request => handler(request, { ip: 'long-pg' }), (sql, params) => pg.query(sql, params),
            async () => { handler = createHandler({ transact }); }, 'PostgreSQL/PGlite')];
        rows.push(await exercise(request => handler(request, { ip: 'long-pg-3' }), (sql, params) => pg.query(sql, params),
            async () => { handler = createHandler({ transact }); }, 'PostgreSQL/PGlite', 3));
        const bundled = await build({ entryPoints: ['cloudflare/d1-worker.mjs'], bundle: true, format: 'esm', platform: 'node',
            target: 'es2022', external: ['cloudflare:workers', 'node:*'], write: false });
        const options = convertV4MiniflareOptions({ modules: true, script: bundled.outputFiles[0].text,
            compatibilityDate: '2026-11-27', compatibilityFlags: ['nodejs_compat'],
            durableObjects: { REPLAY_VERIFIERS: { className: 'D1ReplayVerifier', useSQLite: true } },
            d1Databases: { DB: '96bf7080-dbd0-4055-a5cd-12a7cfa6b914' }, resourcePersistencePath: path,
            log: new Log(LogLevel.ERROR), serviceBindings: { ASSETS: () => new Response('assets') } });
        mf = new Miniflare(options); await mf.ready;
        let db = await mf.getD1Database('DB');
        await db.batch(readFileSync('cloudflare/d1/migrations/0001_initial.sql', 'utf8').split(';').filter(s => s.trim()).map(sql => db.prepare(sql)));
        rows.push(await exercise(async request => mf.dispatchFetch(request.url, { method: request.method,
            headers: Object.fromEntries(request.headers), body: request.method === 'GET' ? undefined : await request.text() }), async (sql, params) => {
            const result = await db.prepare(sql.replace(/\$(\d+)/g, '?$1')).bind(...params.map(p => p instanceof Date ? p.toISOString() : p)).all();
            return { rows: result.results };
        }, async () => { await mf.dispose(); mf = new Miniflare(options); await mf.ready; db = await mf.getD1Database('DB'); }, 'workerd/D1/SQLite DO'));
        rows.push(await exercise(async request => mf.dispatchFetch(request.url, { method: request.method,
            headers: Object.fromEntries(request.headers), body: request.method === 'GET' ? undefined : await request.text() }), async (sql, params) => {
            const result = await db.prepare(sql.replace(/\$(\d+)/g, '?$1')).bind(...params.map(p => p instanceof Date ? p.toISOString() : p)).all();
            return { rows: result.results };
        }, async () => { await mf.dispose(); mf = new Miniflare(options); await mf.ready; db = await mf.getD1Database('DB'); }, 'workerd/D1/SQLite DO', 3));
        mkdirSync('reports', { recursive: true });
        writeFileSync('reports/four-hour-online.json', JSON.stringify({ measuredAt: new Date().toISOString(),
            note: 'Local workerd and PGlite; HTTP wall time is not remote Cloudflare CPU. Same independent VM-generated legal fixture.', rows }, null, 2) + '\n');
        console.log(JSON.stringify(rows));
    } finally {
        if (mf) await mf.dispose();
        await pg.close();
        assert.ok(path.startsWith(resolve('.wrangler') + sep));
        rmSync(path, { recursive: true, force: true });
    }
});
