// Opcjonalny test QA. Dozwolona jest wyłącznie nazwa osobnego prototypu.
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout } from 'node:timers/promises';
import { lossReplay } from './replay-fixtures.mjs';

const base = process.env.FARMWARS_PROTOTYPE_URL;
test('Cloudflare Free QA: rzeczywisty start, upływ czasu, legalny zapis i retry', { skip: !base, timeout: 150000 }, async () => {
    const url = new URL(base);
    assert.equal(url.protocol, 'https:');
    assert.match(url.hostname, /^farmwars-do-prototype\.[a-z0-9-]+\.workers\.dev$/);
    const health = await fetch(new URL('/__prototype/health', base));
    assert.equal(health.status, 200);
    assert.equal((await health.json()).stage, 'prototype');
    async function call(action, body, session = {}) {
        const response = await fetch(new URL(`/api/ranking?action=${action}`, base), {
            method: body === undefined ? 'GET' : 'POST', headers: {
                'Content-Type': 'application/json', ...(session.cookie ? { Cookie: session.cookie, 'X-CSRF-Token': session.csrf } : {})
            }, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(30000)
        });
        return { status: response.status, body: await response.json(), cookie: response.headers.get('set-cookie')?.split(';')[0] };
    }
    const opened = await call('session', {});
    assert.equal(opened.status, 200, JSON.stringify(opened.body));
    const session = { cookie: opened.cookie, csrf: opened.body.csrf };
    const started = Date.now();
    const input = { clientRunId: randomUUID(), gameSpeed: 3 };
    const runs = await Promise.all([call('start', input, session), call('start', input, session)]);
    assert.equal(runs[0].status, 200, JSON.stringify(runs[0].body));
    assert.deepEqual(runs[0].body, runs[1].body);
    const fixture = lossReplay(runs[0].body.seed);
    const payload = { runId: runs[0].body.runId, nickname: 'Cloudflare QA', replay: fixture.replay };
    assert.equal((await call('result', { ...payload, replay: { events: [], endMs: 0 } }, session)).status, 422);
    const remaining = Math.max(0, fixture.replay.endMs + 2000 - (Date.now() - started));
    console.log(`QA: oczekiwanie ${Math.ceil(remaining / 1000)} s na legalny czas partii.`);
    await setTimeout(remaining);
    const saved = await Promise.all([call('result', payload, session), call('result', payload, session)]);
    assert.deepEqual(saved.map(value => value.status), [200, 200], JSON.stringify(saved));
    const history = await call('history', undefined, session);
    assert.equal(history.body.results.length, 1);
    assert.equal(history.body.results[0].totalScore, fixture.summary.totalScore);
    assert.equal(history.body.results[0].validationLevel, 'replay_verified');
});
