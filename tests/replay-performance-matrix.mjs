import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { writeFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import assert from 'node:assert/strict';
import { executeReplay, rulesVersion, mapDefinitions } from '../server/generated/game-runtime.mjs';
const { simulateBalance } = createRequire(import.meta.url)('./balance-simulation.cjs');
const before = await import(pathToFileURL(resolve(process.env.FARMWARS_BASELINE_RUNTIME || '.wrangler/optimization-baseline/game-runtime.mjs')));
const report = { rulesBefore: before.rulesVersion, rulesAfter: rulesVersion, rows: [], methodology: 'Same complete legal seed-1 replay per map/speed. Median of 3 native Node verifications per version, alternating execution order. No HTTP/DB. All summary fields except runId/finishedAt compared. No scene cheats.' };
function measure(fn, replay, mapId, speed) {
    const cpu = process.cpuUsage(), start = performance.now();
    const result = fn(1, speed, 'balance', replay, mapId);
    const wallMs = performance.now() - start, consumed = process.cpuUsage(cpu);
    assert.ok(result);
    return { wallMs, cpuMs: (consumed.user + consumed.system) / 1000, summary: JSON.parse(result) };
}
const median = values => values.sort((a, b) => a - b)[1];
for (const map of mapDefinitions) for (const speed of [0.75, 1, 1.25, 1.5, 1.75, 2, 2.25, 2.5, 2.75, 3]) {
    const game = simulateBalance(1, { mapId: map.id, gameSpeed: speed, captureReplay: true });
    assert.ok(['lost', 'won'].includes(game.status));
    const samples = { before: [], after: [] };
    for (let i = 0; i < 3; i++) for (const name of (i % 2 ? ['after', 'before'] : ['before', 'after'])) {
        samples[name].push(measure(name === 'before' ? before.executeReplay : executeReplay, game.replay, map.id, speed));
    }
    for (const result of [...samples.before, ...samples.after]) {
        const expected = { ...game.summary }, actual = { ...result.summary };
        delete expected.finishedAt; delete actual.finishedAt; delete actual.reachedLevel;
        assert.deepEqual(actual, expected);
    }
    const row = { mapId: map.id, speed, events: game.replay.events.length, status: game.status, totalScore: game.summary.totalScore,
        before: { wallMs: median(samples.before.map(s => s.wallMs)), cpuMs: median(samples.before.map(s => s.cpuMs)) },
        after: { wallMs: median(samples.after.map(s => s.wallMs)), cpuMs: median(samples.after.map(s => s.cpuMs)) } };
    report.rows.push(row);
    writeFileSync('reports/optimization/replays.json', JSON.stringify(report, null, 2) + '\n');
    console.log(`${map.id} ${speed}x ${row.status}: CPU ${row.before.cpuMs} -> ${row.after.cpuMs} ms`);
}
