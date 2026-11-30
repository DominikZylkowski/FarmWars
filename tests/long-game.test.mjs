import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import codec from '../js/replay_codec.js';
import { createReplaySession, endlessRulesVersion } from '../server/generated/game-runtime.mjs';
import { validateReplay } from '../server/engine.mjs';
import { registerRun, saveResult, readHistory } from '../server/results.mjs';
const { simulateBalance } = createRequire(import.meta.url)('./balance-simulation.cjs');

test('format kompaktowy zachowuje dokładne czasy i argumenty 200 000 akcji; nieznane kody i nadmiarowe pola odpadają', () => {
    const events = Array.from({ length: 200000 }, (_, i) => ({ type: 'hit', enemyId: i + 1, at: i * 100 / 3 }));
    const replay = { events, endMs: events.at(-1).at };
    const packed = codec.pack(replay);
    assert.deepEqual(codec.unpack(packed), replay);
    validateReplay(codec.unpack(packed));
    assert.ok(Buffer.byteLength(JSON.stringify(packed)) < Buffer.byteLength(JSON.stringify(replay)) * 0.65);
    for (const invalid of [{ ...packed, events: [[0, 99]] }, { ...packed, events: [[0, 5, 1, 999]] },
        { ...packed, events: [[0, 1.5, 1]] }, { ...packed, checkpoint: {} }, { ...packed, format: 'bad' },
        { events: Array(200001), endMs: 0 }]) assert.throws(() => codec.unpack(invalid));
    assert.throws(() => validateReplay(codec.unpack({ format: 'compact-v1', events: [[0, 5, -1]], endMs: 0 })));
});

test('weryfikacja etapowa po serializacji daje identyczny legalny wynik', () => {
    const game = simulateBalance(1, { strategy:'swarm',cannonColumns:4,playUntilMs:1200000,captureReplay: true, gameMode: 'endless' });
    let checkpoint = null, result, chunks = 0;
    do {
        result = createReplaySession(1, 1, 'balance', 'normal', undefined, 'endless', true, checkpoint).process(game.replay, true);
        if (!result.done) checkpoint = JSON.parse(JSON.stringify(result.checkpoint));
        chunks++;
    } while (!result.done && chunks < 512);
    assert.ok(result.done && chunks > 1);
    assert.equal(result.summary.totalScore, game.summary.totalScore);
    assert.deepEqual(result.summary.points, game.summary.points);
    assert.deepEqual(result.summary.remainingResources, game.summary.remainingResources);
});

test('PostgreSQL: serwerowy checkpoint, restart, izolacja, konflikt wejścia i finalna idempotencja', async () => {
    const db = new PGlite();
    try {
        for (const file of ['0001_initial.sql', '0002_map_sizes.sql']) await db.exec(readFileSync(`netlify/database/migrations/${file}`, 'utf8'));
        const owner = 'a'.repeat(32);
        await db.query('INSERT INTO game_sessions(id,token_hash,csrf,created_at,expires_at) VALUES($1,$2,$3,$4,$5)', [owner, 'b'.repeat(64), 'c'.repeat(64), '2026-01-01', '2030-01-01']);
        const run = await registerRun(db, owner, { clientRunId: 'staged', gameMode: 'endless' });
        const game = simulateBalance(1, { strategy:'swarm',cannonColumns:4,playUntilMs:1200000,captureReplay: true, gameMode: 'endless' });
        await db.query('UPDATE game_runs SET seed=1,created_at=$1 WHERE id=$2', [new Date(Date.now() - 86400000), run.runId]);
        assert.equal(run.rulesVersion, endlessRulesVersion);
        // Ten sam zakończony replay z końcem żądania >1 h wymusza ścieżkę etapową.
        const input = { runId: run.runId, nickname: 'Checkpoint QA', replay: codec.pack({ ...game.replay, endMs: 3600001 }) };
        let result = await saveResult(db, owner, input);
        assert.equal(result.pending, true);
        assert.equal((await readHistory(db, owner, 0)).results.length, 0);
        await assert.rejects(saveResult(db, owner, { ...input, nickname: 'Conflict QA' }), e => e.status === 409);
        await assert.rejects(saveResult(db, 'd'.repeat(32), { runId: run.runId, verificationId: result.verificationId }), e => e.status === 404);
        await assert.rejects(saveResult(db, owner, { runId: run.runId, verificationId: result.verificationId, checkpoint: {} }), e => e.status === 400);
        const token = result.verificationId;
        for (let i = 0; result.pending && i < 512; i++) result = await saveResult(db, owner, { runId: run.runId, verificationId: token });
        assert.deepEqual(result, { saved: true });
        assert.equal((await readHistory(db, owner, 0)).results[0].totalScore, game.summary.totalScore);
        assert.equal((await db.query('SELECT count(*) AS count FROM game_verifications')).rows[0].count, 0);
        assert.deepEqual(await saveResult(db, owner, { runId: run.runId, verificationId: token }), { saved: true });
        const expiring = await registerRun(db, owner, { clientRunId: 'expires', gameMode: 'endless' });
        await db.query('UPDATE game_runs SET seed=1,created_at=$1 WHERE id=$2', [new Date(Date.now() - 86400000), expiring.runId]);
        const expiringInput = { ...input, runId: expiring.runId };
        const pending = await saveResult(db, owner, expiringInput);
        const future = Date.now() + 2 * 86400000;
        await assert.rejects(saveResult(db, owner, { runId: expiring.runId, verificationId: pending.verificationId }, future), e => e.status === 404);
        assert.equal((await saveResult(db, owner, expiringInput, future)).pending, true);
        assert.equal(Number((await db.query('SELECT count(*) AS count FROM game_verifications WHERE expires_at<$1', [new Date(future).toISOString()])).rows[0].count), 0);
    } finally { await db.close(); }
});
