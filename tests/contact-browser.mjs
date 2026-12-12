import { chromium } from 'playwright-core';
import { createServer } from 'node:http';
import { readFileSync, existsSync, mkdirSync } from 'node:fs';
import { resolve, sep, extname } from 'node:path';
import assert from 'node:assert/strict';

const root = resolve('.');
const server = createServer((request, response) => {
    const path = new URL(request.url, 'http://localhost').pathname;
    const target = resolve(root, '.' + (path === '/' ? '/index.html' : path));
    if (!target.startsWith(root + sep)) return response.writeHead(404).end();
    try {
        response.setHeader('Content-Type', { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' }[extname(target)] || 'application/octet-stream');
        response.end(readFileSync(target));
    } catch { response.writeHead(404).end(); }
});
await new Promise(done => server.listen(0, '127.0.0.1', done));
const executablePath = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(existsSync);
const browser = await chromium.launch({ executablePath, headless: true });
mkdirSync('reports/contact', { recursive: true });
try {
    for (const [width, height] of [[1920, 1080], [1280, 720], [1024, 768], [768, 1024], [844, 390], [640, 360], [568, 320], [540, 720], [430, 932], [390, 844], [360, 640], [320, 568]]) {
        const page = await browser.newPage({ viewport: { width, height } });
        const errors = [];
        const messages = [];
        page.on('pageerror', error => errors.push(error.message));
        await page.route('**/api/ranking?*', async route => {
            const action = new URL(route.request().url()).searchParams.get('action');
            if (action === 'contact') messages.push(route.request().postDataJSON());
            await route.fulfill({ json: action === 'contact-config' ? { enabled: true, siteKey: 'test' } : action === 'session' ? { csrf: 'test' } : { sent: true } });
        });
        await page.route('https://challenges.cloudflare.com/**', route => route.fulfill({ contentType: 'application/javascript', body: `window.turnstile = { render(element, options) { const frame = document.createElement('div'); frame.className = 'mock-challenge'; frame.style.cssText = options.size === 'compact' ? 'width:150px;height:140px' : 'min-width:300px;width:100%;height:65px'; element.replaceChildren(frame); options.callback('test-token'); return 1; }, remove() {}, reset() {} };` }));
        await page.goto(`http://127.0.0.1:${server.address().port}/?mode=local`);
        await page.evaluate(() => document.getElementById('contactButton').click());
        await page.locator('#contactDialog button[type="submit"]').waitFor();
        await page.waitForFunction(() => !document.querySelector('#contactDialog button[type="submit"]').disabled);
        assert.deepEqual(await page.locator('#contactCategory option').allTextContents(), ['Błąd', 'Opinia', 'Propozycja zmiany']);
        await page.locator('#contactCategory').selectOption('suggestion');
        await page.locator('#contactMessage').fill('Proponuję dodać nowy rodzaj roślin.');
        await page.screenshot({ path: `reports/contact/form-${width}x${height}.png` });
        const fits = await page.locator('#contactDialog').evaluate(element => {
            const box = element.getBoundingClientRect();
            return box.x >= 0 && box.y >= 0 && box.right <= innerWidth && box.bottom <= innerHeight && element.scrollWidth <= element.clientWidth;
        });
        assert.ok(fits, width + 'x' + height + ': formularz poza oknem');
        await page.locator('.contact-form__privacy summary').click();
        assert.ok(await page.locator('.contact-form__privacy').evaluate(el => el.scrollWidth <= el.clientWidth));
        await page.locator('.contact-form__privacy summary').click();
        const actions = await page.locator('.contact-form__actions').boundingBox();
        assert.ok(actions.y >= 0 && actions.y + actions.height <= height, 'Przyciski muszą być widoczne bez przewijania');
        if (width === 540) {
            await page.setViewportSize({ width: 320, height: 568 });
            await page.waitForFunction(() => document.querySelector('.mock-challenge')?.style.width === '150px');
            assert.ok(await page.locator('#contactDialog').evaluate(el => el.scrollWidth <= el.clientWidth));
            await page.setViewportSize({ width, height });
        }
        await page.locator('#contactDialog button[type="submit"]').click();
        await page.waitForFunction(() => document.getElementById('contactStatus').textContent.includes('Dziękujemy'));
        assert.equal(messages.length, 1);
        assert.equal(messages[0].email, '');
        assert.equal(messages[0].category, 'suggestion');
        await page.locator('#closeContact').click();
        for (const ending of ['gameOver', 'gameWin']) {
            await page.evaluate(ending => {
                document.getElementById('gameMenu').classList.add('is-hidden');
                renderedEnd = null;
                initializeGameModel(42, Date.now() - performance.now());
                gameState.gameStarted = true;
                gameState.gamePaused = false;
                startScore('contact-test');
                window[ending]();
                renderEndScreenIfNeeded();
            }, ending);
            await page.locator('#endScreen button').filter({ hasText: 'NAPISZ DO NAS' }).click();
            await page.locator('#contactDialog').waitFor({ state: 'visible' });
            await page.keyboard.press('Escape');
            await page.locator('#contactDialog').waitFor({ state: 'detached' });
            await page.evaluate(() => document.getElementById('endScreen')?.remove());
        }
        assert.deepEqual(errors, []);
        console.log(`Kontakt ${width}x${height}: menu, propozycja anonimowa, oba zakończenia, Escape, bez błędów JS`);
        await page.close();
    }
} finally {
    await browser.close();
    await new Promise(done => server.close(done));
}
