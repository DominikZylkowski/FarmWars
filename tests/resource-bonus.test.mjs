import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { replayResult } from '../server/engine.mjs';
const { createGame } = createRequire(import.meta.url)('./game-harness.cjs');
const { simulateBalance } = createRequire(import.meta.url)('./balance-simulation.cjs');

test('zapasy: pełne piątki osobno, raz na koniec wygranej i porażki, na każdej mapie i w obu trybach', async () => {
    for (const map of ['normal', 'large', 'veryLarge', 'huge', 'gigantic']) for (const mode of ['standard', 'endless']) {
        for (const ending of ['gameWin', 'gameOver']) {
            const game = createGame();
            game.run(`gameState.gameMode='${mode}';selectMapSize('${map}');`);
            game.start();
            game.run('gameState.seedCount=9;gameState.woodCount=14;gameState.stoneCount=4;gameState.isInvasionActive=true;handleLevelComplete();');
            assert.equal(game.summary().points.remaining, undefined);
            const before = game.summary().totalScore;
            game.run(`${ending}();`);
            const summary = game.summary();
            assert.equal(summary.points.remaining, 7);
            assert.equal(summary.totalScore, before + 7);
            assert.deepEqual(summary.remainingResources, { seeds: 9, wood: 14, stone: 4 });
            assert.equal(summary.schemaVersion, 4);
            game.run('finishScore("lost");finishScore("won");');
            assert.deepEqual(game.summary(), summary);
            await game.run("rankingRepository.saveResult('Zapasy',getScoreSummary())");
            assert.equal((await game.run('rankingRepository.getHistory()'))[0].points.remaining, 7);
            for (const mutation of ['summary.points.remaining++', 'summary.remainingResources.seeds=15',
                'summary.remainingResources.wood=-1', 'summary.remainingResources.stone=1.5', 'delete summary.remainingResources.stone']) {
                assert.throws(() => game.run(`var summary=getScoreSummary();${mutation};validateScoreSummary(summary);`));
            }
        }
    }
});

test('progi 0/4/5/9/10/14/15 i zachowanie ustawień punktacji w zapisie', () => {
    const game = createGame();
    for (const count of [0, 4, 5, 9, 10, 14, 15]) {
        assert.equal(game.run(`calculateRemainingResourceBonus({seeds:${count},wood:${count},stone:${count}})`), Math.floor(count / 5) * 6);
    }
    game.start();
    game.run('var snapshot=exportGameState();restoreGameState(snapshot,0);');
    assert.equal(game.run('gameState.resourceBonusEnabled'), true);
    game.run('delete snapshot.state.resourceBonusEnabled;restoreGameState(snapshot,0);gameOver();');
    assert.equal(game.summary().points.remaining, undefined);
    assert.equal(game.summary().schemaVersion, 3);
});

test('rozpoczęte wcześniej partie klasyczne i bez końca zachowują starą punktację na serwerze', () => {
    for (const [mode, version] of [['standard', '84a44419573dd09ff8a1efc7738607fb2cec28badc33084d962e53e5298a7600'],
        ['endless', 'eed3a8d2af82b3ef678e1707be4f046e63a0b771a9f4bd37ad279b8e3186d17c']]) {
        const full = simulateBalance(1, { legacy: true, captureReplay: true, gameMode: mode, resourceBonusEnabled: false });
        const summary = replayResult({ seed: 1, initial_speed: 1, client_run_id: 'legacy-stock', map_id: 'normal',
            rules_version: version, created_at: new Date(Date.now() - 86400000) }, full.replay);
        assert.equal(summary.totalScore, full.summary.totalScore);
        assert.deepEqual(summary.points, full.summary.points);
        assert.equal(summary.points.remaining, undefined);
    }
});


test('partie sprzed napraw maszyn zachowują bonus zapasów i dają się zapisać', () => {
    for (const [mode, version] of [['standard', '12c7435be858ab6c8ae4857bc3524b4747cd714aafdab185e8c3743f26835cdb'],
        ['endless', '6ed66c38eb8846bff47a8abd733da9890979f0b34b355a8480496b64cf2fb100']]) {
        const full = simulateBalance(1, { legacy: true, captureReplay: true, gameMode: mode, lawnmowerEnabled: false });
        const summary = replayResult({ seed: 1, initial_speed: 1, client_run_id: 'previous-repairs', map_id: 'normal',
            rules_version: version, created_at: new Date(Date.now() - 86400000) }, full.replay);
        assert.equal(summary.totalScore, full.summary.totalScore);
        assert.deepEqual(summary.points, full.summary.points);
    }
});
