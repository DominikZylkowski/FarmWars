import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { createEngine, replayResult, rulesVersion } from '../netlify/server/engine.mjs';
import { mapDefinitions } from '../server/generated/game-runtime.mjs';
import { validateReplay } from '../server/engine.mjs';
const require = createRequire(import.meta.url);
const { createGame } = require('./game-harness.cjs');
const { simulateBalance } = require('./balance-simulation.cjs');
const { createLegacyEngine } = require('./legacy-combat-source.cjs');

test('Normalna: identyczne surowce, RNG, wszystkie kolejki fal i pełna wygrana sprzed zmiany', () => {
    const golden = JSON.parse(readFileSync('tests/fixtures/normal-map-baseline.json', 'utf8'));
    for (const sample of golden.samples) {
        const engine = createLegacyEngine(sample.seed);
        assert.deepEqual(JSON.parse(engine.run('JSON.stringify(gameState.tiles)')), sample.tiles);
        assert.equal(engine.run('randomState'), sample.randomState);
        const waves = JSON.parse(engine.run(`JSON.stringify(Array.from({length:10},(_,i)=>{gameState.level=i+1;gameState.isInvasionActive=false;gameTimers.clear();handleInvasionStart();return [...gameTimers.values()].find(t=>t.type==='wave').data.queue;}))`));
        assert.deepEqual(waves, sample.waves);
    }
    const win = simulateBalance(1, { legacy: true, captureReplay: true, enemySpeedIncreasePerRound: 0, resourceBonusEnabled: false });
    assert.equal(win.status, golden.win.status);
    assert.equal(win.summary.totalScore, golden.win.totalScore);
    assert.deepEqual(win.summary.points, golden.win.points);
    assert.equal(win.replay.endMs, golden.win.endMs);
    assert.equal(createHash('sha256').update(JSON.stringify(win.replay)).digest('hex'), golden.win.replayHash);
});

test('pięć map × dziesięć prędkości: surowce, granice, fale, replay i metadane wyniku', () => {
    for (const map of mapDefinitions) for (const speed of [0.75,1,1.25,1.5,1.75,2,2.25,2.5,2.75,3]) {
        const engine = createEngine(42, speed, 'map-test', map.id);
        assert.equal(engine.run('gameState.tiles.length'), map.rows * map.columns);
        assert.equal(engine.run("gameState.tiles.filter(t=>t.object?.type==='grass').length"), Math.round(6 * map.rows / 5));
        assert.equal(engine.run("gameState.tiles.filter(t=>t.object?.type==='stone').length"), Math.round(11 * map.rows / 5));
        assert.equal(engine.run('gameState.tiles.at(-1).column'), map.columns - 1);
        assert.equal(engine.run('gameState.tiles.at(-1).row'), map.rows - 1);
        const summary = JSON.parse(engine.run('advanceGameTo(600000); JSON.stringify(getScoreSummary())'));
        assert.equal(summary.status, 'lost');
        const replay = { events: [], endMs: summary.activeTimeSeconds * 1000 };
        const result = replayResult({ seed: 42, initial_speed: speed, client_run_id: 'map-test', map_id: map.id,
            rules_version: rulesVersion, created_at: new Date(Date.now() - 86400000) }, replay);
        assert.equal(result.totalScore, summary.totalScore);
        assert.equal(result.mapId, map.id);
        assert.equal(result.mapRows, map.rows);
        assert.equal(result.mapColumns, map.columns);
        validateReplay({ events: [{ at: 0, type: 'collect', tileId: map.rows * map.columns - 1 }], endMs: 0 }, map.id);
        assert.throws(() => validateReplay({ events: [{ at: 0, type: 'collect', tileId: map.rows * map.columns }], endMs: 0 }, map.id));
    }
});

test('pełna legalna wygrana na każdej mapie daje identyczne punkty w serwerowym replay', () => {
    const measurements = [];
    for (const map of mapDefinitions) {
        const game = simulateBalance(1, { strategy:'swarm', cannonColumns:4, captureReplay:true, mapId:map.id });
        assert.equal(game.status,'won',map.id);
        const started = performance.now();
        const cpu = process.cpuUsage();
        const result = replayResult({seed:1,initial_speed:1,client_run_id:'map-win',map_id:map.id,
            rules_version:rulesVersion,created_at:new Date(Date.now()-86400000)},game.replay);
        const consumed = process.cpuUsage(cpu);
        measurements.push({mapId:map.id,events:game.replay.events.length,activeSeconds:game.replay.endMs/1000,
            replayWallMs:performance.now()-started,replayCpuMs:(consumed.user+consumed.system)/1000,totalScore:result.totalScore});
        assert.equal(result.status,'won');
        assert.equal(result.totalScore,game.summary.totalScore);
        assert.deepEqual(result.points,game.summary.points);
    }
    mkdirSync('reports',{recursive:true});
    writeFileSync('reports/maps-winning-replays.json',JSON.stringify({measuredAt:new Date().toISOString(),
        methodology:'One complete legal seed-1 win per map, speed 1; Node CPU excludes HTTP/PostgreSQL, Windows quantization applies.',measurements},null,2)+'\n');
});

test('skalowanie fal, wszystkie wiersze i ułamkowe spawny bez podwójnego mnożnika', () => {
    for (const map of mapDefinitions) {
        const e = createEngine(42, 1, 'waves', map.id);
        for (let level = 1; level <= 10; level++) {
            const counts = JSON.parse(e.run(`gameState.level=${level}; gameState.isInvasionActive=false; gameTimers.clear(); handleInvasionStart();
                JSON.stringify([...gameTimers.values()].find(t=>t.type==='wave').data.queue.reduce((a,t)=>(a[t]=(a[t]||0)+1,a),{}))`));
            const base = JSON.parse(e.run('JSON.stringify(getWaveDefinition())'));
            const multiplier = e.run('getWaveEnemyMultiplier()');
            assert.equal(counts.normal, Math.round(base.normal * multiplier));
            assert.equal(counts.boss || 0, Math.round(base.boss * multiplier));
            assert.equal(counts.master || 0, Math.round(base.master * multiplier));
        }
        if (map.id !== 'normal') {
            e.run('gameState.level=1; gameState.isInvasionActive=false;gameTimers.clear(); handleInvasionStart();');
            e.run('GAME_CONFIG.enemySpeed=0;GAME_CONFIG.bossSpeed=0;advanceGameTo(30000)');
            assert.equal(e.run('new Set(gameState.activeEnemies.map(e=>e.row)).size'), map.rows);
        }
        const count = e.run(`gameState.isInvasionActive=false;gameState.activeEnemies=[];gameState.tiles.forEach(t=>t.object=null);gameState.resourceSpawnRemainders={grass:0,stone:0};
            for(let i=0;i<25;i++) spawnResourceBatch('grass',2);gameState.tiles.filter(t=>t.object).length`);
        assert.equal(count, map.rows * 10);
        assert.equal(e.run('gameState.resourceSpawnRemainders.grass'), 0);
    }
});

test('mobile/tablet: oba obroty blokują duże mapy; komputer i aktywna mapa pozostają stabilne', () => {
    for (const userAgent of ['Mozilla Android', 'Mozilla iPhone', 'Mozilla iPad', 'Mozilla Macintosh']) {
        for (const [innerWidth, innerHeight] of [[390,844],[844,390],[1024,1366],[1366,1024]]) {
            const game = createGame({ farmwarsMapId: 'gigantic' }, { userAgent, maxTouchPoints: 5, innerWidth, innerHeight });
            assert.equal(game.run('activeMapId'), 'normal');
            assert.equal(game.run("selectMapSize('large')"), false);
            assert.equal(game.document.getElementById('mapMobileNotice').hidden, false);
        }
    }
    const game = createGame({}, { innerWidth: 700 });
    assert.equal(game.run("selectMapSize('gigantic')"), true);
    assert.equal(game.document.getElementById('gameGrid').children.length, 200);
    game.start();
    assert.equal(game.run("selectMapSize('normal')"), false);
    game.run('window.innerWidth=320;window.innerHeight=640;updateAppScale()');
    assert.equal(game.run('gameState.tiles.length'), 200);
    const saved = JSON.parse(game.run('JSON.stringify(exportGameState())'));
    game.run('setGamePaused(true)');
    game.run(`restoreGameView(${JSON.stringify(saved)})`);
    assert.equal(game.run('activeMapId'), 'gigantic');
    const hybrid = createGame({}, { userAgent:'Mozilla Windows', maxTouchPoints:10,
        matchMedia:query=>({matches:query.includes('any-pointer'),addEventListener(){}}) });
    assert.equal(hybrid.run("selectMapSize('gigantic')"),true);
    assert.equal(hybrid.document.getElementById('mapMobileNotice').hidden,true);
});

test('stary zapis 5×10 bez metadanych nadal się odtwarza; rankingi są rozdzielone', async () => {
    const game = createGame();
    game.start();
    const saved = JSON.parse(game.run('JSON.stringify(exportGameState())'));
    delete saved.state.mapId; delete saved.state.mapRows; delete saved.state.mapColumns; delete saved.state.resourceSpawnRemainders;
    game.run(`restoreGameView(${JSON.stringify(saved)})`);
    assert.equal(game.run('activeMapId'), 'normal');
    game.run("rankingRepository.getHistory=async()=>[{playerId:'x',totalScore:10},{playerId:'x',mapId:'large',totalScore:500}]");
    assert.equal((await game.run("rankingRepository.getLeaderboard('normal')"))[0].totalScore, 10);
    assert.equal((await game.run("rankingRepository.getLeaderboard('large')"))[0].totalScore, 500);
});

test('checkpoint każdej mapy zachowuje falę, RNG, zasoby i punktację po wznowieniu', () => {
    for (const map of mapDefinitions) {
        const original = createEngine(42,3,'snapshot',map.id);
        original.run("handleInvasionStart();advanceGameTo(15000)");
        const saved = JSON.parse(original.run('JSON.stringify(exportGameState())'));
        const resumed = createEngine(123,1,'other');
        resumed.context.saved = saved;
        resumed.run('restoreGameState(saved, saved.score.activeTimeMs)');
        original.run('advanceGameTo(20000)');
        resumed.run('advanceGameTo(20000)');
        const a = JSON.parse(original.run('JSON.stringify(exportGameState())'));
        const b = JSON.parse(resumed.run('JSON.stringify(exportGameState())'));
        assert.deepEqual(a.state,b.state,map.id);
        assert.deepEqual(a.timers,b.timers);
        assert.deepEqual(a.score.points,b.score.points);
        assert.equal(a.randomState,b.randomState);
    }
});

test('stara wersja reguł jest zgodna wyłącznie z Normalną; błędny snapshot nie zmienia mapy', () => {
    const e = createLegacyEngine(42,3);
    const summary = JSON.parse(e.run('advanceGameTo(600000);JSON.stringify(getScoreSummary())'));
    const run = { seed:42, initial_speed:3, client_run_id:'legacy',
        rules_version:'f0b6f7d7ddd242dba3afdc4b38bc19c3cada813e11df6055b5c7f75f2664c507', created_at:new Date(Date.now()-86400000) };
    assert.equal(replayResult(run,{events:[],endMs:summary.activeTimeSeconds*1000}).totalScore,summary.totalScore);
    assert.throws(()=>replayResult({...run,map_id:'large'},{events:[],endMs:0}),/Reguły/);
    const game=createGame();
    game.run("selectMapSize('gigantic')");
    assert.throws(()=>game.run("const invalid=exportGameState();invalid.state.mapRows=999;restoreGameState(invalid)"));
    assert.equal(game.run('activeMapId'),'gigantic');
});

test('zmiana mapy jest zablokowana także podczas oczekiwania na rejestrację online', async () => {
    let release;
    const gate=new Promise(resolve=>{release=resolve;});
    const game=createGame({}, {location:new URL('https://game.test/'), fetch:async(url,options)=> {
        if(url.searchParams.get('action')==='session') return {ok:true,json:async()=>({csrf:'token'})};
        const input=JSON.parse(options.body);
        await gate;
        return {ok:true,json:async()=>({runId:'a'.repeat(32),seed:42,gameSpeed:input.gameSpeed,mapId:input.mapId})};
    }});
    assert.equal(game.run("selectMapSize('large')"),true);
    const pending=game.run('handleStartButton()');
    assert.equal(game.run("selectMapSize('gigantic')"),false);
    release(); await pending;
    assert.equal(game.run('activeMapId'),'large');
    assert.equal(game.run('gameState.gameStarted'),true);
});
