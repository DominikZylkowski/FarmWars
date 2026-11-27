import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { createHandler } from '../netlify/functions/api.mjs';
import { createEngine } from '../netlify/server/engine.mjs';
import { mapDefinitions } from '../server/generated/game-runtime.mjs';

test('migracja zachowuje stare partie; serwer ustala mapy i odrzuca zmianę parametrów', async () => {
    const db = new PGlite();
    try {
        await db.exec(readFileSync('netlify/database/migrations/0001_initial.sql', 'utf8'));
        await db.query(`INSERT INTO game_sessions(id,token_hash,csrf,created_at,expires_at) VALUES($1,$2,$3,$4,$5)`,
            ['a'.repeat(32),'b'.repeat(64),'c'.repeat(64),'2026-01-01','2030-01-01']);
        await db.query(`INSERT INTO game_runs(id,session_id,client_run_id,seed,initial_speed,rules_version)
            VALUES($1,$2,'legacy',42,1,$3)`, ['d'.repeat(32),'a'.repeat(32),'e'.repeat(64)]);
        await db.exec(readFileSync('netlify/database/migrations/0002_map_sizes.sql', 'utf8'));
        const legacy = (await db.query('SELECT * FROM game_runs')).rows[0];
        assert.equal(legacy.map_id, 'normal');
        assert.equal(legacy.seed, 42);
        let now = Date.now();
        const handler = createHandler({ clock: () => now, transact: async work => {
            await db.query('BEGIN');
            try { const result = await work(db); await db.query('COMMIT'); return result; }
            catch (error) { await db.query('ROLLBACK'); throw error; }
        } });
        let session = {};
        async function call(action, body) {
            const response = await handler(new Request(`https://game.test/api/ranking?action=${action}`, {
                method: body === undefined ? 'GET' : 'POST', headers: { 'Content-Type':'application/json',
                    Cookie: session.cookie || '', 'X-CSRF-Token': session.csrf || '' },
                body: body === undefined ? undefined : JSON.stringify(body)
            }), { ip: 'maps' });
            return { status: response.status, body: await response.json(), cookie: response.headers.get('set-cookie')?.split(';')[0] };
        }
        const opened = await call('session', {});
        session = { cookie: opened.cookie, csrf: opened.body.csrf };
        for (const map of mapDefinitions) {
            const input = { clientRunId: map.id, gameSpeed: 3, mapId: map.id };
            const started = await call('start', input);
            assert.equal(started.status, 200);
            assert.equal(started.body.mapRows, map.rows);
            assert.equal(started.body.mapColumns, map.columns);
            assert.equal((await call('start', { ...input, mapId: map.id === 'normal' ? 'large' : 'normal' })).status, 409);
            assert.equal((await call('start', { ...input, rows: 999, resourceMultiplier: 999 })).status, 400);
            const engine = createEngine(started.body.seed, 3, map.id, map.id);
            const summary = JSON.parse(engine.run('advanceGameTo(600000);JSON.stringify(getScoreSummary())'));
            now += summary.activeTimeSeconds * 1000 + 2000;
            const saved = await call('result', { runId: started.body.runId, nickname: 'Map QA',
                mapId: 'gigantic', mapRows: 999, replay: { events: [], endMs: summary.activeTimeSeconds * 1000 } });
            assert.equal(saved.status, 200);
            const record = (await db.query('SELECT map_id,summary FROM game_runs WHERE id=$1', [started.body.runId])).rows[0];
            assert.equal(record.map_id, map.id);
            assert.equal(record.summary.mapId, map.id);
            assert.equal(record.summary.totalScore, summary.totalScore);
        }
        const history = await call('history');
        assert.equal(history.body.results.length, 5);
        const filtered = await call('history&mapId=large');
        assert.equal(filtered.body.results.length, 1);
        assert.equal(filtered.body.results[0].mapId, 'large');
        assert.equal((await call('history&mapId=not-a-map')).status, 400);
        for (const result of history.body.results) {
            const map = mapDefinitions.find(map => map.id === result.mapId);
            assert.equal(result.mapRows, map.rows);
            assert.equal(result.mapColumns, map.columns);
        }
    } finally { await db.close(); }
});
