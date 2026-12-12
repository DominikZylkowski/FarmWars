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
        response.setHeader('Content-Type', ({ '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.webp': 'image/webp' })[extname(file)] || 'application/octet-stream');
        response.end(readFileSync(file));
    } catch { response.writeHead(404).end(); }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const executablePath = ['C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(existsSync);
const browser = await chromium.launch({ executablePath, headless: true });
const results = [
    { playerId: 'player', nickname: 'Dominikz2137', totalScore: 22763, mapId: 'gigantic', status: 'won', finishedAt: '2026-12-01T10:00:00Z' },
    { playerId: 'player', nickname: 'Dominikz2137', totalScore: 500, mapId: 'normal', gameMode: 'standard', status: 'lost', finishedAt: '2026-12-01T10:00:00Z' },
    { playerId: 'endless', nickname: 'Bez końca QA', totalScore: 102602, mapId: 'normal', gameMode: 'endless', status: 'lost', reachedLevel: 20, finishedAt: '2026-12-01T10:00:00Z' }
];
const rows = [];
mkdirSync('reports/ranking-display', { recursive: true });
try {
    for (const [width, height] of [[1920, 1080], [844, 390], [390, 844]]) {
        const page = await browser.newPage({ viewport: { width, height } });
        const errors = [];
        page.on('pageerror', error => errors.push(error.message));
        await page.route('**/api/ranking?*', async route => {
            const url = new URL(route.request().url());
            const body = url.searchParams.get('action') === 'session' ? { csrf: 'test' }
                : { results: results.filter(row => !url.searchParams.has('mapId') || row.mapId === url.searchParams.get('mapId')), nextOffset: null };
            await route.fulfill({ json: body });
        });
        await page.goto(`http://127.0.0.1:${server.address().port}/`);
        await page.evaluate(() => showRanking());
        assert.equal(await page.locator('#rankingMapFilter').inputValue(), 'all');
        assert.equal(await page.locator('#rankingModeFilter').inputValue(), 'all');
        assert.equal(await page.locator('#rankingDialog tbody tr').count(), 3);
        assert.equal(await page.getByText('Dominikz2137', { exact: true }).count(), 2);
        await page.screenshot({ path: `reports/ranking-display/ranking-${width}x${height}.png` });
        await page.locator('#rankingMapFilter').selectOption('gigantic');
        await page.waitForFunction(() => document.querySelectorAll('#rankingDialog tbody tr').length === 1);
        assert.ok((await page.locator('#rankingDialog tbody').innerText()).includes('Dominikz2137'));
        await page.locator('#rankingMapFilter').selectOption('all');
        await page.locator('#rankingModeFilter').selectOption('endless');
        await page.waitForFunction(() => document.querySelectorAll('#rankingDialog tbody tr').length === 1);
        assert.ok((await page.locator('#rankingDialog tbody').innerText()).includes('Bez końca QA'));
        await page.locator('#rankingMapFilter').selectOption('large');
        await page.getByText('Brak wyników dla wybranych filtrów.', { exact: false }).waitFor();
        assert.deepEqual(errors, []);
        rows.push({ width, height, defaults: 'all/all', categoriesPreserved: true, filters: 'passed', errors });
        await page.close();
    }
    writeFileSync('reports/ranking-display/browser.json', JSON.stringify({ measuredAt: new Date().toISOString(), rows }, null, 2));
    console.log(JSON.stringify(rows));
} finally {
    await browser.close();
    await new Promise(resolve => server.close(resolve));
}
