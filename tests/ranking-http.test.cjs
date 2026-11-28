const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../js/ranking.js'), 'utf8');

function createAdapter(href, fetch) {
    const context = vm.createContext({ window: { location: new URL(href) }, URL, URLSearchParams, AbortSignal, fetch, getMapDefinition: id => ({ id }) });
    vm.runInContext(source, context);
    return vm.runInContext('rankingRepository', context);
}

test('adapter HTTP rejestruje partię raz i odczytuje wszystkie strony prywatnej historii', async () => {
    const calls = [];
    const ranking = createAdapter('http://localhost/farmwars/', async (url, options) => {
        const action = url.searchParams.get('action');
        calls.push(action);
        assert.equal(url.pathname, '/farmwars/api/ranking');
        assert.equal(options.credentials, 'same-origin');
        if (action === 'session') return { ok: true, json: async () => ({ csrf: 'token' }) };
        if (action === 'start') {
            assert.equal(options.headers['X-CSRF-Token'], 'token');
            assert.deepEqual(JSON.parse(options.body), { clientRunId: 'client', gameSpeed: 1 });
            return { ok: true, json: async () => ({ runId: 'server' }) };
        }
        const offset = Number(url.searchParams.get('offset'));
        return { ok: true, json: async () => ({ results: [offset], nextOffset: offset ? null : 100 }) };
    });
    const start = ranking.startRun('client');
    assert.equal(ranking.startRun('client'), start);
    assert.equal((await start).runId, 'server');
    assert.deepEqual(Array.from(await ranking.getHistory()), [0, 100]);
    assert.deepEqual(calls, ['session', 'start', 'history', 'history']);
});

test('adapter ponawia połączenie po awarii i pomija API w trybie lokalnym', async () => {
    let attempts = 0;
    const ranking = createAdapter('http://localhost/farmwars/', async url => {
        if (++attempts === 1) throw new Error('offline');
        return { ok: true, json: async () => url.searchParams.get('action') === 'session'
            ? { csrf: 'token' } : { runId: 'server' } };
    });
    await assert.rejects(ranking.startRun('client'), /Zapis online jest niedostępny/);
    assert.equal((await ranking.startRun('client')).runId, 'server');
    for (const url of [
        'file:///farmwars/index.html'
    ]) {
        const local = createAdapter(url, () => assert.fail('Tryb lokalny wywołał API'));
        assert.equal(local.startRun('client'), undefined);
    }
});


test('ranking online pobiera wspólne wyniki i odświeża je przy ponownym otwarciu', async () => {
    const calls = [];
    const ranking = createAdapter('https://game.test/', async url => {
        const action = url.searchParams.get('action');
        calls.push(action);
        if (action === 'session') return { ok: true, json: async () => ({ csrf: 'token' }) };
        assert.equal(action, 'leaderboard');
        assert.equal(url.searchParams.get('mapId'), 'normal');
        return { ok: true, json: async () => ({ results: [
            { playerId: 'other-computer', nickname: 'Gracz', totalScore: 123, mapId: 'normal', gameMode: 'standard' }
        ], nextOffset: null }) };
    });
    for (let i = 0; i < 2; i++) {
        const results = await ranking.getLeaderboard('normal', 'standard');
        assert.equal(results[0].playerId, 'other-computer');
    }
    assert.deepEqual(calls, ['session', 'leaderboard', 'leaderboard']);
});


test('stare linki mode=local przez HTTP nadal korzystają z serwera', async () => {
    for (const href of ['https://game.test/?mode=local', 'http://localhost/?mode=local']) {
        const calls = [];
        const ranking = createAdapter(href, async url => {
            const action = url.searchParams.get('action');
            calls.push(action);
            return { ok: true, json: async () => action === 'session' ? { csrf: 'token' } : { runId: 'online' } };
        });
        assert.equal((await ranking.startRun('new-game')).runId, 'online');
        assert.deepEqual(calls, ['session', 'start']);
    }
});
