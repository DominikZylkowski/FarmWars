import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createEngine, replayResult } from '../netlify/server/engine.mjs';
const { createGame } = createRequire(import.meta.url)('./game-harness.cjs');
const { simulateBalance } = createRequire(import.meta.url)('./balance-simulation.cjs');

test('każda mapa i typ: rundy 1–5 bez zmian, potem +5% bazowej prędkości na rundę', () => {
    for (const map of ['normal', 'large', 'veryLarge', 'huge', 'gigantic']) {
        const engine = createEngine(42, 1, 'speed', map);
        for (let level = 1; level <= 10; level++) {
            const offsets = JSON.parse(engine.run(`gameTimers.clear();gameState.tiles.forEach(t=>t.object=null);
                gameState.activeEnemies=[];gameState.isInvasionActive=true;gameState.level=${level};
                spawnEnemy(0,'normal');spawnEnemy(1,'boss');spawnEnemy(2,'master');updateGameLoop(0.01,0);
                JSON.stringify(gameState.activeEnemies.map(e=>e.offsetX));`));
            const factor = (1 + Math.max(0, level - 5) * 0.05) * engine.run('getMapDefinition().combatSpeedMultiplier');
            for (let i = 0; i < 3; i++) assert.ok(Math.abs(offsets[i] - [0.6875, 0.5625, 0.5625][i] * factor * 0.01 * 60) < 1e-12);
        }
    }
});

test('przyspieszenie nie zależy od FPS; nowy zapis zachowuje regułę, stary zachowuje stare tempo', () => {
    const positions = [];
    for (const fps of [30, 60, 144]) {
        const game = createGame(); game.start();
        game.run(`gameTimers.clear();gameState.tiles.forEach(t=>t.object=null);gameState.level=6;
            gameState.isInvasionActive=true;spawnEnemy(0,'normal');`);
        game.advance(1000, fps);
        positions.push(game.run('gameState.activeEnemies[0].offsetX'));
        game.run('const saved=exportGameState();restoreGameState(saved,currentRealTime);');
        assert.equal(game.run('gameState.enemySpeedIncreasePerRound'), 0.05);
        game.run('delete saved.state.enemySpeedIncreasePerRound;restoreGameState(saved,currentRealTime);');
        assert.equal(game.run('gameState.enemySpeedIncreasePerRound'), 0);
    }
    assert.ok(Math.max(...positions) - Math.min(...positions) < 1e-10);
});

test('rozpoczęta wcześniej partia zachowuje zgodny replay po zmianie ruchu', () => {
    const win = simulateBalance(1, { legacy: true, captureReplay: true, enemySpeedIncreasePerRound: 0, resourceBonusEnabled: false });
    const result = replayResult({ seed: 1, initial_speed: 1, client_run_id: 'old-speed', map_id: 'normal',
        rules_version: '0fd129190d91557c66e363cef6efce6c262ee34568ba8d426e2a0d0efe046be8',
        created_at: new Date(Date.now() - 86400000) }, win.replay);
    assert.equal(result.totalScore, win.summary.totalScore);
    assert.deepEqual(result.points, win.summary.points);
    assert.equal(result.status, 'won');
});
