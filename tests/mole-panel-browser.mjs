import { chromium } from 'playwright-core';
import { createServer } from 'node:http';
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { resolve, sep, extname } from 'node:path';
import assert from 'node:assert/strict';
const root = resolve('dist');
const server = createServer((request, response) => {
    const path = new URL(request.url, 'http://localhost').pathname;
    const file = resolve(root, '.' + decodeURIComponent(path === '/' ? '/index.html' : path));
    if (!file.startsWith(root + sep)) { response.writeHead(404).end(); return; }
    try {
        let body = readFileSync(file);
        if (extname(file) === '.html') body = body.toString().replace('<head>', '<head><meta name="farmwars-visual-test" content="true">');
        response.setHeader('Content-Type', ({ '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.webp': 'image/webp' })[extname(file)] || 'application/octet-stream');
        response.end(body);
    } catch { response.writeHead(404).end(); }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const executablePath = ['C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(existsSync);
const browser = await chromium.launch({ executablePath, headless: true });
mkdirSync('reports/mole-panel', { recursive: true });
const rows = [];
try {
    for (const [width, height, touch = false] of [[1920, 1080], [1280, 720], [844, 390], [568, 320], [844, 390, true]]) {
        const page = await browser.newPage({ viewport: { width, height }, hasTouch: touch, isMobile: touch });
        if (touch) await page.addInitScript(() => Object.defineProperty(document, 'fullscreenEnabled', { get: () => false }));
        const errors = [];
        page.on('pageerror', error => errors.push(error.message));
        await page.goto(`http://127.0.0.1:${server.address().port}/`);
        await page.evaluate(async () => {
            await document.fonts.ready;
            document.getElementById('gameMenu').classList.add('is-hidden');
            gameState.gameStarted = true; gameState.gamePaused = false;
            gameState.level = 4; gameState.lawnmowerLevel = 1; gameState.seedCount = 0;
            renderGameState();
        });
        if (touch) await page.locator('#lawnmowerButton').tap();
        else await page.locator('#lawnmowerButton').hover();
        await page.locator('#lawnmowerPanel').waitFor({ state: 'visible' });
        const panel = await page.locator('#lawnmowerPanel').boundingBox();
        const anchor = await page.locator('#lawnmowerButton').boundingBox();
        assert.ok(panel.x >= 0 && panel.y >= 0 && panel.x + panel.width <= width && panel.y + panel.height <= height, JSON.stringify(panel));
        assert.ok(panel.x >= anchor.x + anchor.width || panel.x + panel.width <= anchor.x ||
            panel.y >= anchor.y + anchor.height || panel.y + panel.height <= anchor.y, 'Panel zasłania przycisk kreta');
        assert.equal(await page.locator('#upgradeLawnmowerButton').isDisabled(), true);
        await page.screenshot({ path: `reports/mole-panel/panel-${width}x${height}${touch ? '-touch' : ''}.png` });
        if (!touch) {
            await page.locator('#lawnmowerPanel').hover();
            await page.waitForTimeout(160);
            assert.equal(await page.locator('#lawnmowerPanel').isVisible(), true);
        }
        await page.evaluate(() => { gameState.seedCount = 100; updateLawnmowerUI(); });
        await page.locator('#upgradeLawnmowerButton').click();
        assert.equal(await page.evaluate(() => gameState.lawnmowerLevel), 2);
        assert.equal(await page.locator('#lawnmowerPanelLevel').textContent(), 'Poziom 2/5');
        await page.evaluate(() => { gameState.lawnmowerLevel = 5; updateLawnmowerUI(); });
        assert.equal(await page.locator('#upgradeLawnmowerButton').textContent(), 'Maksymalny poziom');
        assert.equal(await page.locator('#upgradeLawnmowerButton').isDisabled(), true);
        if (!touch) {
            await page.mouse.move(width - 5, 5);
            await page.locator('#lawnmowerPanel').waitFor({ state: 'hidden' });
            await page.locator('#lawnmowerButton').click();
        }
        await page.locator('#closeLawnmowerButton').click();
        assert.equal(await page.locator('#lawnmowerPanel').isVisible(), false);
        assert.deepEqual(errors, []);
        rows.push({ width, height, touch, panel, anchor, hoverOrTap: 'passed', upgrade: 'passed', close: 'passed', errors });
        await page.close();
    }
    writeFileSync('reports/mole-panel/browser.json', JSON.stringify({ measuredAt: new Date().toISOString(), rows }, null, 2));
    console.log(JSON.stringify(rows));
} finally {
    await browser.close();
    await new Promise(resolve => server.close(resolve));
}
