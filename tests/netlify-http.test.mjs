import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout } from 'node:timers/promises';
import { lossReplay } from './replay-fixtures.mjs';

const base = process.env.FARMWARS_TEST_URL;
test('HTTP i PostgreSQL: osobne sesje, legalny replay, wynik, historia i równoległy retry', { skip: !base, timeout: 120000 }, async () => {
    const url = new URL(base);
    assert.ok(['localhost', '127.0.0.1'].includes(url.hostname) || url.hostname === 'codex-clean-farmwars-20261125--fabulous-medovik-44941b.netlify.app', 'Test musi wskazywać localhost lub przeznaczony podgląd; nigdy produkcję.');
    async function request(action, body, session = {}) {
        const response = await fetch(new URL(`/api/ranking?action=${action}`, base), {
            method: body === undefined ? 'GET' : 'POST', headers: { ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
                ...(session.cookie ? { Cookie: session.cookie, 'X-CSRF-Token': session.csrf } : {}) },
            body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(30000)
        });
        return { status: response.status, body: await response.json(), cookie: response.headers.get('set-cookie')?.split(';')[0] };
    }
    async function open() {
        const result = await request('session', {});
        assert.equal(result.status, 200, JSON.stringify(result.body));
        return { cookie: result.cookie, csrf: result.body.csrf };
    }
    const [a, b] = await Promise.all([open(), open()]);
    assert.notEqual(a.cookie, b.cookie);
    const startTime = Date.now();
    const input = { clientRunId: randomUUID(), gameSpeed: 3 };
    const starts = await Promise.all([request('start', input, a), request('start', input, a)]);
    assert.equal(starts[0].status, 200, JSON.stringify(starts[0].body));
    assert.deepEqual(starts[0].body, starts[1].body);
    const run = starts[0].body;
    const fixture = lossReplay(run.seed);
    assert.equal((await request('result', { runId: run.runId, nickname: 'Test SQL', replay: { events: [], endMs: 0 } }, a)).status, 422);
    const payload = { runId: run.runId, nickname: "Test ' SQL", replay: fixture.replay, summary: { totalScore: 999999999, status: 'won' } };
    assert.equal((await request('result', payload, b)).status, 404);
    const remaining = Math.max(0, fixture.replay.endMs + 1200 - (Date.now() - startTime));
    console.log(`Czekanie na rzeczywisty czas legalnej partii: ${Math.ceil(remaining / 1000)} s; bez odpytywania serwera.`);
    await setTimeout(remaining);
    const results = await Promise.all([request('result', payload, a), request('result', payload, a)]);
    assert.deepEqual(results.map(result => result.status), [200, 200], JSON.stringify(results));
    const history = await request('history', undefined, a);
    assert.equal(history.body.results.filter(row => row.runId === run.runId).length, 1);
    assert.equal(history.body.results[0].totalScore, fixture.summary.totalScore);
    assert.equal(history.body.results[0].status, 'lost');
    assert.equal(history.body.results[0].validationLevel, 'replay_verified');
    assert.equal((await request('history', undefined, b)).body.results.length, 0);
    for (const path of ['/private-backups/before-netlify-only-20261125/package.json', '/netlify/database/migrations/0001_initial.sql', '/.env']) {
        assert.equal((await fetch(new URL(path, base))).status, 404);
    }
});
