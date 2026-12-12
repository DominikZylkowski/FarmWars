import { chromium } from 'playwright-core';
import { createServer } from 'node:http';
import { readFileSync, existsSync, mkdirSync } from 'node:fs';
import { resolve, sep, extname } from 'node:path';
import assert from 'node:assert/strict';

const root = resolve('.');
const server = createServer((request, response) => {
    const pathname = new URL(request.url, 'http://localhost').pathname;
    const target = resolve(root, '.' + (pathname === '/' ? '/index.html' : pathname));
    if (!target.startsWith(root + sep)) return response.writeHead(404).end();
    try {
        let data = readFileSync(target);
        const extension = extname(target);
        if (extension === '.html') data = data.toString().replace('<head>', '<head><meta name="farmwars-visual-test" content="true">');
        response.setHeader('Content-Type', { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.webp': 'image/webp' }[extension] || 'application/octet-stream');
        response.end(data);
    } catch { response.writeHead(404).end(); }
});
await new Promise(done => server.listen(0, '127.0.0.1', done));
const executablePath = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(existsSync);
const browser = await chromium.launch({ executablePath, headless: true });
const outputDirectory = process.env.FARMWARS_UI_REPORT_DIR || 'reports/mobile-ui';
mkdirSync(outputDirectory, { recursive: true });
try {
    for (const [width, height] of [[568, 320], [640, 360], [844, 390], [1024, 600], [768, 1024], [1280, 720], [1920, 1080]]) {
        const page = await browser.newPage({ viewport: { width, height }, isMobile: width <= 1024, hasTouch: width <= 1024, userAgent: width <= 1024 ? 'Mozilla/5.0 Android Mobile' : undefined });
        await page.addInitScript(() => Object.defineProperty(document, 'fullscreenEnabled', { value: false }));
        const errors = [];
        page.on('pageerror', error => errors.push(error.message));
        await page.goto(`http://127.0.0.1:${server.address().port}/`);
        await page.evaluate(() => document.fonts.ready);
        await page.evaluate(() => {
            gameState.gameStarted = true;
            gameState.gamePaused = false;
            const tile = gameState.tiles.find(t => t.object?.type === 'grass');
            const amount = tile.object.size;
            collectResource(tile.id);
            updateResourcesUI();
            if (document.querySelector('.topBar__resource-seeds-count').parentElement.querySelector('.topBar__resource-gain')?.textContent !== '+' + amount) throw new Error('Brak zielonego komunikatu nasion');
        });
        if (width >= height) {
            await page.evaluate(() => {
                document.getElementById('gameMenu').classList.add('is-hidden');
                gameState.level = 4;
                unlockLawnmower();
                renderGameState();
            });
            await page.locator('#lawnmowerButton').click();
            await page.locator('#lawnmowerPanel').waitFor({ state: 'visible' });
            assert.equal(await page.locator('#lawnmowerImage').evaluate(image => image.naturalWidth > 0), true);
            const mower = await page.locator('#lawnmowerButton').boundingBox();
            assert.ok(mower.x >= 0 && mower.y >= 0 && mower.x + mower.width <= width && mower.y + mower.height <= height);
            await page.screenshot({ path: 'reports/mobile-ui/mower-' + width + 'x' + height + '.png' });
            for (let level = 1; level <= 5; level++) {
                await page.evaluate(level => { gameState.lawnmowerLevel = level; renderGameState(); }, level);
                await page.waitForFunction(level => {
                    const image = document.getElementById('lawnmowerImage');
                    return image.complete && image.naturalWidth > 0 && image.getAttribute('src') === 'assets/images/mole_lvl' + level + '.webp';
                }, level);
            }
            await page.locator('#closeLawnmowerButton').click();
        }
        for (const mode of ['standard', 'endless']) for (const ending of ['gameOver', 'gameWin']) {
            await page.evaluate(({ mode, ending }) => {
                document.getElementById('endScreen')?.remove();
                renderedEnd = null;
                initializeGameModel(42, Date.now() - performance.now(), { gameMode: mode });
                gameState.gameStarted = true;
                gameState.gamePaused = false;
                startScore('layout-test');
                gameState.level = 123;
                gameState.seedCount = 123456;
                gameState.woodCount = 123456;
                gameState.stoneCount = 123456;
                window[ending]();
                renderEndScreenIfNeeded();
            }, { mode, ending });
            await page.locator('#endScreen').waitFor({ state: 'visible' });
            const layout = await page.evaluate(() => {
                const end = document.getElementById('endScreen');
                const button = document.getElementById('restartBtn').getBoundingClientRect();
                return { xOverflow: end.scrollWidth - end.clientWidth, yOverflow: end.scrollHeight - end.clientHeight,
                    buttonBottom: button.bottom, buttonTop: button.top };
            });
            assert.ok(layout.xOverflow <= 1, `${width}x${height} ending horizontal overflow: ${JSON.stringify(layout)}`);
            assert.ok(layout.yOverflow <= 1, `${width}x${height} ending vertical overflow: ${JSON.stringify(layout)}`);
            assert.ok(layout.buttonTop >= 0 && layout.buttonBottom <= height + 1, 'Menu button outside viewport');
        }
        await page.screenshot({ path: `${outputDirectory}/end-${width}x${height}.png` });
        await page.evaluate(async () => {
            rankingRepository.getLeaderboard = async () => Array.from({ length: 8 }, (_, i) => ({
                totalScore: 1234567890123 - i, nickname: 'DługiNickGracza1234567', status: 'lost',
                gameMode: 'endless', reachedLevel: 123456, finishedAt: new Date().toISOString()
            }));
            await showRanking();
        });
        const rank = await page.evaluate(() => {
            const dialog = document.getElementById('rankingDialog');
            const content = dialog.querySelector('.ranking__content');
            return { overflow: dialog.scrollWidth - dialog.clientWidth, contentOverflow: content.scrollWidth - content.clientWidth,
                rows: dialog.querySelectorAll('tbody tr').length };
        });
        assert.equal(rank.rows, 8);
        assert.ok(rank.overflow <= 1 && rank.contentOverflow <= 1, `${width}x${height} ranking overflow: ${JSON.stringify(rank)}`);
        await page.screenshot({ path: `${outputDirectory}/ranking-${width}x${height}.png` });
        assert.deepEqual(errors, []);
        console.log(`OK ${width}x${height}: 4 zakończenia, ranking, brak błędów konsoli`);
        await page.close();
    }
} finally {
    await browser.close();
    await new Promise(done => server.close(done));
}
