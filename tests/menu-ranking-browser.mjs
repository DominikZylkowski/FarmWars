import { chromium } from 'playwright-core';
import { createServer } from 'node:http';
import { readFileSync, existsSync, mkdirSync } from 'node:fs';
import { resolve, sep, extname } from 'node:path';
import assert from 'node:assert/strict';

const root = resolve('.');
const server = createServer((request, response) => {
    const target = resolve(root, '.' + (new URL(request.url, 'http://localhost').pathname === '/' ? '/index.html' : new URL(request.url, 'http://localhost').pathname));
    if (!target.startsWith(root + sep)) return response.writeHead(404).end();
    try {
        const extension = extname(target);
        let data = readFileSync(target);
        if (extension === '.html') data = data.toString().replace('<head>', '<head><meta name="farmwars-visual-test" content="true">');
        response.setHeader('Content-Type', { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png' }[extension] || 'application/octet-stream');
        response.end(data);
    } catch { response.writeHead(404).end(); }
});
await new Promise(done => server.listen(0, '127.0.0.1', done));
const executablePath = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(existsSync);
const browser = await chromium.launch({ executablePath, headless: true });
mkdirSync('reports/menu-ranking', { recursive: true });
try {
    for (const [width, height] of [[1280,720],[768,1024],[390,844],[844,390],[568,320]]) {
        const page = await browser.newPage({ viewport: { width, height } });
        const errors = [];
        page.on('pageerror', error => errors.push(error.message));
        await page.goto(`http://127.0.0.1:${server.address().port}/`);
        await page.locator('#waveForecast').waitFor({ state: 'visible' });
        const menu = await page.locator('#gameMenu').boundingBox();
        const play = await page.locator('#startGameButton').boundingBox();
        const forecast = await page.locator('#waveForecast').boundingBox();
        assert.ok(forecast.y >= play.y + play.height, 'Zapowiedź musi znajdować się pod przyciskami');
        assert.ok(play.height < 80, 'Zapowiedź nie może rozciągać przycisku');
        assert.ok(menu.y >= -1 && menu.y + menu.height <= height + 1, `Menu poza ekranem ${width}x${height}: ${JSON.stringify(menu)}`);
        await page.screenshot({ path: `reports/menu-ranking/menu-${width}x${height}.png` });
        await page.evaluate(() => {
            rankingRepository.getHistory = async () => [
                { schemaVersion: 4, playerId: 'old', nickname: 'Starszy wynik', totalScore: 1000, mapId: 'normal', gameMode: 'standard', status: 'won' },
                { schemaVersion: 5, playerId: 'new', nickname: 'Nowy wynik', totalScore: 100, mapId: 'normal', gameMode: 'standard', status: 'won' }
            ];
        });
        await page.locator('#rankingButton').click();
        await page.getByText('Starszy wynik', { exact: true }).waitFor();
        assert.equal(await page.locator('#rankingBalanceFilter').count(), 0);
        assert.equal(await page.getByText('Nowy wynik', { exact: true }).count(), 1);
        assert.deepEqual(errors, []);
        await page.screenshot({ path: `reports/menu-ranking/ranking-${width}x${height}.png` });
        console.log(`OK ${width}x${height}: menu i wspólny ranking`);
        await page.close();
    }
} finally {
    await browser.close();
    await new Promise(done => server.close(done));
}
