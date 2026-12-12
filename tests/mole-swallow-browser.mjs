import { chromium } from 'playwright-core';
import { createServer } from 'node:http';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { resolve, sep, extname } from 'node:path';
import assert from 'node:assert/strict';
const root = resolve('dist');
const server = createServer((request, response) => {
    const file = resolve(root, '.' + (new URL(request.url, 'http://localhost').pathname === '/' ? '/index.html' : new URL(request.url, 'http://localhost').pathname));
    if (!file.startsWith(root + sep)) return response.writeHead(404).end();
    try {
        let body = readFileSync(file);
        if (extname(file) === '.html') body = body.toString().replace('<head>', '<head><meta name="farmwars-visual-test" content="true">');
        response.setHeader('Content-Type', ({ '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.webp': 'image/webp' })[extname(file)] || 'application/octet-stream');
        response.end(body);
    } catch { response.writeHead(404).end(); }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
mkdirSync('reports/mole-swallow', { recursive: true });
const rows = [];
try {
    for (const width of [844, 1920]) for (const speed of [0.75, 3]) {
        const page = await browser.newPage({ viewport: { width, height: width === 844 ? 390 : 1080 } });
        const errors = [];
        page.on('pageerror', error => errors.push(error.message));
        await page.goto(`http://127.0.0.1:${server.address().port}/`);
        await page.evaluate(async speed => {
            await document.fonts.ready;
            document.getElementById('gameMenu').classList.add('is-hidden');
            gameState.gameStarted = true; gameState.gamePaused = false; gameState.gameSpeed = speed;
            gameState.level = 4; gameState.lawnmowerLevel = 1; gameState.isInvasionActive = true;
            gameState.totalEnemiesInWave = 100; gameState.tiles.forEach(tile => { tile.object = null; });
            gameTimers.clear(); gameResumedAt = null;
            fitBoardToViewport();
            spawnEnemy(2, 'normal'); gameState.activeEnemies[0].offsetX = 500;
            spawnEnemy(1, 'boss'); moleRandom = () => 0;
            renderGameState(); collectWithLawnmower(); renderGameState();
        }, speed);
        assert.equal(await page.locator('.mole-collection__prey').count(), 1);
        const duration = await page.evaluate(() => moleCollectionViews[0].duration);
        const effective = await page.evaluate(() => getEffectiveGameSpeed());
        assert.equal(duration / effective, 1500);
        let previous = '';
        for (const phase of [0.2, 0.5, 0.75]) {
            await page.evaluate(({ phase, duration }) => { gameElapsedMs = phase * duration; renderGameState(); }, { phase, duration });
            const transform = await page.locator('.mole-collection__resource').evaluate(element => element.style.transform);
            assert.notEqual(transform, previous);
            previous = transform;
            const mole = await page.locator('.mole-collection__mole').boundingBox();
            const tile = await page.locator('.game-tile').nth(24).boundingBox();
            assert.ok(mole.width < tile.width * 0.8, 'Kret jest większy niż pole');
            await page.screenshot({ path: `reports/mole-swallow/${width}-${speed}-${phase}.png` });
        }
        const before = await page.locator('.mole-collection__resource').getAttribute('style');
        await page.evaluate(() => { gameState.gamePaused = true; renderGameState(); });
        assert.equal(await page.locator('.mole-collection__resource').getAttribute('style'), before);
        await page.evaluate(duration => { gameState.gamePaused = false; gameElapsedMs = duration + 1; renderGameState(); }, duration);
        assert.equal(await page.locator('.mole-collection').count(), 0);
        assert.deepEqual(errors, []);
        rows.push({ width, speed, realDurationMs: duration / effective, clippedPrey: true, pause: 'passed', cleanup: 'passed', errors });
        await page.close();
    }
    writeFileSync('reports/mole-swallow/browser.json', JSON.stringify({ measuredAt: new Date().toISOString(), rows }, null, 2));
    console.log(JSON.stringify(rows));
} finally { await browser.close(); await new Promise(resolve => server.close(resolve)); }
