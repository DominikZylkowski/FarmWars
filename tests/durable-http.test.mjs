// Samodzielny workerd + SQLite-backed DO + TCP PostgreSQL/PGlite w pamięci.
// Nie przyjmuje zewnętrznego URL bazy i nigdy nie łączy się z produkcją.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { build } from 'esbuild';
import { Miniflare, Log, LogLevel, convertV4MiniflareOptions } from 'miniflare';
import { NetlifyDB } from '@netlify/database-dev';
import { lossReplay } from './replay-fixtures.mjs';
import { createHandler } from '../netlify/functions/api.mjs';
import { createEngine } from '../netlify/server/engine.mjs';
import { mapDefinitions } from '../server/generated/game-runtime.mjs';

const require = createRequire(import.meta.url);
const { simulateBalance } = require('./balance-simulation.cjs');
const { createGame } = require('./game-harness.cjs');

test('workerd: prawdziwy DO, Hyperdrive lokalnie, wygrana, oszustwa, współbieżność i restart', { timeout: 180000 }, async () => {
    const db = new NetlifyDB({ logger: () => {} });
    let mf;
    let databaseStopped = false;
    try {
        const connection = new URL(await db.start());
        assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(connection.hostname));
        connection.password = 'local-development';
        await db.exec((readFileSync('netlify/database/migrations/0001_initial.sql', 'utf8') + readFileSync('netlify/database/migrations/0002_map_sizes.sql', 'utf8')));
        const bundle = await build({ entryPoints: ['cloudflare/durable-worker.mjs'], bundle: true,
            format: 'esm', platform: 'node', target: 'es2022', conditions: ['workerd', 'worker'],
            banner: { js: "import { createRequire as __createRequire } from 'node:module'; const require = __createRequire('/worker.js');" },
            external: ['cloudflare:workers', 'node:*'], write: false });
        const options = { workers: [{ name: 'farmwars-do-test',
            modules: true, script: bundle.outputFiles[0].text,
            compatibilityDate: '2026-11-27', compatibilityFlags: ['nodejs_compat'],
            durableObjects: { REPLAY_VERIFIERS: { className: 'ReplayVerifier', useSQLite: true } },
            hyperdrives: { HYPERDRIVE: connection.href },
            bindings: { FARMWARS_LOCAL_DATABASE_EMULATOR: 'true' },
            serviceBindings: { ASSETS: () => new Response('assets') }
            }],
            log: new Log(LogLevel.ERROR)
        };
        mf = new Miniflare(convertV4MiniflareOptions(options));
        await mf.ready;
        async function call(action, body, session = {}, headers = {}) {
            const response = await mf.dispatchFetch(`https://game.test/api/ranking?action=${action}`, {
                method: body === undefined ? 'GET' : 'POST', headers: {
                    'Content-Type': 'application/json', Cookie: session.cookie || '',
                    'X-CSRF-Token': session.csrf || '', ...headers
                }, body: body === undefined ? undefined : JSON.stringify(body)
            });
            return { status: response.status, body: await response.json(), cookie: response.headers.get('set-cookie')?.split(';')[0] };
        }
        async function open() {
            const result = await call('session', {});
            assert.equal(result.status, 200, JSON.stringify(result));
            return { cookie: result.cookie, csrf: result.body.csrf };
        }
        const [a, b] = await Promise.all([open(), open()]);
        assert.notEqual(a.cookie, b.cookie);
        assert.equal((await call('start', { clientRunId: 'win' }, a, { 'X-CSRF-Token': 'wrong' })).status, 403);
        assert.equal((await call('session', {}, a, { Origin: 'https://evil.test' })).status, 403);
        assert.equal((await call('session', {}, a, { 'Sec-Fetch-Site': 'cross-site' })).status, 403);
        const input = { clientRunId: 'win', gameSpeed: 1 };
        const starts = await Promise.all([call('start', input, a), call('start', input, a)]);
        assert.equal(starts[0].status, 200, JSON.stringify(starts));
        assert.deepEqual(starts[0].body, starts[1].body);
        const run = starts[0].body;
        assert.equal((await call('start', { ...input, gameSpeed: 2 }, a)).status, 409);
        const win = simulateBalance(1, { captureReplay: true });
        assert.equal(win.status, 'won');
        const payload = { runId: run.runId, nickname: 'DO QA', replay: win.replay,
            summary: { totalScore: 99999999, status: 'lost' } };
        // Tylko lokalne fixture: wymuszamy seed i wiek rekordu, aby nie czekać
        // kilkudziesięciu minut na pełne 10 fal. Nie ma obejścia zegara w API.
        await db.query('UPDATE game_runs SET seed=1 WHERE id=$1', [run.runId]);
        assert.equal((await call('result', payload, a)).status, 422);
        await db.query("UPDATE game_runs SET created_at=CURRENT_TIMESTAMP-INTERVAL '1 day' WHERE id=$1", [run.runId]);
        assert.equal((await call('result', { ...payload, replay: { events: [], endMs: 0 } }, a)).status, 422);
        assert.equal((await call('result', { ...payload, replay: { events: [{ at: 0, type: 'place', tileId: 49, item: 'cannon' }], endMs: 1000 } }, a)).status, 422);
        assert.equal((await call('result', payload, b)).status, 404);
        const saved = await Promise.all([call('result', payload, a), call('result', payload, a)]);
        assert.deepEqual(saved.map(value => value.status), [200, 200], JSON.stringify(saved));
        const row = (await db.query('SELECT summary FROM game_runs WHERE id=$1', [run.runId])).rows[0];
        assert.equal(row.summary.totalScore, win.summary.totalScore);
        assert.equal(row.summary.status, 'won');
        assert.equal(row.summary.reachedLevel, 10);
        assert.deepEqual(row.summary.points, win.summary.points);

        await mf.dispose();
        mf = new Miniflare(convertV4MiniflareOptions(options)); // Nowy runtime i instancje, ten sam PG.
        await mf.ready;
        assert.equal((await call('result', payload, a)).status, 200, 'Retry po utracie potwierdzenia i restarcie');
        assert.equal((await call('result', { ...payload, nickname: 'Inna' }, a)).status, 409);
        const history = await call('history', undefined, a);
        assert.equal(history.body.results.length, 1);
        assert.equal(history.body.results[0].validationLevel, 'replay_verified');
        assert.equal((await call('history', undefined, b)).body.results.length, 0);

        const loser = await call('start', { clientRunId: 'loss', gameSpeed: 3 }, b);
        const loss = lossReplay(loser.body.seed);
        await db.query("UPDATE game_runs SET created_at=CURRENT_TIMESTAMP-INTERVAL '1 day' WHERE id=$1", [loser.body.runId]);
        assert.equal((await call('result', { runId: loser.body.runId, nickname: 'Loss QA', replay: loss.replay }, b)).status, 200);

        // Ten sam cookie i rekord są czytelne przez niezależny adapter Netlify.
        const netlify = createHandler({ transact: work => db.transaction(work) });
        const netlifyHistory = await netlify(new Request('https://game.test/api/ranking?action=history', { headers: { Cookie: a.cookie } }));
        assert.equal((await netlifyHistory.json()).results[0].totalScore, win.summary.totalScore);

        // Rejestr prawdziwego klienta: pauza, zmiana szybkości i reload.
        const pausedRun = (await call('start', { clientRunId: 'pause-reload', gameSpeed: 3 }, a)).body;
        await db.query("UPDATE game_runs SET seed=42,created_at=CURRENT_TIMESTAMP-INTERVAL '1 day' WHERE id=$1", [pausedRun.runId]);
        const browser = { balanceVersion:3, baseGameSpeed: 1.1, location: new URL('https://game.test/'),
            fetch: async url => ({ ok: true, json: async () => url.searchParams.get('action') === 'session'
                ? { csrf: 'token' } : { ...pausedRun, seed: 42, gameSpeed: 3 } }) };
        const game = createGame({ gameSpeed: '3' }, browser);
        await game.run('handleStartButton()');
        game.run('finishTutorial()');
        game.advance(1000);
        game.run("handlePlayerAction({ type: 'collect', tileId: gameState.tiles.find(t => t.object?.type === 'grass').id })");
        game.run('setGameSpeed(1.5); setGamePaused(true)');
        game.advance(5000);
        const resumed = createGame(Object.fromEntries(game.storage), browser);
        resumed.document.getElementById('continueSavedGameButton').onclick();
        resumed.advance(1000);
        resumed.run('setGameSpeed(3)');
        resumed.advance(300000, 1);
        const pausedPayload = JSON.parse(resumed.run('JSON.stringify(replaySession.payload())'));
        assert.equal((await call('result', { ...pausedPayload, nickname: 'Reload QA' }, a)).status, 200);
        const pausedScore = (await db.query('SELECT summary FROM game_runs WHERE id=$1', [pausedRun.runId])).rows[0].summary;
        assert.equal(pausedScore.totalScore, resumed.summary().totalScore);
        assert.deepEqual(pausedScore.points, resumed.summary().points);

        const outdated = (await call('start', { clientRunId: 'old-rules', gameSpeed: 3 }, b)).body;
        await db.query('UPDATE game_runs SET rules_version=$1 WHERE id=$2', ['old', outdated.runId]);
        const changed = await call('result', { runId: outdated.runId, nickname: 'Rules QA', replay: { events: [], endMs: 0 } }, b);
        assert.equal(changed.status, 409);
        assert.equal(changed.body.code, 'RULES_CHANGED');
        assert.equal((await call('session', { padding: 'x'.repeat(5000) })).status, 413);
        assert.equal((await call('result', { padding: 'x'.repeat(2000001) }, a)).status, 413);
        assert.equal((await call('session', undefined)).status, 405);
        assert.equal((await mf.dispatchFetch('https://game.test/api/private')).status, 404);

        const limited = await open();
        for (let index = 0; index < 19; index++) assert.equal((await call('session', {}, limited)).status, 200);
        assert.equal((await call('session', {}, limited)).status, 429);

        for (const map of mapDefinitions) {
            const player = await open();
            const registered = await call('start', { clientRunId: `map-${map.id}`, gameSpeed:3, mapId:map.id }, player);
            assert.equal(registered.status,200);
            const engine = createEngine(registered.body.seed,3,'map-do',map.id);
            const score = JSON.parse(engine.run('advanceGameTo(600000);JSON.stringify(getScoreSummary())'));
            await db.query("UPDATE game_runs SET created_at=CURRENT_TIMESTAMP-INTERVAL '1 day' WHERE id=$1",[registered.body.runId]);
            const result = await call('result',{runId:registered.body.runId,nickname:'Map DO',
                replay:{events:[],endMs:score.activeTimeSeconds*1000}},player);
            assert.equal(result.status,200);
            const records = await call('history',undefined,player);
            assert.equal(records.body.results[0].mapId,map.id);
            assert.equal(records.body.results[0].mapRows,map.rows);
            assert.equal(records.body.results[0].totalScore,score.totalScore);
        }

        // Awarie SQL nie zwracają hasła, URL połączenia ani treści zapytań.
        await db.stop();
        databaseStopped = true;
        const unavailable = await call('history', undefined, a);
        assert.equal(unavailable.status, 503);
        assert.doesNotMatch(JSON.stringify(unavailable), /postgres:|local-development|SELECT/);
    } finally {
        if (mf) await mf.dispose();
        if (!databaseStopped) await db.stop();
    }
});
