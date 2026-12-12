import { chromium } from 'playwright-core';
import { createServer } from 'node:http';
import { readFileSync, existsSync, mkdirSync } from 'node:fs';
import { resolve, sep, extname } from 'node:path';
import assert from 'node:assert/strict';

const root = resolve('.');
const output = resolve('reports/mole-animation');
mkdirSync(output, { recursive: true });
const server = createServer((request, response) => {
    const target = resolve(root, '.' + (request.url === '/' ? '/index.html' : request.url));
    if (!target.startsWith(root + sep)) return response.writeHead(404).end();
    try {
        let data = readFileSync(target);
        if (extname(target) === '.html') data = data.toString().replace('<head>', '<head><meta name="farmwars-visual-test" content="true">');
        response.setHeader('Content-Type', { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.png': 'image/png', '.webp': 'image/webp' }[extname(target)] || 'application/octet-stream');
        response.end(data);
    } catch { response.writeHead(404).end(); }
});
await new Promise(done => server.listen(0, '127.0.0.1', done));
const executablePath = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(existsSync);
const browser = await chromium.launch({ executablePath, headless: true });
try {
    const page = await browser.newPage({ viewport: { width: 960, height: 600 } });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(`http://127.0.0.1:${server.address().port}/`);
    await page.evaluate(() => document.fonts.ready);
    await page.evaluate(() => {
        document.getElementById('gameMenu').classList.add('is-hidden');
        gameState.gameStarted = true;
        gameState.gamePaused = false;
        gameState.level = 4;
        gameState.lawnmowerLevel = 1;
        gameState.tiles.forEach(tile => { tile.object = null; });
        gameTimers.clear();
        gameResumedAt = null;
        renderGameState();
    });
    const tile = await page.locator('.game-tile').nth(24).boundingBox();
    const clip = { x: Math.round(tile.x + tile.width / 2 - 240), y: Math.round(tile.y + tile.height / 2 - 170), width: 480, height: 340 };
    let frame = 0;
    for (const type of ['stone', 'grass']) {
        await page.evaluate(type => {
            clearMoleCollections();
            gameElapsedMs = 0;
            gameState.tiles[24].object = createBoardObject(type, { hp: 1, size: 3 });
            renderGameState();
        }, type);
        await page.screenshot({ path: `${output}/frame-${String(frame++).padStart(3, '0')}.png`, clip });
        await page.evaluate(() => { collectWithLawnmower(); renderGameState(); });
        assert.equal(await page.locator('.mole-collection').count(), 1);
        for (let time = 0; time <= 1200; time += 40) {
            await page.evaluate(time => { gameElapsedMs = time; renderGameState(); }, time);
            await page.screenshot({ path: `${output}/frame-${String(frame++).padStart(3, '0')}.png`, clip });
            if (time === 480) {
                const before = await page.locator('.mole-collection__mole').getAttribute('style');
                await page.evaluate(() => { gameState.gamePaused = true; renderGameState(); });
                assert.equal(await page.locator('.mole-collection__mole').getAttribute('style'), before);
                await page.evaluate(() => { gameState.gamePaused = false; });
            }
        }
        assert.equal(await page.locator('.mole-collection').count(), 0);
    }
    await page.evaluate(() => {
        gameState.tiles[24].object = createBoardObject('grass', { hp: 1, size: 1 });
        collectWithLawnmower();
        renderGameState();
        gameState.gameEnded = true;
        renderMoleCollections();
    });
    assert.equal(await page.locator('.mole-collection').count(), 0);
    assert.deepEqual(errors, []);
    console.log(`OK: ${frame} klatki, kamień i trawa, pauza, sprzątanie, brak błędów konsoli`);
} finally {
    await browser.close();
    await new Promise(done => server.close(done));
}
