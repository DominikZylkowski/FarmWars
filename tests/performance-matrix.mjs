import { chromium } from 'playwright-core';
import { createServer } from 'node:http';
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { resolve, sep, extname } from 'node:path';
import { execFileSync } from 'node:child_process';
import { performance } from 'node:perf_hooks';
import { createEngine, replayResult, rulesVersion } from '../netlify/server/engine.mjs';
import { mapDefinitions } from '../server/generated/game-runtime.mjs';

const label = process.argv[2] || 'after';
const root = resolve('dist');
const server = createServer((request, response) => {
    const target = resolve(root, '.' + decodeURIComponent(new URL(request.url, 'http://localhost').pathname.replace(/^\/$/, '/index.html')));
    if (!target.startsWith(root + sep)) { response.writeHead(404).end(); return; }
    try {
        response.setHeader('Content-Type', ({ '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.webp': 'image/webp', '.svg': 'image/svg+xml' })[extname(target)] || 'application/octet-stream');
        const data=readFileSync(target);
        response.end(extname(target)==='.html'?data.toString().replace('<head>','<head><meta name="farmwars-visual-test" content="true">'):data);
    } catch { response.writeHead(404).end(); }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const executablePath = process.env.FARMWARS_BROWSER_PATH || ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(existsSync);
let browser;
const report = { label, scene:process.env.FARMWARS_PERF_SCENE||'stress',balanceVersion:Number(process.env.FARMWARS_PERF_BALANCE||3), measuredAt: new Date().toISOString(), rulesVersion, rows: [], errors: [],
    methodology: 'Headless Chrome 1920x1080; synthetic browser scene independent of RNG after replacing the board and clearing timers; server probe seed 42. All fields level-5 cannons, wave-10 maximum enemies, HP/maxHP 1000000; 2s warm-up, 5s RAF sample. 1% low = 1000 / mean slowest ceil(1% N) frame intervals. CPU sums Chrome processes; RAM is total working set, heap separate. No forced GC or FPS cap. Simulation fixed 10ms. Render/simulation instrumented separately. Node replay CPU excludes HTTP/DB.' };
mkdirSync('reports/optimization', { recursive: true });
try {
    browser = await chromium.launch({ executablePath, headless: true, args: ['--enable-precise-memory-info'] });
    report.browser = browser.version();
    const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
    page.on('pageerror', error => report.errors.push(String(error)));
    await page.addInitScript(() => localStorage.clear());
    const cdp = await page.context().newCDPSession(page);
    const system = await browser.newBrowserCDPSession();
    await cdp.send('Performance.enable');
    for (const map of mapDefinitions.filter(map => !process.env.FARMWARS_PERF_MAPS || process.env.FARMWARS_PERF_MAPS.split(',').includes(map.id))) for (const speed of (process.env.FARMWARS_PERF_SPEEDS || '0.75,1,1.25,1.5,1.75,2,2.25,2.5,2.75,3').split(',').map(Number)) {
        await page.goto(`http://127.0.0.1:${server.address().port}/?mode=local`);
        await page.evaluate(({ mapId, speed, balanceVersion, scene }) => {
            selectMapSize(mapId); handleStartButton(); finishTutorial(); setGamePaused(true); gameTimers.clear();
            gameState.balanceVersion=balanceVersion;
            gameState.level = 10; gameState.isInvasionActive = true;
            gameState.tiles.forEach(tile => { tile.object = scene==='gameplay' && (tile.column<2||tile.column>5) ? null : createBoardObject('cannon', { level: 5, hp: 1000000, lastShot: -1000 }); });
            const m = scene==='gameplay'?getWaveEnemyMultiplier():getMapDefinition().enemyMultiplier;
            const definition=scene==='gameplay'?getWaveDefinition():{normal:50,boss:20,master:7};
            const count = Math.round(definition.normal * m) + Math.round(definition.boss * m) + Math.round((definition.master??7) * m);
            gameState.totalEnemiesInWave = count; gameState.gamePaused = false;
            for (let i = 0; i < count; i++) {
                spawnEnemy(i % GAME_CONFIG.rows, i < Math.round((definition.master??7) * m) ? 'master'
                    : scene!=='gameplay'||i<Math.round(((definition.master??7)+definition.boss)*m)?'boss':'normal');
                gameState.activeEnemies.at(-1).hp = gameState.activeEnemies.at(-1).maxHp = 1000000;
            }
            gameState.gamePaused = true; setGameSpeed(speed); renderGameState();
            window.perfSamples = { render: [], simulation: [] };
            const render = renderGameState, advance = advanceGameTo;
            renderGameState = function (...args) { const start = performance.now(); const result = render(...args); window.perfSamples.render.push(performance.now() - start); return result; };
            advanceGameTo = function (...args) { const start = performance.now(); const result = advance(...args); window.perfSamples.simulation.push(performance.now() - start); return result; };
            setGamePaused(false);
        }, { mapId: map.id, speed, scene:process.env.FARMWARS_PERF_SCENE||'stress',balanceVersion:Number(process.env.FARMWARS_PERF_BALANCE||3) });
        if (process.env.FARMWARS_PERF_PROMOTE === '1') await page.addStyleTag({ content: '.cannonball, .enemy-worm { will-change: transform; }' });
        if (process.env.FARMWARS_PERF_CONTAIN === '1') await page.addStyleTag({ content: '.game-tile, .enemy-worm { contain: layout style; }' });
        if (process.env.FARMWARS_PERF_CANNON_LAYERS === '1') await page.addStyleTag({ content: '.game-tile__item--cannon { will-change: transform; }' });
        await page.waitForTimeout(2000);
        const traceEvents = [];
        const traceListener = event => traceEvents.push(...event.value);
        if (process.env.FARMWARS_PERF_TRACE === '1') {
            cdp.on('Tracing.dataCollected', traceListener);
            await cdp.send('Tracing.start', { categories: 'devtools.timeline,v8,disabled-by-default-v8.gc', transferMode: 'ReportEvents' });
        }
        const before = (await system.send('SystemInfo.getProcessInfo')).processInfo;
        const sample = await page.evaluate(() => new Promise(resolve => {
            window.perfSamples.render.length = window.perfSamples.simulation.length = 0;
            let previous = performance.now(), start = previous, heapPeak = 0, projectilesPeak = 0;
            const intervals = [];
            function frame(now) {
                intervals.push(now - previous); previous = now;
                heapPeak = Math.max(heapPeak, performance.memory?.usedJSHeapSize || 0);
                projectilesPeak = Math.max(projectilesPeak, gameState.activeProjectiles.length);
                if (now - start < 5000) requestAnimationFrame(frame);
                else {
                    setGamePaused(true);
                    const sorted = intervals.slice().sort((a, b) => b - a), slow = sorted.slice(0, Math.ceil(sorted.length / 100));
                    const times = values => ({ mean: values.reduce((a, b) => a + b, 0) / values.length, p99: values.slice().sort((a, b) => a - b)[Math.min(values.length - 1, Math.floor(values.length * 0.99))] });
                    resolve({ fps: intervals.length * 1000 / (now - start), low1: 1000 / (slow.reduce((a, b) => a + b, 0) / slow.length),
                        frameMs: times(intervals), maxFrameMs: sorted[0], renderMs: times(window.perfSamples.render), simulationMs: times(window.perfSamples.simulation),
                        heapPeak, projectilesPeak, enemies: gameState.activeEnemies.length, buildings: gameState.tiles.filter(t => t.object).length });
                }
            }
            requestAnimationFrame(frame);
        }));
        const after = (await system.send('SystemInfo.getProcessInfo')).processInfo;
        let trace;
        if (process.env.FARMWARS_PERF_TRACE === '1') {
            const finished = new Promise(resolve => cdp.once('Tracing.tracingComplete', resolve));
            await cdp.send('Tracing.end'); await finished;
            cdp.off('Tracing.dataCollected', traceListener);
            const totals = new Map();
            for (const event of traceEvents) if (event.ph === 'X' && event.dur) {
                const value = totals.get(event.name) || { name: event.name, count: 0, totalMs: 0, maxMs: 0 };
                value.count++; value.totalMs += event.dur / 1000; value.maxMs = Math.max(value.maxMs, event.dur / 1000);
                totals.set(event.name, value);
            }
            trace = [...totals.values()].sort((a, b) => b.totalMs - a.totalMs);
        }
        const browserCpuMs = (after.reduce((s, p) => s + p.cpuTime, 0) - before.reduce((s, p) => s + p.cpuTime, 0)) * 1000;
        const workingSetBytes = process.platform === 'win32' ? Number(execFileSync('powershell.exe', ['-NoProfile', '-Command', `(Get-Process -Id ${after.map(p => p.id).join(',')} -ErrorAction SilentlyContinue | Measure-Object -Property WorkingSet64 -Sum).Sum`], { encoding: 'utf8', windowsHide: true }).trim()) : null;
        const engine = createEngine(42, speed, 'perf', map.id);
        const summary = JSON.parse(engine.run('advanceGameTo(600000);JSON.stringify(getScoreSummary())'));
        const cpu = process.cpuUsage(), started = performance.now();
        replayResult({ seed: 42, initial_speed: speed, client_run_id: 'perf', map_id: map.id, rules_version: rulesVersion, created_at: new Date(Date.now() - 86400000) }, { events: [], endMs: summary.activeTimeSeconds * 1000 });
        const consumed = process.cpuUsage(cpu);
        const row = { mapId: map.id, speed, ...sample, browserCpuMs, workingSetBytes, replayWallMs: performance.now() - started, replayCpuMs: (consumed.user + consumed.system) / 1000, trace };
        report.rows.push(row);
        writeFileSync(`reports/optimization/${label}.json`, JSON.stringify(report, null, 2) + '\n');
        console.log(`${map.id} ${speed}x: ${sample.fps.toFixed(1)} FPS / ${sample.low1.toFixed(1)} low`);
    }
} finally { if (browser) await browser.close(); await new Promise(resolve => server.close(resolve)); }
