import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { replayResult, rulesVersion, endlessRulesVersion } from '../server/engine.mjs';
import { rulesVersion as oldVersion, endlessRulesVersion as oldEndlessVersion } from '../server/legacy/pre-mole-buff.mjs';
const { createGame } = createRequire(import.meta.url)('./game-harness.cjs');
const { simulateBalance } = createRequire(import.meta.url)('./balance-simulation.cjs');

test('nowa gra: 15 rund, więcej kamienia i potworów na każdej fali, szansa kreta 50–70%', () => {
    for (const mapId of ['normal', 'large', 'veryLarge', 'huge', 'gigantic']) {
        const game = createGame({}, { balanceVersion: 3 });
        game.run(`initializeGameModel(1,0,{mapId:'${mapId}'});`);
        assert.equal(game.run('gameState.standardRounds'), 15);
        assert.equal(game.run("gameState.tiles.filter(t=>t.object?.type==='stone').length"), game.run('Math.round(13*GAME_CONFIG.rows/5)'));
        assert.deepEqual(JSON.parse(game.run('JSON.stringify([1,2,3,4,5].map(getMoleAttackChance))')), [0.5, 0.55, 0.6, 0.65, 0.7]);
        for (let level = 1; level <= 15; level++) {
            const counts = JSON.parse(game.run(`gameState.level=${level};gameState.waveEnemyCountMultiplier=1;
                const old${level}=getWaveDefinition();gameState.waveEnemyCountMultiplier=1.15;
                JSON.stringify({old:old${level},current:getWaveDefinition()});`));
            assert.ok(counts.current.normal > counts.old.normal);
            assert.equal(counts.current.boss, counts.old.boss);
            assert.equal(counts.current.master, counts.old.master);
        }
        game.run('gameState.gameStarted=true;gameState.gamePaused=false;gameState.level=10;gameState.isInvasionActive=true;handleLevelComplete();');
        assert.equal(game.run('gameState.gameEnded'), false);
        assert.equal(game.run('gameState.level'), 11);
        assert.doesNotThrow(() => game.run('restoreGameView(exportGameState());'));
        game.run('gameState.level=15;gameState.isInvasionActive=true;handleLevelComplete();');
        assert.equal(game.run('gameState.gameEnded'), true);
    }
});

test('stary zapis zachowuje 10 rund, stare fale i szansę kreta; nowe pola nie są wybierane przez replay klienta', () => {
    const game = createGame({}, { balanceVersion: 3 });
    game.run(`const old=exportGameState();delete old.state.standardRounds;delete old.state.waveEnemyCountMultiplier;
        delete old.state.moleBaseAttackChance;restoreGameView(old);`);
    assert.equal(game.run('gameState.standardRounds'), 10);
    assert.equal(game.run('gameState.waveEnemyCountMultiplier'), 1);
    assert.equal(game.run('getMoleAttackChance(1)'), 0.35);
    assert.throws(() => game.run('const bad=exportGameState();bad.state.moleBaseAttackChance=1;restoreGameView(bad);'));
});

test('legalne strategie: bierność przegrywa, przygotowana obrona wygrywa 15 rund; nowe i archiwalne replay dają zgodne wyniki', () => {
    const rows = [];
    for (const settings of [
        { profile: 'bierny', stopActionsAfterWave: 0 },
        { profile: 'początkujący', strategy: 'mixed', clickInterval: 1000, collectionLimit: 1, mistakes: true },
        { profile: 'aktywny', strategy: 'mixed', lawnmowerUpgrades: true },
        { profile: 'obrona', strategy: 'swarm', cannonColumns: 4, lawnmowerUpgrades: true },
        { profile: 'archiwalny', strategy: 'mixed', lawnmowerUpgrades: true, previousRules: true },
        { profile: 'archiwalny-endless', strategy: 'swarm', cannonColumns: 4, gameMode: 'endless', playUntilMs: 1200000, previousRules: true }
    ]) {
        const { profile, ...options } = settings;
        const game = simulateBalance(1, { ...options, captureReplay: true });
        assert.ok(['won', 'lost'].includes(game.status));
        if (profile === 'bierny') assert.equal(game.status, 'lost');
        if (profile === 'obrona') { assert.equal(game.status, 'won'); assert.equal(game.end.wave, 15); }
        const version = options.previousRules ? options.gameMode === 'endless' ? oldEndlessVersion : oldVersion
            : options.gameMode === 'endless' ? endlessRulesVersion : rulesVersion;
        const verified = replayResult({ seed: 1, initial_speed: 1, client_run_id: 'balance', rules_version: version,
            map_id: 'normal', created_at: new Date(Date.now() - 86400000) }, game.replay);
        assert.equal(verified.totalScore, game.summary.totalScore, profile);
        assert.deepEqual(verified.points, game.summary.points);
        rows.push({ profile, status: game.status, level: game.end.wave, score: game.summary.totalScore,
            activeSeconds: game.summary.activeTimeSeconds, events: game.replay.events.length });
    }
    mkdirSync('reports/player-challenge', { recursive: true });
    writeFileSync('reports/player-challenge/strategies.json', JSON.stringify({ measuredAt: new Date().toISOString(), rows }, null, 2));
    console.log(JSON.stringify(rows));
});
