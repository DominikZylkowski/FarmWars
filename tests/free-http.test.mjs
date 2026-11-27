import test from 'node:test';
import assert from 'node:assert/strict';

const base = process.env.FARMWARS_FREE_TEST_URL;
test('workerd Free: gra lokalna, assety, niedostępne API online i prywatność plików', { skip: !base }, async () => {
    assert.ok(['localhost', '127.0.0.1'].includes(new URL(base).hostname), 'Test wyłącznie lokalny');
    const redirect = await fetch(new URL('/?check=free', base), { redirect: 'manual' });
    assert.equal(redirect.status, 307);
    const target = new URL(redirect.headers.get('location'));
    assert.equal(target.searchParams.get('mode'), 'local');
    assert.equal(target.searchParams.get('check'), 'free');
    const page = await fetch(target);
    assert.equal(page.status, 200);
    assert.match(await page.text(), /js\/ranking.js/);
    assert.equal((await fetch(new URL('/js/ranking.js', base))).status, 200);
    const result = await fetch(new URL('/api/ranking?action=result', base), {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}'
    });
    assert.equal(result.status, 503);
    assert.equal((await result.json()).code, 'FREE_ONLINE_VERIFICATION_UNAVAILABLE');
    for (const path of ['/.env', '/server/engine.mjs', '/netlify/database/migrations/0001_initial.sql']) {
        assert.equal((await fetch(new URL(path, base))).status, 404);
    }
});
