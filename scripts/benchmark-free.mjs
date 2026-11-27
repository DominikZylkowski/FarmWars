// Pomiary CPU Node, NIE certyfikacja Cloudflare. Brak połączeń z produkcją.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { performance } from 'node:perf_hooks';
import { replayResult, rulesVersion, validateReplay } from '../server/engine.mjs';
import { lossReplay } from '../tests/replay-fixtures.mjs';

const require = createRequire(import.meta.url);
const { simulateBalance } = require('../tests/balance-simulation.cjs');
const source = ['config.js', 'runtime.js', 'score.js', 'game_model.js', 'war_logic.js']
    .map(file => readFileSync(new URL(`../js/${file}`, import.meta.url), 'utf8')).join('\n');
const directory = new URL('../server/generated/', import.meta.url);
mkdirSync(directory, { recursive: true });
// Ten moduł diagnostyczny nie jest importowany przez żaden handler produkcyjny.
writeFileSync(new URL('performance-runtime.mjs', directory), `
export function runtime() {
    const window = { localStorage: { getItem: () => null } };
    ${source}
    initializeGameModel(42, 0, { gameSpeed: 3 });
    gameState.gameStarted = true;
    startScore('benchmark');
    setSimulationPaused(false, 0);
    return {
        advance: advanceGameTo,
        snapshot: exportGameState,
        restore: snapshot => restoreGameState(snapshot, snapshot.score.activeTimeMs),
        size: () => ({ buildings: gameState.tiles.filter(tile => tile.object).length,
            enemies: gameState.activeEnemies.length, projectiles: gameState.activeProjectiles.length }),
        stress() {
            gameTimers.clear();
            gameState.level = 10;
            gameState.isInvasionActive = true;
            gameState.totalEnemiesInWave = 77;
            gameState.tiles.forEach(tile => {
                tile.object = createBoardObject('cannon', { hp: 1000000, level: 5, lastShot: -1000 });
            });
            for (let i = 0; i < 77; i++) {
                spawnEnemy(i % GAME_CONFIG.rows, i < 7 ? 'master' : 'boss');
                gameState.activeEnemies.at(-1).hp = 1000000;
            }
        },
        quiet() {
            // Syntetyczny test długiego zegara: bez końca partii po pierwszej fali.
            gameTimers.clear();
        },
        longHistory() {
            // 20 000 legalnych strukturalnie zmian prędkości, bez skracania historii.
            for (let i = 0; i < 20000; i++) changeGameSpeed(i % 2 ? 3 : 1, 0);
        }
    };
}
`);
const { runtime } = await import('../server/generated/performance-runtime.mjs');
const measurements = [];
function measure(name, work, samples = 5, batch = 1) {
    const values = [];
    let details;
    for (let index = 0; index < samples; index++) {
        const cpu = process.cpuUsage();
        const started = performance.now();
        for (let iteration = 0; iteration < batch; iteration++) details = work();
        const elapsed = process.cpuUsage(cpu);
        values.push({ cpuMs: (elapsed.user + elapsed.system) / 1000 / batch, wallMs: (performance.now() - started) / batch });
    }
    const sorted = values.map(value => value.cpuMs).sort((a, b) => a - b);
    const row = { name, samples, batch, cpuMedianMs: sorted[Math.floor(sorted.length / 2)],
        cpuMaxMs: sorted.at(-1), wallMaxMs: Math.max(...values.map(value => value.wallMs)), details };
    measurements.push(row);
    console.log(JSON.stringify(row));
    return row;
}

const run = { seed: 42, initial_speed: 3, client_run_id: 'benchmark', rules_version: rulesVersion,
    created_at: new Date(Date.now() - 86400000) };
const loss = lossReplay(42);
measure('legal-loss-replay', () => replayResult(run, loss.replay).totalScore);
const win = simulateBalance(1, { captureReplay: true });
if (win.status !== 'won') throw new Error('Benchmark fixture must win');
measure('legal-ten-wave-win-replay', () => replayResult({ ...run, seed: 1, initial_speed: 1 }, win.replay).totalScore);
const events = Array.from({ length: 20000 }, (_, index) => ({ type: 'speed', speed: index % 2 ? 3 : 1, at: 0 }));
measure('validate-20000-events', () => { validateReplay({ events, endMs: 0 }); return events.length; }, 5, 20);

const busy = runtime();
busy.stress();
busy.advance(500);
const busySnapshot = busy.snapshot();
measure('stress-50-buildings-77-enemies-one-tick', () => {
    const state = runtime();
    state.restore(busySnapshot);
    state.advance(busySnapshot.score.activeTimeMs + 10 / 3.3);
    return state.size();
}, 10, 100);
measure('stress-checkpoint-roundtrip-only', () => {
    const state = runtime();
    state.restore(JSON.parse(JSON.stringify(busySnapshot)));
    return Buffer.byteLength(JSON.stringify(state.snapshot()));
}, 10, 100);

const history = runtime();
history.longHistory();
const historySnapshot = history.snapshot();
measure('20000-speed-changes-checkpoint-roundtrip-only', () => {
    const state = runtime();
    state.restore(JSON.parse(JSON.stringify(historySnapshot)));
    return Buffer.byteLength(JSON.stringify(state.snapshot()));
});

for (const hours of [1, 24]) {
    measure(`synthetic-quiet-${hours}-hours-speed-3`, () => {
        const state = runtime();
        state.quiet();
        state.advance(hours * 3600000);
        return state.size();
    }, 1);
}
const report = { measuredAt: new Date().toISOString(), runtime: process.version, platform: process.platform,
    cpuBudgetMs: 10, rulesVersion, measurements,
    conclusion: 'Node CPU measurements exclude PostgreSQL, TLS and HTTP. They do not certify Workers Free.',
    methodology: 'process.cpuUsage includes process threads and GC; Windows CPU counters are quantized. For batch > 1, values are batch means, not worst-case single invocation. Local wall time is not Workers CPU time.' };
mkdirSync(new URL('../reports/', import.meta.url), { recursive: true });
writeFileSync(new URL('../reports/free-performance.json', import.meta.url), JSON.stringify(report, null, 2) + '\n');
