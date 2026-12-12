const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../js/ranking.js'), 'utf8');

function createAdapter(href, fetch) {
    const context = vm.createContext({ window: { location: new URL(href) }, URL, URLSearchParams, AbortSignal, fetch,
        setTimeout: callback => callback(), getMapDefinition: id => ({ id }) });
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
    assert.equal((await ranking.startRun('client')).runId, 'server');
    assert.equal(attempts, 3, 'Awaria sesji jest ponawiana automatycznie przed startem');
    let offline = true;
    const unavailable = createAdapter('https://game.test/', async url => {
        if (offline) throw new Error('offline');
        return { ok: true, json: async () => url.searchParams.get('action') === 'session'
            ? { csrf: 'token' } : { runId: 'recovered' } };
    });
    await assert.rejects(unavailable.startRun('client'), /Zapis online jest niedostępny/);
    offline = false;
    assert.equal((await unavailable.startRun('client')).runId, 'recovered');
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
            { schemaVersion:5,playerId: 'other-computer', nickname: 'Gracz', totalScore: 123, mapId: 'normal', gameMode: 'standard' }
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


test('nieaktualny token sesji jest odświeżany i zapis startu jest ponawiany raz', async () => {
    const calls = [];
    let sessions = 0, starts = 0;
    const ranking = createAdapter('https://game.test/', async (url, options) => {
        const action = url.searchParams.get('action'); calls.push(action);
        if (action === 'session') return { ok: true, json: async () => ({ csrf: 'token-' + ++sessions }) };
        if (++starts === 1) return { ok: false, status: 403, json: async () => ({ error: 'Nieprawidłowy token sesji.', code: 'INVALID_CSRF' }) };
        assert.equal(options.headers['X-CSRF-Token'], 'token-2');
        return { ok: true, json: async () => ({ runId: 'recovered-start' }) };
    });
    assert.equal((await ranking.startRun('client')).runId, 'recovered-start');
    assert.deepEqual(calls, ['session', 'start', 'session', 'start']);
});

test('wynik odzyskuje partię po zmianie cookie również w trakcie etapowej weryfikacji', async () => {
    const calls = [];
    let stage = 0;
    const context = vm.createContext({ window: { location: new URL('https://game.test/') }, URL, AbortSignal,
        replaySession: { clientRunId: '7f01a9b1-1fe4-4c1c-88ae-c58fad01291b', payload: () => ({ runId: 'a'.repeat(32), replay: { events: [], endMs: 2000 } }) },
        fetch: async (url, options) => {
            const action = url.searchParams.get('action'); calls.push(action);
            if (action === 'session') return { ok: true, json: async () => ({ csrf: 'csrf' }) };
            if (action === 'recover') {
                assert.equal(JSON.parse(options.body).clientRunId, '7f01a9b1-1fe4-4c1c-88ae-c58fad01291b');
                return { ok: true, json: async () => ({ recovered: true }) };
            }
            if (++stage === 1) return { ok: true, json: async () => ({ pending: true, runId: 'a'.repeat(32), verificationId: 'b'.repeat(64), verifiedMs: 1000, endMs: 2000 }) };
            if (stage === 2) return { ok: false, status: 404, json: async () => ({ error: 'Nie znaleziono partii.', code: 'RUN_NOT_FOUND' }) };
            return { ok: true, json: async () => ({ saved: true }) };
        } });
    vm.runInContext(source, context);
    assert.equal((await vm.runInContext("onlineRanking.saveResult('Gracz', {})", context)).saved, true);
    assert.deepEqual(calls, ['session', 'result', 'result', 'recover', 'result']);
});


test('ranking odnawia wygasłą sesję również podczas odczytu', async () => {
    let sessions = 0, reads = 0;
    const ranking = createAdapter('https://game.test/', async url => {
        if (url.searchParams.get('action') === 'session') return { ok: true, json: async () => ({ csrf: 'token-' + ++sessions }) };
        if (++reads === 1) return { ok: false, status: 401, json: async () => ({ error: 'Sesja wygasła.', code: 'UNAUTHENTICATED' }) };
        return { ok: true, json: async () => ({ results: [], nextOffset: null }) };
    });
    assert.deepEqual(Array.from(await ranking.getLeaderboard('normal', 'standard')), []);
    assert.equal(sessions, 2);
    assert.equal(reads, 2);
});

test('zbiorczy ranking pobiera wszystkie mapy i zachowuje osobne najlepsze wyniki map oraz trybów', async () => {
    const calls = [];
    const results = [
        { playerId: 'player', nickname: 'Gracz', totalScore: 100, mapId: 'normal', gameMode: 'standard' },
        { playerId: 'player', nickname: 'Gracz', totalScore: 50, mapId: 'normal', gameMode: 'standard' },
        { playerId: 'player', nickname: 'Gracz', totalScore: 22763, mapId: 'gigantic' },
        { playerId: 'player', nickname: 'Gracz', totalScore: 1000, mapId: 'normal', gameMode: 'endless' }
    ];
    const ranking = createAdapter('https://game.test/', async url => {
        if (url.searchParams.get('action') === 'session') return { ok: true, json: async () => ({ csrf: 'token' }) };
        calls.push(url.searchParams.get('mapId'));
        return { ok: true, json: async () => ({ results, nextOffset: null }) };
    });
    assert.deepEqual(Array.from(await ranking.getLeaderboard('all', 'all'), row => row.totalScore), [22763, 1000, 100]);
    assert.deepEqual(calls, [null], 'Brak filtra mapId w API dla zbiorczego widoku');
    assert.deepEqual(Array.from(await ranking.getLeaderboard('gigantic', 'standard'), row => row.totalScore), [22763]);
    assert.deepEqual(Array.from(await ranking.getLeaderboard('all', 'endless'), row => row.totalScore), [1000]);
});
