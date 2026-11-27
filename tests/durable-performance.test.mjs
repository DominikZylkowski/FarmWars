import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { performance } from 'node:perf_hooks';
import { build } from 'esbuild';
import { Miniflare, Log, LogLevel, convertV4MiniflareOptions } from 'miniflare';
import { rulesVersion } from '../server/engine.mjs';

const require = createRequire(import.meta.url);
const { simulateBalance } = require('./balance-simulation.cjs');

test('lokalny DO: pełna wygrana, 50 budynków/77 przeciwników, checkpointy i 24 h symulacji', { timeout: 180000 }, async () => {
    const bundle = await build({ entryPoints: ['tests/durable-benchmark-worker.mjs'], bundle: true,
        format: 'esm', platform: 'node', target: 'es2022', external: ['cloudflare:workers', 'node:*'], write: false });
    const mf = new Miniflare(convertV4MiniflareOptions({ modules: true, script: bundle.outputFiles[0].text,
        compatibilityDate: '2026-11-27', compatibilityFlags: ['nodejs_compat'],
        durableObjects: { PROBE: { className: 'EngineProbe', useSQLite: true } }, log: new Log(LogLevel.ERROR) }));
    const results = [];
    try {
        await mf.ready;
        async function scenario(name, body) {
            const started = performance.now();
            const response = await mf.dispatchFetch(`https://local.test/?case=${name}`, {
                method: body ? 'POST' : 'GET', body: body ? JSON.stringify(body) : undefined,
                headers: { 'Content-Type': 'application/json' }
            });
            assert.equal(response.status, 200, await response.clone().text());
            const result = await response.json();
            assert.equal(result.sqlite, 1);
            const row = { scenario: name, roundtripWallMs: performance.now() - started, result };
            results.push(row);
            console.log(JSON.stringify(row));
            return result;
        }
        const win = simulateBalance(1, { captureReplay: true });
        const run = { seed: 1, initial_speed: 1, client_run_id: 'DO-benchmark', rules_version: rulesVersion,
            created_at: new Date(Date.now() - 86400000).toISOString() };
        const replay = await scenario('replay', { run, replay: win.replay });
        assert.equal(replay.summary.totalScore, win.summary.totalScore);
        assert.equal(replay.summary.status, 'won');
        const busy = await scenario('stress');
        assert.equal(busy.buildings, 50);
        assert.equal(busy.enemies, 77);
        assert.ok(busy.projectiles > 0);
        assert.equal(busy.equal, true, 'Checkpoint preserves authoritative state');
        const history = await scenario('history');
        assert.ok(history.entries >= 20000);
        for (const hours of [1, 24]) {
            const quiet = await scenario(`quiet-${hours}h`);
            assert.ok(Math.abs(quiet.activeTimeMs - hours * 3600000) < 0.001);
        }
        mkdirSync('reports', { recursive: true });
        writeFileSync('reports/durable-local-performance.json', JSON.stringify({ measuredAt: new Date().toISOString(),
            engineRulesVersion: rulesVersion, results,
            limitations: 'Local workerd roundtrip wall time, NOT production Cloudflare CPU. Quiet/stress are synthetic. Test entrypoint is never deployed.' }, null, 2) + '\n');
    } finally { await mf.dispose(); }
});
