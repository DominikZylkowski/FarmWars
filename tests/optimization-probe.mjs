import vm from 'node:vm';
import { createHash } from 'node:crypto';

// Snapshoty obejmują kolejność encji/timerów, obrażenia, RNG, zegar i wynik.
export function probeRuntime(source, mapId, speed) {
    const context = vm.createContext({ window: { localStorage: { getItem: () => null } }, crypto: { randomUUID: () => 'probe' } });
    const run = code => vm.runInContext(code, context, { timeout: 10000 });
    run(source);
    run(`initializeGameModel(42, 0, { mapId: '${mapId}', gameSpeed: ${speed} });
        gameState.resourceBonusEnabled = false;
        gameState.gameStarted = true; startScore('probe'); setSimulationPaused(false, 0);
        gameTimers.clear(); gameState.level = 10; gameState.isInvasionActive = true;
        gameState.tiles.forEach((tile,i) => { tile.object = i % 7 === 0 ? null :
            createBoardObject('cannon', { level: i % 5 + 1, hp: 10000, lastShot: -1000 }); });
        for (let i = 0; i < GAME_CONFIG.rows * 12; i++) {
            spawnEnemy(i % GAME_CONFIG.rows, ENEMY_TYPES[i % 3]);
            const enemy = gameState.activeEnemies.at(-1);
            enemy.offsetX = (i % 5) * 75; enemy.hp = enemy.maxHp = 5 + i % 23;
        }
        gameState.totalEnemiesInWave = gameState.activeEnemies.length;
        scheduleGameTask('growth', 137, true);
        scheduleGameTask('grass', 111, true);
        const cancelled = scheduleGameTask('stone', 50, true); cancelGameTask(cancelled);`);
    const hashes = [];
    for (const time of [100, 500, 1500, 3000]) {
        run(`advanceGameTo(${time})`);
        // Wzorzec sprzed dodania stopniowania nie zawierał pola zgodności starych partii.
        const snapshot = run('JSON.stringify((()=>{const saved=exportGameState();delete saved.state.resourceBonusEnabled;delete saved.state.lawnmowerEnabled;delete saved.state.lawnmowerLevel;delete saved.state.lawnmowerRandomState;if(saved.state.enemySpeedIncreasePerRound===0)delete saved.state.enemySpeedIncreasePerRound;if(saved.state.gameMode==="standard")delete saved.state.gameMode;return saved;})())');
        hashes.push(createHash('sha256').update(snapshot).digest('hex'));
        // Odtworzenie nie zmienia czasu; wymusza odbudowę cache timerów i encji.
        if (time === 1500) run(`restoreGameState(exportGameState(), ${time})`);
    }
    return hashes;
}
