import { chromium } from 'playwright-core';
import { createServer } from 'node:http';
import { readFileSync, existsSync } from 'node:fs';
import { resolve, sep, extname } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { createHandler } from '../server/api.mjs';
import assert from 'node:assert/strict';

const db = new PGlite();
await db.exec(readFileSync('netlify/database/migrations/0001_initial.sql', 'utf8') +
    readFileSync('netlify/database/migrations/0002_map_sizes.sql', 'utf8'));
let now = Date.now();
const handler = createHandler({ transact: work => work(db), clock: () => now });
const handledErrors = [];
const root = resolve('.');
const server = createServer(async (request, response) => {
    try {
        if (request.url.startsWith('/api/ranking')) {
            const chunks = [];
            for await (const chunk of request) chunks.push(chunk);
            const result = await handler(new Request('http://' + request.headers.host + request.url, {
                method: request.method, headers: request.headers,
                body: request.method === 'POST' ? Buffer.concat(chunks) : undefined
            }), { ip: 'browser-recovery-test' });
            if (result.status >= 400) handledErrors.push((await result.clone().json()).code);
            response.writeHead(result.status, Object.fromEntries(result.headers));
            response.end(Buffer.from(await result.arrayBuffer()));
            return;
        }
        const pathname = new URL(request.url, 'http://localhost').pathname;
        const target = resolve(root, '.' + (pathname === '/' ? '/index.html' : pathname));
        if (!target.startsWith(root + sep)) return response.writeHead(404).end();
        response.setHeader('Content-Type', { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.webp': 'image/webp' }[extname(target)] || 'application/octet-stream');
        response.end(readFileSync(target));
    } catch { response.writeHead(500).end(); }
});
await new Promise(done => server.listen(0, '127.0.0.1', done));
const executablePath = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(existsSync);
const browser = await chromium.launch({ executablePath, headless: true });
try {
    for (const reload of [false, true]) {
        const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
        const page = await context.newPage();
        const errors = [];
        page.on('pageerror', error => errors.push(error.message));
        await page.goto(`http://127.0.0.1:${server.address().port}/`);
        await page.evaluate(async () => {
            setGameSpeed(3);
            await handleStartButton();
            if (gameState.tutorialVisible) finishTutorial();
        });
        now += 180000;
        await page.evaluate(() => { advanceGameTo(performance.now() + 180000); renderGameState(); });
        await page.locator('#endScreen').waitFor({ state: 'visible' });
        const expectedScore = await page.evaluate(() => scoreState.totalScore);
        assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('farmwarsGameV2')).state.gameEnded), true);
        await context.clearCookies();
        if (reload) {
            await page.reload();
            await page.getByRole('button', { name: 'Wróć do zapisu wyniku' }).click();
            await page.locator('#endScreen').waitFor({ state: 'visible' });
            assert.equal(await page.evaluate(() => scoreState.totalScore), expectedScore);
        }
        await page.locator('#playerNickname').fill(reload ? 'Po odświeżeniu' : 'Po zmianie cookie');
        await page.getByRole('button', { name: 'ZAPISZ WYNIK', exact: true }).click();
        await page.getByText('Wynik zapisany! Możesz teraz otworzyć ranking.', { exact: true }).waitFor();
        assert.equal(await page.evaluate(() => localStorage.getItem('farmwarsGameV2')), '');
        assert.deepEqual(errors, []);
        console.log('OK Chrome: zmiana cookie' + (reload ? ' + odświeżenie' : '') + ', automatyczne odzyskanie, wynik zapisany');
        await context.close();
    }
    assert.ok(handledErrors.includes('RUN_NOT_FOUND'), 'Test odtworzył zgłoszony błąd przed odzyskaniem');
    assert.ok(handledErrors.includes('UNAUTHENTICATED'), 'Test odtworzył utratę sesji');
    assert.equal(Number((await db.query('SELECT count(*) AS count FROM game_runs WHERE summary IS NOT NULL')).rows[0].count), 2);
} finally {
    await browser.close();
    await new Promise(done => server.close(done));
    await db.close();
}
