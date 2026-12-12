import { chromium } from 'playwright-core';
import { createServer } from 'node:http';
import { readFileSync,existsSync,mkdirSync,writeFileSync } from 'node:fs';
import { resolve,sep,extname } from 'node:path';
import assert from 'node:assert/strict';
const root=resolve('.');
const server=createServer((request,response)=>{
    const pathname=new URL(request.url,'http://localhost').pathname;
    const file=resolve(root,'.'+(pathname==='/'?'/index.html':pathname));
    if(!file.startsWith(root+sep))return response.writeHead(404).end();
    try{let data=readFileSync(file);const ext=extname(file);
        if(ext==='.html')data=data.toString().replace('<head>','<head><meta name="farmwars-visual-test" content="true">');
        response.setHeader('Content-Type',{'.html':'text/html','.js':'text/javascript','.css':'text/css','.png':'image/png','.webp':'image/webp','.svg':'image/svg+xml'}[ext]??'application/octet-stream');response.end(data);
    }catch{response.writeHead(404).end();}
});
await new Promise(done=>server.listen(0,'127.0.0.1',done));
const executablePath=['C:/Program Files/Google/Chrome/Application/chrome.exe','C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(existsSync);
const browser=await chromium.launch({executablePath,headless:true});
const report=[];mkdirSync('reports/gameplay-rebalance/browser',{recursive:true});
try{
    for(const mobile of [false,true])for(const mode of ['standard','endless']){
        const context=await browser.newContext({viewport:mobile?{width:844,height:390}:{width:1280,height:720},isMobile:mobile,hasTouch:mobile});
        const page=await context.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
        await page.addInitScript(()=>{window.testNow=0;Object.defineProperty(performance,'now',{value:()=>window.testNow});Object.defineProperty(document,'fullscreenEnabled',{value:false});});
        await page.goto(`http://127.0.0.1:${server.address().port}/`);
        await page.locator('#gameModeChoice').selectOption(mode);
        await page.locator('#startGameButton').click();
        await page.locator('#tutorialSkipButton').click();
        const press=async locator=>mobile?locator.tap():locator.click();
        for(const item of ['seedling','quarry','cannon']){
            await press(page.locator('#'+item+'Button'));
            const id=await page.evaluate(()=>gameState.tiles.find(t=>!t.object).id);
            await press(page.locator('.game-tile').nth(id));
        }
        assert.equal(await page.evaluate(()=>gameState.tiles.filter(t=>['seedling','quarry','cannon'].includes(t.object?.type)).length),3);
        let clicks=0;
        let heldAttackTested=false;
        for(let step=0;step<500;step++){
            const state=await page.evaluate(()=>{
                window.testNow+=500;advanceGameTo(window.testNow);renderGameState();
                const enemy=[...gameState.activeEnemies].sort((a,b)=>b.offsetX-a.offsetX)[0];
                const cannon=gameState.tiles.find(t=>t.object?.type==='cannon');
                return {wave:gameState.level,ended:gameState.gameEnded,enemyId:enemy?.id,canHold:enemy?.hp>3&&enemy.row!==cannon?.row};
            });
            if(state.ended||state.wave>=3)break;
            if(state.enemyId){const enemy=page.locator(`[data-enemy-id="${state.enemyId}"]`);if(await enemy.count()){
                if(!mobile&&!heldAttackTested&&state.canHold){
                    const box=await enemy.boundingBox();
                    await page.mouse.move(box.x+box.width/2,box.y+box.height/2);await page.mouse.down();
                    await page.evaluate(()=>{window.testNow+=300;advanceGameTo(window.testNow);renderGameState();});
                    await page.waitForTimeout(60);await page.mouse.up();
                    assert.equal(await enemy.count(),0,'Przytrzymanie kończy atak bez kolejnego kliknięcia');heldAttackTested=true;
                }else await press(enemy);
                clicks++;
            }}
        }
        assert.equal(await page.evaluate(()=>gameState.level),3);
        assert.equal(await page.evaluate(()=>gameState.gameEnded),false);
        await page.keyboard.press('Escape');
        assert.equal(await page.evaluate(()=>gameState.gamePaused),true);
        assert.equal(await page.locator('#waveForecast').count(), 0);
        const before=await page.evaluate(()=>getGameTime());
        await page.evaluate(()=>{window.testNow+=5000;advanceGameTo(window.testNow);});
        assert.equal(await page.evaluate(()=>getGameTime()),before);
        await page.locator('#startGameButton').click();
        await page.evaluate(()=>saveLocalGame());
        const saved=await page.evaluate(()=>({wave:gameState.level,seeds:gameState.seedCount,stone:gameState.stoneCount,wood:gameState.woodCount,health:gameState.farmHealth}));
        await page.reload();await page.locator('#continueSavedGameButton').click();
        assert.deepEqual(await page.evaluate(()=>({wave:gameState.level,seeds:gameState.seedCount,stone:gameState.stoneCount,wood:gameState.woodCount,health:gameState.farmHealth})),saved);
        await page.screenshot({path:`reports/gameplay-rebalance/browser/${mobile?'mobile':'desktop'}-${mode}.png`});
        assert.deepEqual(errors,[]);
        if(!mobile)assert.equal(heldAttackTested,true);
        report.push({mobile,mode,...saved,clicks,heldAttackTested,consoleErrors:errors});
        console.log('OK',mobile?'dotyk':'mysz',mode,'2 rundy, pauza, wznowienie i zapis',clicks,'trafień');
        await context.close();
    }
    writeFileSync('reports/gameplay-rebalance/browser/results.json',JSON.stringify(report,null,2));
    if(existsSync('reports/gameplay-rebalance/difficulty-curve.svg')){
        const chart=await browser.newPage({viewport:{width:1200,height:850}});
        await chart.goto(`http://127.0.0.1:${server.address().port}/reports/gameplay-rebalance/difficulty-curve.svg`);
        await chart.screenshot({path:'reports/gameplay-rebalance/difficulty-curve.png'});
        await chart.close();
    }
}finally{await browser.close();await new Promise(done=>server.close(done));}
