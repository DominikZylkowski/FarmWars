import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { probeRuntime } from './optimization-probe.mjs';
import { createEngine, replayResult } from '../netlify/server/engine.mjs';
const require = createRequire(import.meta.url);
const { createGame } = require('./game-harness.cjs');
const { legacySource, createLegacyEngine } = require('./legacy-combat-source.cjs');
const source = ['config.js', 'runtime.js', 'score.js', 'game_model.js', 'war_logic.js'].map(file => readFileSync(`js/${file}`, 'utf8')).join('\n');

test('optymalizacja: identyczny pełny stan sprzed zmiany na 5 mapach × 10 prędkościach', () => {
    const baseline = JSON.parse(readFileSync('tests/fixtures/optimization-baseline.json', 'utf8'));
    for (const row of baseline.rows) assert.deepEqual(probeRuntime(legacySource + '\nGAME_CONFIG.enemySpeedIncreasePerRound = 0;', row.mapId, row.speed), row.hashes, `${row.mapId} ${row.speed}`);
});

test('cache widoków: obrażenia, miganie, ulepszenie, zasoby i wymiana obiektu', () => {
    const game = createGame(); game.start();
    game.run(`gameState.tiles[0].object = createBoardObject('cannon', {level:1,hp:10,lastShot:0}); renderGameState();`);
    const element = game.run('tileViews[0].object');
    game.run('renderGameState();');
    assert.equal(game.run('tileViews[0].object'), element);
    game.run('gameState.tiles[0].object.hp=5;gameState.tiles[0].object.lastDamagedAt=simulatedUntil;renderGameState();');
    assert.equal(game.run('tileViews[0].healthBar.firstChild.style.width'), '50%');
    assert.equal(game.run('tileViews[0].element.style.opacity'), '0.7');
    game.run('simulatedUntil+=110;renderGameState();');
    assert.equal(game.run('tileViews[0].element.style.opacity'), '');
    game.run('gameState.stoneCount=1000;gameState.tiles[0].object.level=2;renderGameState();');
    assert.equal(game.run('tileViews[0].levelBadge.textContent'), 'Poz. 2');
    assert.ok(game.run('Boolean(tileViews[0].upgradeHint)'));
    game.run('gameState.tiles[0].object=null;renderGameState();');
    assert.equal(game.run('tileViews[0].object'), null);
});

test('pula DOM pocisków: ponowne użycie, brak starej średnicy i poprawna geometria po resize', () => {
    const browser = { tileWidth: 100 }; const game = createGame({}, browser); game.start();
    game.run('fireCannon(gameState.tiles[0]);renderGameState();');
    const element = game.run('projectileViews.values().next().value');
    game.run('clearProjectiles();renderGameState();fireCannon(gameState.tiles[1]);delete gameState.activeProjectiles[0].diameter;renderGameState();');
    assert.equal(game.run('projectileViews.values().next().value'), element);
    assert.equal(element.style.width, '');
    browser.tileWidth = 48;
    game.run('renderGameState();');
    assert.equal(game.run('projectileViews.size'), 1);
    assert.equal(game.run('projectileViewPool.length'), 0);
});

test('znany hash sprzed optymalizacji działa na wszystkich mapach; nieznany pozostaje odrzucony', () => {
    for (const mapId of ['normal', 'large', 'veryLarge', 'huge', 'gigantic']) {
        const engine = createLegacyEngine(42, 3, 'compatible', mapId);
        const summary = JSON.parse(engine.run('advanceGameTo(600000); JSON.stringify(getScoreSummary())'));
        const run = { seed: 42, initial_speed: 3, client_run_id: 'compatible', map_id: mapId,
            rules_version: '51fdb5052d3656230b00f9d350950a3387ef1aae2aef5e3ac2e8de4b644d1e40', created_at: new Date(Date.now() - 86400000) };
        const replay = { events: [], endMs: summary.activeTimeSeconds * 1000 };
        assert.equal(replayResult(run, replay).totalScore, summary.totalScore);
        assert.throws(() => replayResult({ ...run, rules_version: '0'.repeat(64) }, replay), { code: 'RULES_CHANGED' });
    }
});
