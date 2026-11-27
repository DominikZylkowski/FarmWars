import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import router, { CLIENT_IP_HEADER } from '../cloudflare/durable-router.mjs';
import { createVerifierService } from '../cloudflare/verifier-service.mjs';
import { createHandler } from '../netlify/functions/api.mjs';
import { lossReplay } from './replay-fixtures.mjs';

test('router przekazuje strumień bez parsowania, zachowuje origin/cookie i nadpisuje podszyte IP', async () => {
    const token = 'a'.repeat(64);
    let route;
    const env = { REPLAY_VERIFIERS: {
        idFromName(name) { route = name; return name; },
        get() { return { async fetch(request) {
            assert.equal(request.headers.get(CLIENT_IP_HEADER), '192.0.2.1');
            assert.equal(request.headers.get('origin'), 'https://game.test');
            assert.equal(request.headers.get('cookie'), `FarmWarsSession=${token}`);
            assert.equal(await request.text(), 'this is deliberately not JSON');
            return new Response('DO');
        } }; }
    } };
    const request = new Request('https://game.test/api/ranking?action=result', {
        method: 'POST', body: 'this is deliberately not JSON', headers: {
            Cookie: `FarmWarsSession=${token}`, Origin: 'https://game.test',
            'CF-Connecting-IP': '192.0.2.1', [CLIENT_IP_HEADER]: 'attacker'
        }
    });
    assert.equal(await (await router.fetch(request, env)).text(), 'DO');
    assert.match(route, /^[a-f0-9]{64}$/);
    assert.notEqual(route, token);
    const failure = await router.fetch(new Request('https://game.test/api/ranking?action=history'), {
        REPLAY_VERIFIERS: { idFromName: value => value, get() { throw new Error('internal-secret'); } }
    });
    assert.equal(failure.status, 503);
    assert.doesNotMatch(await failure.text(), /internal-secret/);
});

test('Durable Object i Netlify: wspólne dane, restart, CSRF, oszustwa, retry, limity i awaria', async () => {
    const db = new PGlite();
    try {
        await db.exec((readFileSync('netlify/database/migrations/0001_initial.sql', 'utf8') + readFileSync('netlify/database/migrations/0002_map_sizes.sql', 'utf8')));
        let queue = Promise.resolve();
        const transact = work => {
            const pending = queue.then(async () => {
                await db.query('BEGIN');
                try { const result = await work(db); await db.query('COMMIT'); return result; }
                catch (error) { await db.query('ROLLBACK'); throw error; }
            });
            queue = pending.catch(() => {});
            return pending;
        };
        let now = Date.now();
        const objects = new Map();
        const env = { REPLAY_VERIFIERS: {
            idFromName: name => name,
            get(name) {
                if (!objects.has(name)) objects.set(name, createVerifierService({}, { transact, clock: () => now }));
                return objects.get(name);
            }
        } };
        const netlify = createHandler({ transact, clock: () => now });
        async function call(action, body, session = {}, extra = {}, hosting = 'durable') {
            const request = new Request(`https://game.test/api/ranking?action=${action}`, {
                method: body === undefined ? 'GET' : 'POST', headers: {
                    'Content-Type': 'application/json', Cookie: session.cookie || '',
                    'X-CSRF-Token': session.csrf || '', 'CF-Connecting-IP': '192.0.2.2', ...extra
                }, body: body === undefined ? undefined : JSON.stringify(body)
            });
            const response = hosting === 'durable' ? await router.fetch(request, env) : await netlify(request, { ip: '192.0.2.2' });
            return { status: response.status, body: await response.json(), cookie: response.headers.get('set-cookie')?.split(';')[0] };
        }
        const opened = await call('session', {});
        const session = { cookie: opened.cookie, csrf: opened.body.csrf };
        assert.equal(opened.status, 200);
        assert.equal((await call('start', { clientRunId: 'run' }, session, { 'X-CSRF-Token': 'bad' })).status, 403);
        assert.equal((await call('session', {}, session, { Origin: 'https://evil.test' })).status, 403);
        assert.equal((await call('session', {}, session, { 'Sec-Fetch-Site': 'cross-site' })).status, 403);
        const input = { clientRunId: 'run', gameSpeed: 3 };
        const starts = await Promise.all([call('start', input, session), call('start', input, session, {}, 'netlify')]);
        assert.equal(starts[0].status, 200);
        assert.deepEqual(starts[0].body, starts[1].body);
        const run = starts[0].body;
        const fixture = lossReplay(run.seed);
        const payload = { runId: run.runId, nickname: 'Durable', replay: fixture.replay, summary: { totalScore: 99999999 } };
        assert.equal((await call('result', payload, session)).status, 422);
        assert.equal((await call('result', payload)).status, 401);
        now += fixture.replay.endMs + 2000;
        let failAfterUpdate = true;
        const interrupted = createVerifierService({}, { clock: () => now,
            transact: work => transact(client => work({
                async query(sql, params) {
                    const result = await client.query(sql, params);
                    if (failAfterUpdate && sql.startsWith('UPDATE game_runs')) {
                        failAfterUpdate = false;
                        throw new Error('Interrupted before commit');
                    }
                    return result;
                }
            })) });
        const interruptedResponse = await interrupted.fetch(new Request('https://game.test/api/ranking?action=result', {
            method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: session.cookie,
                'X-CSRF-Token': session.csrf, [CLIENT_IP_HEADER]: '192.0.2.2' }, body: JSON.stringify(payload)
        }));
        assert.equal(interruptedResponse.status, 503);
        assert.equal((await db.query('SELECT result_hash FROM game_runs WHERE id=$1', [run.runId])).rows[0].result_hash, null);
        objects.clear(); // Restart wszystkich instancji bez utraty danych PostgreSQL.
        const saved = await Promise.all([call('result', payload, session), call('result', payload, session)]);
        assert.deepEqual(saved.map(value => value.status), [200, 200]);
        objects.clear(); // Utracone potwierdzenie zapisu: retry po restarcie.
        assert.equal((await call('result', payload, session)).status, 200);
        assert.equal((await call('result', { ...payload, nickname: 'Inna' }, session)).status, 409);
        const history = await call('history', undefined, session, {}, 'netlify');
        assert.equal(history.body.results.length, 1);
        assert.equal(history.body.results[0].totalScore, fixture.summary.totalScore);
        assert.equal(history.body.results[0].validationLevel, 'replay_verified');
        const other = await call('session', {});
        const stranger = { cookie: other.cookie, csrf: other.body.csrf };
        assert.equal((await call('result', payload, stranger)).status, 404);
        assert.equal((await call('history', undefined, stranger)).body.results.length, 0);
        assert.equal((await call('session', { padding: 'x'.repeat(5000) })).status, 413);
        assert.equal((await call('result', { padding: 'x'.repeat(2000001) }, session)).status, 413);
        assert.equal((await call('session', undefined)).status, 405);
        const service = createVerifierService({}, { transact: async () => { throw new Error('private DB password'); } });
        const failed = await service.fetch(new Request('https://game.test/api/ranking?action=history', { headers: { [CLIENT_IP_HEADER]: 'test' } }));
        assert.equal(failed.status, 503);
        assert.doesNotMatch(await failed.text(), /private|password/);
        assert.equal((await service.fetch(new Request('https://game.test/api/ranking?action=history'))).status, 403);
        now += 60000;
        for (let index = 0; index < 20; index++) assert.equal((await call('session', {}, session)).status, 200);
        assert.equal((await call('session', {}, session)).status, 429);
        now += 31 * 86400000;
        assert.equal((await call('history', undefined, session)).status, 401);
    } finally { await db.close(); }
});

test('prototyp ma osobną nazwę, SQLite namespace, brak CPU Paid i brak automatycznej publikacji', () => {
    const config = JSON.parse(readFileSync('wrangler.prototype.jsonc', 'utf8'));
    assert.equal(config.name, 'farmwars-do-prototype');
    assert.deepEqual(config.migrations[0].new_sqlite_classes, ['ReplayVerifier']);
    assert.equal(config.limits, undefined);
    assert.notEqual(JSON.parse(readFileSync('wrangler.prototype.jsonc', 'utf8')).main,
        readFileSync('wrangler.jsonc', 'utf8').match(/"main": "([^"]+)"/)[1]);
    assert.doesNotMatch(readFileSync('.github/workflows/cloudflare.yml', 'utf8'), /run:.*deploy.*prototype/);
});
