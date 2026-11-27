import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout } from 'node:timers/promises';
import { createEngine } from '../netlify/server/engine.mjs';
import { mapDefinitions } from '../server/generated/game-runtime.mjs';

const base=process.env.FARMWARS_TEST_URL;
test('lokalne HTTP: pięć map, rzeczywisty upływ czasu, zapis i filtrowanie historii', {skip:!base,timeout:150000}, async()=>{
    assert.ok(['localhost','127.0.0.1'].includes(new URL(base).hostname),'Wyłącznie lokalny serwer');
    async function call(action,body,session={}) {
        const response=await fetch(new URL(`/api/ranking?action=${action}`,base),{
            method:body===undefined?'GET':'POST',headers:{'Content-Type':'application/json',
                ...(session.cookie?{Cookie:session.cookie,'X-CSRF-Token':session.csrf}:{})},
            body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(30000)
        });
        return {status:response.status,body:await response.json(),cookie:response.headers.get('set-cookie')?.split(';')[0]};
    }
    const games=[];
    for(const map of mapDefinitions){
        const opened=await call('session',{});
        assert.equal(opened.status,200);
        const session={cookie:opened.cookie,csrf:opened.body.csrf};
        const started=Date.now();
        const run=await call('start',{clientRunId:randomUUID(),gameSpeed:3,mapId:map.id},session);
        assert.equal(run.status,200,JSON.stringify(run.body));
        const engine=createEngine(run.body.seed,3,'http-map',map.id);
        const summary=JSON.parse(engine.run('advanceGameTo(600000);JSON.stringify(getScoreSummary())'));
        games.push({map,session,run:run.body,summary,deadline:started+summary.activeTimeSeconds*1000+2000});
    }
    const remaining=Math.max(0,...games.map(game=>game.deadline-Date.now()));
    console.log(`Pięć map: oczekiwanie ${Math.ceil(remaining/1000)} s na rzeczywisty czas partii.`);
    await setTimeout(remaining);
    for(const game of games){
        const input={runId:game.run.runId,nickname:'Map HTTP',replay:{events:[],endMs:game.summary.activeTimeSeconds*1000}};
        const saved=await call('result',input,game.session);
        assert.equal(saved.status,200,JSON.stringify(saved.body));
        assert.equal((await call('result',input,game.session)).status,200);
        const history=await call(`history&mapId=${game.map.id}`,undefined,game.session);
        assert.equal(history.body.results.length,1);
        assert.equal(history.body.results[0].mapRows,game.map.rows);
        assert.equal(history.body.results[0].totalScore,game.summary.totalScore);
        const other=game.map.id==='normal'?'gigantic':'normal';
        assert.equal((await call(`history&mapId=${other}`,undefined,game.session)).body.results.length,0);
    }
});
