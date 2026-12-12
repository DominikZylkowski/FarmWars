import { chromium } from 'playwright-core';
import { createServer } from 'node:http';
import { readFileSync, existsSync, mkdirSync } from 'node:fs';
import { resolve, sep, extname } from 'node:path';
import assert from 'node:assert/strict';

const root = resolve('.');
const server = createServer((request, response) => {
    const target = resolve(root, '.' + (request.url === '/' ? '/index.html' : request.url));
    if (!target.startsWith(root + sep)) return response.writeHead(404).end();
    try {
        let data = readFileSync(target);
        if (extname(target) === '.html') data = data.toString().replace('<head>', '<head><meta name="farmwars-visual-test" content="true">');
        response.setHeader('Content-Type', { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.webp': 'image/webp' }[extname(target)] || 'application/octet-stream');
        response.end(data);
    } catch { response.writeHead(404).end(); }
});
await new Promise(done => server.listen(0, '127.0.0.1', done));
const executablePath = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(existsSync);
const browser = await chromium.launch({ executablePath, headless: true });
try {
    for (const mobile of [false, true]) {
        const context = await browser.newContext({ viewport: mobile ? { width: 844, height: 390 } : { width: 1280, height: 720 },
            isMobile: mobile, hasTouch: mobile, userAgent: mobile ? 'Mozilla/5.0 Android Mobile' : undefined });
        const page = await context.newPage();
        await page.addInitScript(() => Object.defineProperty(document, 'fullscreenEnabled', { value: false }));
        const errors = [];
        page.on('pageerror', error => errors.push(error.message));
        await page.goto(`http://127.0.0.1:${server.address().port}/`);
        await page.evaluate(() => {
            initializeGameModel(42, 0);
            renderBoard();fitBoardToViewport();
            document.getElementById('gameMenu').classList.add('is-hidden');
            gameState.gameStarted=true;gameState.gamePaused=false;gameState.level=4;gameState.seedCount=49;
            startScore('mole-ui');renderGameState();
        });
        await page.locator('#lawnmowerButton').click();
        assert.equal(await page.locator('#upgradeLawnmowerButton').isDisabled(), true);
        await page.evaluate(() => {gameState.seedCount=50;renderGameState();});
        await page.locator('#upgradeLawnmowerButton').click();
        assert.equal(await page.evaluate(() => gameState.lawnmowerLevel), 1);
        assert.equal(await page.evaluate(() => gameState.seedCount), 0);
        await page.locator('#closeLawnmowerButton').click();
        await page.evaluate(() => {
            gameState.isInvasionActive=true;
            for(let i=0;i<60;i++)spawnEnemy(0,'normal');
            const ice=gameState.activeEnemies.find(e=>getEnemyElement(e)==='ice');
            gameState.activeEnemies=[ice];
            gameState.tiles[0].object=createBoardObject('cannon',{hp:10,level:1,lastShot:0});
            ice.offsetX=(GAME_CONFIG.columns-2)*100;
            attackTile(ice.id,0,null,getGameTime());renderGameState();
        });
        assert.equal(await page.locator('.game-tile--frozen').count(), 1);
        mkdirSync('reports/combat-balance', {recursive:true});
        await page.screenshot({path:`reports/combat-balance/${mobile?'mobile':'desktop'}.png`});
        await page.evaluate(() => {
            initializeGameModel(42,0);renderBoard();fitBoardToViewport();
            gameState.gameStarted=true;gameState.gamePaused=false;gameState.level=4;gameState.isInvasionActive=true;startScore('overlap');
            spawnEnemy(1,'normal');spawnEnemy(1,'normal');
            window.frontEnemy=gameState.activeEnemies[0];window.backEnemy=gameState.activeEnemies[1];
            frontEnemy.hp=backEnemy.hp=100;frontEnemy.offsetX=450;backEnemy.offsetX=430;renderGameState();
        });
        const frontId=await page.evaluate(()=>frontEnemy.id);
        const front=page.locator(`[data-enemy-id="${frontId}"]`);
        const frontBox=await front.boundingBox();
        const frontPoint={x:frontBox.x+frontBox.width/2,y:frontBox.y+frontBox.height/2};
        assert.equal(await page.evaluate(point=>document.elementFromPoint(point.x,point.y).closest('.enemy-worm').dataset.enemyId,frontPoint),String(frontId));
        if(mobile)await page.touchscreen.tap(frontPoint.x,frontPoint.y);else await page.mouse.click(frontPoint.x,frontPoint.y);
        assert.equal(await page.evaluate(()=>frontEnemy.hp),97);
        assert.equal(await page.evaluate(()=>backEnemy.hp),100);
        for (const map of mobile ? ['normal'] : ['normal', 'gigantic']) for (const type of ['normal', 'boss', 'master']) {
            await page.evaluate(({ map, type }) => {
                initializeGameModel(42, Date.now() - performance.now(), { mapId: map });
                renderBoard();
                fitBoardToViewport();
                document.getElementById('gameMenu').classList.add('is-hidden');
                gameState.gameStarted = true;
                gameState.gamePaused = false;
                gameState.level = 4;
                gameState.isInvasionActive = true;
                startScore('click-test');
                gameState.tiles.forEach(tile => { tile.object = null; });
                gameState.stoneCount = gameState.woodCount = 10000;
                spawnEnemy(1, type);
                window.clickEnemy = gameState.activeEnemies[0];
                clickEnemy.hp = clickEnemy.maxHp = 1000;
                clickEnemy.offsetX = (GAME_CONFIG.columns - 1) * 50;
                renderGameState();
                selectShopItem('cannon');
            }, { map, type });
            const enemy = page.locator('.enemy-worm');
            const box = await enemy.boundingBox();
            let expectedHp = 1000;
            for (const x of [0.12, 0.5, 0.88]) for (const y of [0.12, 0.5, 0.88]) {
                await page.evaluate(() => { gameElapsedMs += 210; });
                const point = { x: box.x + box.width * x, y: box.y + box.height * y };
                assert.equal(await page.evaluate(point => Boolean(document.elementFromPoint(point.x, point.y)?.closest('.enemy-worm')), point), true,
                    `${map} ${type}: pole nie może zasłaniać obszaru potwora`);
                if (mobile) await page.touchscreen.tap(point.x, point.y);
                else await page.mouse.click(point.x, point.y);
                expectedHp -= 3;
                assert.equal(await page.evaluate(() => clickEnemy.hp), expectedHp, `${map} ${type}: jedno trafienie = 3 HP`);
            }
            assert.equal(await page.evaluate(() => gameState.stoneCount), 10000, 'Trafienie nie kupuje wybranego budynku');
            if (!mobile) {
                await page.evaluate(() => { gameElapsedMs += 210; });
                await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
                await page.mouse.down();
                expectedHp -= 3;
                assert.equal(await page.evaluate(() => clickEnemy.hp), expectedHp, 'Obrażenia już przy wciśnięciu');
                await page.evaluate(() => { clickEnemy.offsetX += 100; renderGameState(); });
                await page.mouse.up();
                assert.equal(await page.evaluate(() => clickEnemy.hp), expectedHp, 'Ruch i puszczenie nie gubią ani nie dublują trafienia');
            }
            await enemy.dispatchEvent('pointerdown', { button: 2, isPrimary: true });
            assert.equal(await page.evaluate(() => clickEnemy.hp), expectedHp);
            await page.evaluate(() => setGamePaused(true));
            await page.evaluate(() => { gameElapsedMs += 210; });
            await enemy.dispatchEvent('pointerdown', { button: 0, isPrimary: true });
            assert.equal(await page.evaluate(() => clickEnemy.hp), expectedHp, 'Pauza nadal blokuje obrażenia');
            console.log(`OK ${mobile ? 'dotyk' : 'mysz'}: ${map}, ${type}, 9 punktów trafienia`);
        }
        assert.deepEqual(errors, []);
        await context.close();
    }
} finally {
    await browser.close();
    await new Promise(done => server.close(done));
}
