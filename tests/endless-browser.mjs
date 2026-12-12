import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFileSync, existsSync } from 'node:fs';
import { resolve, sep, extname } from 'node:path';
import { chromium } from 'playwright-core';

const root = resolve('dist');
const server = createServer((request, response) => {
    const path = resolve(root, '.' + new URL(request.url, 'http://localhost').pathname.replace(/\/$/, '/index.html'));
    if (!path.startsWith(root + sep)) return response.writeHead(404).end();
    try {
        response.setHeader('Content-Type', ({ '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.webp': 'image/webp' })[extname(path)] || 'application/octet-stream');
        response.end(readFileSync(path));
    } catch { response.writeHead(404).end(); }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
let browser;
try {
    const executablePath = process.env.FARMWARS_BROWSER_PATH ||
        ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(existsSync);
    browser = await chromium.launch({ executablePath, headless: true });
    for (const mobile of [false, true]) {
        const context = await browser.newContext(mobile
            ? { viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true, userAgent: 'Android Mobile' }
            : { viewport: { width: 1920, height: 1080 } });
        const page = await context.newPage();
        const errors = [];
        page.on('pageerror', error => errors.push(String(error)));
        await page.goto(`http://127.0.0.1:${server.address().port}/?mode=local`);
        // Ekran wejścia telefonu jest osobną warstwą; test wyboru zachowuje detekcję urządzenia.
        await page.evaluate(() => document.getElementById('orientationGate')?.remove());
        const mode = page.locator('#gameModeChoice');
        await mode.selectOption('endless', { force: true });
        assert.equal(await page.evaluate(() => gameState.gameMode), 'endless');
        if (!mobile) await page.locator('[data-map-id="gigantic"]').click();
        assert.equal(await page.evaluate(() => activeMapId), mobile ? 'normal' : 'gigantic');
        assert.equal(await page.evaluate(() => gameState.gameMode), 'endless');
        const bounds = await mode.boundingBox();
        assert.ok(bounds && bounds.width > 0 && bounds.width <= (mobile ? 844 : 1920));
        await page.evaluate(() => { handleStartButton(); if (gameState.tutorialVisible) finishTutorial(); });
        assert.equal(await mode.isDisabled(), true);
        await page.evaluate(() => {
            document.body.classList.remove('fullscreen-entry');
            document.getElementById('mobileLaunch').hidden = true;
            document.getElementById('appScale').inert = false;
        });
        await page.evaluate(() => { for (let i = 0; i < 7; i++) document.getElementById('farmLogo').click(); });
        assert.equal(await page.evaluate(() => scoreState.points.secret), undefined);
        for (let i = 0; i < 7; i++) {
            if (mobile) await page.locator('#playerHouseButton').tap();
            else await page.locator('#playerHouseButton').click();
        }
        assert.equal(await page.evaluate(() => scoreState.points.secret), 2500);
        await page.reload();
        await page.locator('#restartSavedGameButton').click({ force: true });
        assert.equal(await page.evaluate(() => gameState.gameStarted), false);
        assert.equal(await mode.isDisabled(), false);
        await mode.selectOption('endless', { force: true });
        if (!mobile) await page.locator('[data-map-id="large"]').click();
        assert.equal(await page.evaluate(() => activeMapId), mobile ? 'normal' : 'large');
        await page.evaluate(() => { handleStartButton(); if (gameState.tutorialVisible) finishTutorial(); });
        assert.equal(await page.evaluate(() => gameState.gameMode), 'endless');
        await page.evaluate(() => { gameState.level = 10; gameState.isInvasionActive = true; handleLevelComplete(); });
        assert.equal(await page.evaluate(() => gameState.level), 11);
        assert.equal(await page.evaluate(() => gameState.gameEnded), false);
        await page.evaluate(() => { gameState.seedCount = 9; gameState.woodCount = 14; gameState.stoneCount = 4; gameOver(); renderGameState(); });
        assert.equal(await page.evaluate(() => scoreState.points.remaining), 5);
        assert.equal(await page.locator('.end-screen__resource-bonus').count(), 0);
        assert.deepEqual(errors, []);
        await context.close();
    }
    console.log('PASS: Chromium desktop i telefon — wybór, mapa, blokada po starcie, fala 11, brak błędów JS.');
} finally {
    if (browser) await browser.close();
    await new Promise(resolve => server.close(resolve));
}
