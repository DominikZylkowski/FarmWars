import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { createHandler } from '../server/api.mjs';
import { lossReplay } from './replay-fixtures.mjs';

test('utrata cookie: prywatny identyfikator odzyskuje partię i umożliwia zapis wyniku', async () => {
    const db = new PGlite();
    try {
        await db.exec(readFileSync('netlify/database/migrations/0001_initial.sql', 'utf8') +
            readFileSync('netlify/database/migrations/0002_map_sizes.sql', 'utf8'));
        let now = Date.now();
        const handler = createHandler({ transact: work => work(db), clock: () => now });
        async function call(action, body, session = {}, headers = {}) {
            const response = await handler(new Request('https://game.test/api/ranking?action=' + action, {
                method: body === undefined ? 'GET' : 'POST', headers: { 'Content-Type': 'application/json',
                    Cookie: session.cookie || '', 'X-CSRF-Token': session.csrf || '', ...headers },
                body: body === undefined ? undefined : JSON.stringify(body)
            }), { ip: 'recovery-test' });
            return { status: response.status, body: await response.json(), cookie: response.headers.get('set-cookie')?.split(';')[0] };
        }
        async function open() {
            const session = await call('session', {});
            return { cookie: session.cookie, csrf: session.body.csrf };
        }
        const a = await open(), b = await open();
        const clientRunId = '7f01a9b1-1fe4-4c1c-88ae-c58fad01291b';
        const run = (await call('start', { clientRunId, gameSpeed: 3 }, a)).body;
        const fixture = lossReplay(run.seed);
        now += fixture.replay.endMs + 2000;
        const input = { runId: run.runId, nickname: 'Odzyskany', replay: fixture.replay };
        assert.equal((await call('result', input, b)).body.code, 'RUN_NOT_FOUND');
        assert.equal((await call('recover', { runId: run.runId, clientRunId })).status, 401);
        assert.equal((await call('recover', { runId: run.runId, clientRunId }, b, { 'X-CSRF-Token': 'wrong' })).status, 403);
        assert.equal((await call('recover', { runId: run.runId, clientRunId: 'test' }, b)).status, 400);
        assert.equal((await call('recover', { runId: run.runId, clientRunId: '8f01a9b1-1fe4-4c1c-88ae-c58fad01291b' }, b)).status, 404);
        assert.equal((await call('recover', { runId: run.runId, clientRunId }, b)).status, 200);
        assert.equal((await call('result', input, b)).status, 200);
        assert.equal((await call('result', input, b)).status, 200, 'Ponowienie nie duplikuje wyniku');
        assert.equal((await call('history', undefined, b)).body.results.length, 1);
        const result = (await call('leaderboard', undefined, a)).body.results[0];
        assert.equal(result.totalScore, fixture.summary.totalScore);
        assert.equal(JSON.stringify(result).includes(clientRunId), false, 'Publiczny ranking nie ujawnia dowodu odzyskania');
        assert.equal((await call('result', input, a)).status, 404, 'Poprzednie cookie nie daje praw do odzyskanej partii');
    } finally { await db.close(); }
});
