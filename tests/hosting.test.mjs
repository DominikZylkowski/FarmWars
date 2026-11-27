import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { createHandler } from '../netlify/functions/api.mjs';
import { createWorker } from '../cloudflare/worker.mjs';
import { createTransaction } from '../cloudflare/database.mjs';
import { lossReplay } from './replay-fixtures.mjs';
import { rulesVersion } from '../server/engine.mjs';
import { rulesVersion as nodeVersion } from '../netlify/server/engine.mjs';

test('oba adaptery współdzielą PostgreSQL, sesje, CSRF, reguły, wynik i idempotencję', async () => {
    assert.equal(rulesVersion, nodeVersion);
    const db = new PGlite();
    try {
        await db.exec((readFileSync('netlify/database/migrations/0001_initial.sql', 'utf8') + readFileSync('netlify/database/migrations/0002_map_sizes.sql', 'utf8')));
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
        const netlify = createHandler({ transact, clock: () => now });
        const worker = createWorker(() => transact, () => now);
        const cloudflare = request => worker.fetch(request, {});
        const call = async (adapter, action, body, session = {}, extra = {}) => {
            const response = await adapter(new Request(`https://game.test/api/ranking?action=${action}`, {
                method: body === undefined ? 'GET' : 'POST',
                headers: { 'Content-Type': 'application/json', Cookie: session.cookie || '',
                    'X-CSRF-Token': session.csrf || '', ...extra },
                body: body === undefined ? undefined : JSON.stringify(body)
            }));
            return { status: response.status, body: await response.json(), cookie: response.headers.get('set-cookie') };
        };
        for (const [first, second] of [[netlify, cloudflare], [cloudflare, netlify]]) {
            const opened = await call(first, 'session', {});
            assert.match(opened.cookie, /HttpOnly; SameSite=Strict; Secure/);
            const session = { cookie: opened.cookie.split(';')[0], csrf: opened.body.csrf };
            assert.equal((await call(second, 'start', { clientRunId: 'shared' }, session, { 'X-CSRF-Token': 'bad' })).status, 403);
            assert.equal((await call(second, 'session', {}, session, { Origin: 'https://evil.test' })).status, 403);
            const input = { clientRunId: 'shared', gameSpeed: 3 };
            const starts = await Promise.all([call(first, 'start', input, session), call(second, 'start', input, session)]);
            assert.equal(starts[0].status, 200);
            assert.deepEqual(starts[0].body, starts[1].body);
            const run = starts[0].body;
            assert.equal(run.rulesVersion, rulesVersion);
            const fixture = lossReplay(run.seed);
            const result = { runId: run.runId, nickname: 'Wspólny', replay: fixture.replay };
            assert.equal((await call(second, 'result', result, session)).status, 422);
            now += fixture.replay.endMs + 2000;
            const saved = await Promise.all([call(first, 'result', result, session), call(second, 'result', result, session)]);
            assert.deepEqual(saved.map(value => value.status), [200, 200]);
            assert.equal((await call(first, 'result', { ...result, nickname: 'Inny' }, session)).status, 409);
            const history = await call(second, 'history', undefined, session);
            assert.equal(history.body.results.length, 1);
            assert.equal(history.body.results[0].totalScore, fixture.summary.totalScore);
            assert.equal((await call(second, 'history')).status, 401);
        }
    } finally { await db.close(); }
});

test('Workers kieruje API przed assets i bezpiecznie obsługuje awarię bazy', async () => {
    const worker = createWorker(() => async () => { throw new Error('secret-password'); });
    const response = await worker.fetch(new Request('https://game.test/api/ranking?action=session', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}'
    }), {});
    assert.equal(response.status, 503);
    assert.doesNotMatch(await response.text(), /secret-password/);
    const env = { ASSETS: { fetch: () => new Response('asset') } };
    assert.equal(await (await worker.fetch(new Request('https://game.test/'), env)).text(), 'asset');
    assert.equal((await worker.fetch(new Request('https://game.test/api/private'), env)).status, 404);
});

test('Hyperdrive: transakcja, rollback i zamknięcie połączenia', async () => {
    for (const failure of [false, true]) {
        const calls = [];
        class Client {
            constructor(options) { assert.equal(options.connectionString, 'postgres://hyperdrive'); }
            async connect() { calls.push('connect'); }
            async query(sql) { calls.push(sql); }
            async end() { calls.push('end'); }
        }
        const transact = createTransaction({ HYPERDRIVE: { connectionString: 'postgres://hyperdrive' } }, Client);
        const pending = transact(async () => { if (failure) throw new Error('fail'); return 42; });
        if (failure) await assert.rejects(pending, /fail/);
        else assert.equal(await pending, 42);
        assert.equal(calls.at(-2), failure ? 'ROLLBACK' : 'COMMIT');
        assert.equal(calls.at(-1), 'end');
    }
    await assert.rejects(createTransaction({})(() => {}), /Missing Hyperdrive/);
});

test('lokalny emulator Workers serializuje transakcje i zwalnia blokadę po błędzie', async () => {
    let active = 0;
    class Client {
        async connect() { assert.equal(active++, 0); }
        async query() { await new Promise(resolve => setTimeout(resolve, 1)); }
        async end() { active--; }
    }
    const transact = createTransaction({ HYPERDRIVE: { connectionString: 'local' },
        FARMWARS_LOCAL_DATABASE_EMULATOR: 'true' }, Client);
    const results = await Promise.allSettled([
        transact(async () => { throw new Error('rollback'); }),
        transact(async () => 42)
    ]);
    assert.equal(results[0].status, 'rejected');
    assert.equal(results[1].value, 42);
    assert.equal(active, 0);
});
