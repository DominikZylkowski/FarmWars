import { chromium } from 'playwright-core';
import { createServer } from 'node:http';
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { resolve, sep, extname } from 'node:path';
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { createEngine, replayResult, rulesVersion } from '../netlify/server/engine.mjs';
import { mapDefinitions } from '../server/generated/game-runtime.mjs';

const root = resolve('dist');
const server = createServer((request, response) => {
    const pathname = new URL(request.url, 'http://localhost').pathname;
    const target = resolve(root, '.' + decodeURIComponent(pathname === '/' ? '/index.html' : pathname));
    if (!target.startsWith(root + sep)) { response.writeHead(404).end(); return; }
    try {
        response.setHeader('Content-Type', ({'.html':'text/html', '.js':'text/javascript', '.css':'text/css', '.png':'image/png','.webp':'image/webp', '.svg':'image/svg+xml', '.ico':'image/x-icon'})[extname(target)] || 'application/octet-stream');
        response.end(readFileSync(target));
    } catch { response.writeHead(404).end(); }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const url = `http://127.0.0.1:${server.address().port}/?mode=local`;
const executablePath = process.env.FARMWARS_BROWSER_PATH ||
    ['C:/Program Files/Google/Chrome/Application/chrome.exe','C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(existsSync);
if (!executablePath) { server.close(); throw new Error('Ustaw FARMWARS_BROWSER_PATH do lokalnego Chromium/Chrome/Edge.'); }
let browser;
const report = { measuredAt: new Date().toISOString(), rulesVersion, browser: '', layouts: [], mobile: [], maps: [],
    methodology: 'Headless Chromium, synthetic maximum scene. FPS is local RAF cadence, not a physical-device guarantee. CPU is browser process CPU delta; RAM is Windows process working sets. JS heap excludes native/GPU memory. Server CPU uses local Node process.cpuUsage.' };
mkdirSync('reports/maps', { recursive: true });
try {
    browser = await chromium.launch({ executablePath, headless: true, args: ['--enable-precise-memory-info'] });
    report.browser = browser.version();
    const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
    await page.addInitScript(() => localStorage.clear());
    const errors = [];
    page.on('pageerror', error => errors.push(String(error)));
    const cdp = await page.context().newCDPSession(page);
    const system = await browser.newBrowserCDPSession();
    await cdp.send('Performance.enable');
    const metrics = async () => Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map(row => [row.name, row.value]));
    const processes = async () => (await system.send('SystemInfo.getProcessInfo')).processInfo;
    for (const [width,height] of [[1920,1080],[2520,1080],[3840,1080]]) {
        await page.setViewportSize({ width,height });
        for (const map of mapDefinitions) {
            await page.goto(url);
            await page.locator(`[data-map-id="${map.id}"]`).click();
            if (width === 1920 && map.id === 'gigantic') await page.screenshot({ path: 'reports/maps/menu.png' });
            await page.evaluate(() => { handleStartButton(); finishTutorial(); });
            const layout = await page.evaluate(() => {
                const grid = document.getElementById('gameGrid').getBoundingClientRect();
                const tile = document.querySelector('.game-tile').getBoundingClientRect();
                return { count: document.querySelectorAll('.game-tile').length, mapId: activeMapId,
                    squareError: Math.abs(tile.width-tile.height), left: grid.left, right: grid.right, top: grid.top, bottom: grid.bottom };
            });
            assert.equal(layout.count, map.rows * map.columns);
            assert.equal(layout.mapId, map.id);
            assert.ok(layout.squareError < 1);
            assert.ok(layout.left >= -1 && layout.right <= width + 1 && layout.top >= -1 && layout.bottom <= height + 1, JSON.stringify(layout));
            report.layouts.push({ width,height,...layout });
            if (width === 1920 && map.id === 'normal') await page.screenshot({ path: 'reports/maps/normal.png' });
            if (width === 3840 && map.id === 'gigantic') await page.screenshot({ path: 'reports/maps/gigantic-32x9.png' });
        }
    }
    await page.setViewportSize({ width:1920,height:1080 });
    for (const map of mapDefinitions) {
        await page.goto(url);
        await page.evaluate(mapId => {
            selectMapSize(mapId); handleStartButton(); finishTutorial();
            setGamePaused(true);
            gameTimers.clear();
            gameState.level=10; gameState.isInvasionActive=true;
            gameState.tiles.forEach(tile => { tile.object=createBoardObject('cannon',{level:5,hp:1000000,lastShot:-1000}); });
            const multiplier=getMapDefinition().enemyMultiplier;
            const count=Math.round(50*multiplier)+Math.round(20*multiplier)+Math.round(7*multiplier);
            gameState.totalEnemiesInWave=count;
            gameState.gamePaused=false;
            for(let i=0;i<count;i++){spawnEnemy(i%GAME_CONFIG.rows,i<Math.round(7*multiplier)?'master':'boss');gameState.activeEnemies.at(-1).hp=1000000;gameState.activeEnemies.at(-1).maxHp=1000000;}
            gameState.gamePaused=true;
            setGameSpeed(3);
            renderGameState();
            setGamePaused(false);
        }, map.id);
        const before=await metrics();
        const beforeProcess=await processes();
        const frames=await page.evaluate(() => new Promise(resolve => {
            const start=performance.now(); let count=0, heapPeak=0, projectilesPeak=0;
            function sample(now) {
                count++; heapPeak=Math.max(heapPeak,performance.memory?.usedJSHeapSize||0);
                projectilesPeak=Math.max(projectilesPeak,gameState.activeProjectiles.length);
                if(now-start<2500) requestAnimationFrame(sample);
                else resolve({fps:count*1000/(now-start),frames:count,elapsedMs:now-start,heapPeak,projectilesPeak,
                    enemies:gameState.activeEnemies.length,buildings:gameState.tiles.filter(t=>t.object).length});
            }
            requestAnimationFrame(sample);
        }));
        const after=await metrics();
        const afterProcess=await processes();
        const cpuSeconds=afterProcess.reduce((sum,p)=>sum+p.cpuTime,0)-beforeProcess.reduce((sum,p)=>sum+p.cpuTime,0);
        let workingSetBytes=null;
        if(process.platform==='win32') {
            const ids=afterProcess.map(p=>p.id).filter(Number.isSafeInteger);
            workingSetBytes=Number(execFileSync('powershell.exe',['-NoProfile','-Command',`(Get-Process -Id ${ids.join(',')} -ErrorAction SilentlyContinue | Measure-Object -Property WorkingSet64 -Sum).Sum`],{encoding:'utf8',windowsHide:true}).trim());
        }
        const engine=createEngine(42,3,'perf',map.id);
        const summary=JSON.parse(engine.run('advanceGameTo(600000);JSON.stringify(getScoreSummary())'));
        const cpu=process.cpuUsage(); const started=performance.now();
        replayResult({seed:42,initial_speed:3,client_run_id:'perf',map_id:map.id,rules_version:rulesVersion,created_at:new Date(Date.now()-86400000)},
            {events:[],endMs:summary.activeTimeSeconds*1000});
        const serverCpu=process.cpuUsage(cpu);
        const replayWallMs=performance.now()-started;
        const stress=createEngine(42,3,'stress',map.id);
        stress.run(`gameTimers.clear();gameState.level=10;gameState.isInvasionActive=true;
            gameState.tiles.forEach(t=>t.object=createBoardObject('cannon',{level:5,hp:1000000,lastShot:-1000}));
            const count=Math.round(50*getMapDefinition().enemyMultiplier)+Math.round(20*getMapDefinition().enemyMultiplier)+Math.round(7*getMapDefinition().enemyMultiplier);
            gameState.totalEnemiesInWave=count;
            for(let i=0;i<count;i++){spawnEnemy(i%GAME_CONFIG.rows,'boss');gameState.activeEnemies.at(-1).hp=1000000;gameState.activeEnemies.at(-1).maxHp=1000000;}`);
        const stressStart=performance.now(); const stressCpuStart=process.cpuUsage();
        stress.run('advanceGameTo(1000)');
        const stressCpu=process.cpuUsage(stressCpuStart);
        const row={mapId:map.id,...frames,mainThreadTaskMs:(after.TaskDuration-before.TaskDuration)*1000,
            browserCpuMs:cpuSeconds*1000,workingSetBytes,jsHeapBytes:after.JSHeapUsedSize,
            replayCpuMs:(serverCpu.user+serverCpu.system)/1000,replayWallMs,
            syntheticEngineCpuMs:(stressCpu.user+stressCpu.system)/1000,syntheticEngineWallMs:performance.now()-stressStart};
        assert.equal(frames.buildings,map.rows*map.columns);
        report.maps.push(row); console.log(JSON.stringify(row));
    }
    await page.evaluate(async()=>{
        setGamePaused(true);
        rankingRepository.getHistory=async()=>[
            {playerId:'qa',nickname:'QA Normalna',totalScore:10,status:'lost',finishedAt:'2026-11-27T00:00:00.000Z'},
            {playerId:'qa',nickname:'QA Duża',mapId:'large',totalScore:500,status:'won',finishedAt:'2026-11-27T00:00:00.000Z'}
        ];
        await showRanking();
    });
    await page.locator('#rankingMapFilter').selectOption('normal');
    await page.waitForFunction(()=>document.querySelector('.ranking tbody')?.textContent.includes('QA Normalna'));
    assert.equal(await page.locator('.ranking tbody tr').count(),1);
    await page.locator('#rankingMapFilter').selectOption('large');
    await page.waitForFunction(()=>document.querySelector('.ranking tbody')?.textContent.includes('QA Duża'));
    assert.equal(await page.locator('.ranking tbody tr').count(),1);
    await page.screenshot({path:'reports/maps/ranking.png'});
    report.rankingFilter=true;
    for(const [device,userAgent] of [['phone','Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)'],['tablet','Mozilla/5.0 (Macintosh; Intel Mac OS X)']]) {
        const context=await browser.newContext({userAgent,hasTouch:true,isMobile:true,viewport:{width:390,height:844}});
        await context.addInitScript(() => { localStorage.setItem('farmwarsMapId','gigantic'); Object.defineProperty(navigator,'maxTouchPoints',{value:5}); });
        const mobile=await context.newPage();
        for(const [width,height] of (device==='phone'?[[390,844],[844,390]]:[[768,1024],[1024,768]])) {
            await mobile.setViewportSize({width,height}); await mobile.goto(url);
            assert.equal(await mobile.evaluate(()=>activeMapId),'normal');
            assert.equal(await mobile.locator('[data-map-id="large"]').isEnabled(),false);
            assert.equal(await mobile.locator('#mapMobileNotice').evaluate(element => !element.hidden),true);
            report.mobile.push({device,width,height,mapId:'normal',largerMapsBlocked:true});
        }
        await mobile.screenshot({path:`reports/maps/${device}.png`});
        await context.close();
    }
    assert.deepEqual(errors,[]);
    report.errors=errors;
    writeFileSync('reports/maps-performance.json',JSON.stringify(report,null,2)+'\n');
} finally { if(browser) await browser.close(); await new Promise(resolve=>server.close(resolve)); }
