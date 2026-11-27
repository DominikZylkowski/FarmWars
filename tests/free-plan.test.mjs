import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import worker from '../cloudflare/free-worker.mjs';
import { validateReplay } from '../server/engine.mjs';

test('konfiguracja Free nie wymaga podwyższonego CPU ani płatnych usług', () => {
    const config = readFileSync('wrangler.legacy-free.jsonc', 'utf8');
    assert.doesNotMatch(config, /"cpu_ms"|"queues"|"containers"/);
    assert.match(config, /"main": "cloudflare\/free-worker.mjs"/);
    assert.match(config, /"binding": "HYPERDRIVE"/);
});

test('Free prowadzi do gry lokalnej i zachowuje pozostałe parametry URL', async () => {
    const env = { ASSETS: { fetch: () => new Response('unchanged assets') } };
    for (const path of ['/?a=1#game', '/index.html?mode=online&a=1']) {
        const response = await worker.fetch(new Request(`https://game.test${path}`), env);
        assert.equal(response.status, 307);
        const target = new URL(response.headers.get('location'));
        assert.equal(target.searchParams.get('mode'), 'local');
        assert.equal(target.searchParams.get('a'), '1');
    }
    assert.equal(await (await worker.fetch(new Request('https://game.test/?mode=local'), env)).text(), 'unchanged assets');
});

test('Free nie akceptuje ani nie oznacza niezbadanych wyników jako zweryfikowane', async () => {
    const env = { ASSETS: { fetch: () => assert.fail('API must not reach assets') },
        get HYPERDRIVE() { assert.fail('Fallback must not consume database queries'); } };
    for (const action of ['session', 'start', 'result', 'history']) {
        const response = await worker.fetch(new Request(`https://game.test/api/ranking?action=${action}`), env);
        assert.equal(response.status, 503);
        assert.equal((await response.json()).code, 'FREE_ONLINE_VERIFICATION_UNAVAILABLE');
        assert.equal(response.headers.get('cache-control'), 'no-store');
    }
});

test('szybsza walidacja zachowuje zamknięty schemat i odrzuca pola dziedziczone', () => {
    const valid = { type: 'hit', at: 0, enemyId: 1 };
    validateReplay({ events: [valid], endMs: 0 });
    for (const event of [
        { ...valid, damage: 999 },
        { type: 'hit', at: 0, other: 1 },
        Object.assign(Object.create({ enemyId: 1 }), { type: 'hit', at: 0, other: 1 }),
        Object.assign(Object.create({ at: 0 }), { type: 'hit', enemyId: 1, other: 1 }),
        { type: '__proto__', at: 0 },
        { type: 'speed', speed: 999, at: 0 }
    ]) assert.throws(() => validateReplay({ events: [event], endMs: 0 }));
});
