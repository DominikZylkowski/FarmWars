import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { PGlite } from '@electric-sql/pglite';
import { createEngine } from '../netlify/server/engine.mjs';
import { registerRun, saveResult, readHistory } from '../server/results.mjs';
import { endlessRulesVersion, rulesVersion, mapDefinitions } from '../server/generated/game-runtime.mjs';
const { simulateBalance } = createRequire(import.meta.url)('./balance-simulation.cjs');
const { createGame } = createRequire(import.meta.url)('./game-harness.cjs');

test('bez końca: wszystkie mapy, fale 10/11/20/100, coraz więcej HP i przeciwników oraz wznowienie', () => {
    for (const map of mapDefinitions) {
        const engine = createEngine(42, 3, 'endless', map.id, 'endless');
        for (const level of [10, 11, 20, 100]) {
            const wave = JSON.parse(engine.run(`gameTimers.clear();gameState.activeEnemies=[];
                gameState.level=${level};gameState.isInvasionActive=false;handleInvasionStart();
                var task=[...gameTimers.values()].find(t=>t.type==='wave');
                spawnEnemy(0,'normal');spawnEnemy(1,'master');
                JSON.stringify({count:task.data.queue.length,hp:gameState.activeEnemies.map(e=>e.hp)});`));
            const scale = engine.run('getWaveEnemyMultiplier()');
            const definition = JSON.parse(engine.run('JSON.stringify(getWaveDefinition())'));
            assert.equal(wave.count, Math.round(definition.normal*scale)+Math.round(definition.boss*scale)+Math.round(definition.master*scale));
            assert.ok(Math.abs(wave.hp[0] - 10 * (1 + Math.max(0,level - 10) * 0.025)) < 1e-10);
            assert.ok(Math.abs(wave.hp[1] - 60 * (1 + Math.max(0,level - 10) * 0.025)) < 1e-10);
            engine.run('restoreGameState(exportGameState(),0);handleLevelComplete();');
            assert.equal(engine.run('gameState.level'), level + 1);
            assert.equal(engine.run('gameState.gameEnded'), false);
            assert.equal(engine.run('gameState.prepTime'), engine.run('getPreparationSeconds()'));
        }
    }
});

test('początkowy wybór zachowuje tryb przy zmianie mapy i blokuje go po starcie; telefon pozostaje 5×10', () => {
    for (const browser of [{}, { userAgent: 'Android Mobile' }]) {
        const game = createGame({}, browser);
        game.run("document.getElementById('gameModeChoice').value='endless';document.getElementById('gameModeChoice').onchange();");
        assert.equal(game.run('gameState.gameMode'), 'endless');
        game.run("selectMapSize('gigantic')");
        assert.equal(game.run('activeMapId'), browser.userAgent ? 'normal' : 'gigantic');
        assert.equal(game.run('gameState.gameMode'), 'endless');
        game.start();
        game.run("document.getElementById('gameModeChoice').value='standard';document.getElementById('gameModeChoice').onchange();");
        assert.equal(game.run('gameState.gameMode'), 'endless');
        assert.equal(game.run("document.getElementById('gameModeChoice').disabled"), true);
    }
});

test('PostgreSQL i wspólny backend: tryb przypięty do startu, idempotencja i legalny replay do fali 17', async () => {
    const db = new PGlite();
    try {
        await db.exec(readFileSync('netlify/database/migrations/0001_initial.sql', 'utf8'));
        await db.exec(readFileSync('netlify/database/migrations/0002_map_sizes.sql', 'utf8'));
        const owner = 'a'.repeat(32);
        await db.query('INSERT INTO game_sessions(id,token_hash,csrf,created_at,expires_at) VALUES($1,$2,$3,$4,$5)',
            [owner, 'b'.repeat(64), 'c'.repeat(64), '2026-01-01', '2030-01-01']);
        for (const map of mapDefinitions) {
            const input = { clientRunId: map.id, gameMode: 'endless', mapId: map.id };
            const run = await registerRun(db, owner, input);
            assert.equal(run.gameMode, 'endless');
            assert.equal(run.rulesVersion, endlessRulesVersion);
            assert.equal((await registerRun(db, owner, input)).runId, run.runId);
            await assert.rejects(registerRun(db, owner, { ...input, gameMode: 'standard' }), e => e.status === 409);
        }
        await assert.rejects(registerRun(db, owner, { clientRunId: 'bad', gameMode: 'cheat' }), e => e.status === 400);
        assert.equal((await registerRun(db, owner, { clientRunId: 'classic' })).rulesVersion, rulesVersion);
        const run = await registerRun(db, owner, { clientRunId: 'normal', gameMode: 'endless' });
        const full = simulateBalance(1, { strategy:'swarm',cannonColumns:4, playUntilMs:1200000, gameMode: 'endless', captureReplay: true });
        assert.equal(full.status, 'lost');
        assert.ok(full.end.wave > 10);
        await db.query('UPDATE game_runs SET seed=1,created_at=$1 WHERE id=$2', [new Date(Date.now() - 86400000), run.runId]);
        const input = { runId: run.runId, nickname: 'Endless QA', gameMode: 'standard', replay: full.replay };
        await saveResult(db, owner, input);
        await saveResult(db, owner, input);
        const history = await readHistory(db, owner, 0);
        assert.equal(history.results.length, 1);
        assert.equal(history.results[0].gameMode, 'endless');
        assert.equal(history.results[0].reachedLevel, full.end.wave);
        assert.equal(history.results[0].totalScore, full.summary.totalScore);
        await assert.rejects(saveResult(db, owner, { ...input, nickname: 'Conflict' }), e => e.status === 409);
    } finally { await db.close(); }
});
