const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createGame } = require('./game-harness.cjs');

const scripts = ['config.js', 'score.js', 'runtime.js', 'game_model.js', 'war_logic.js'].map(file =>
    fs.readFileSync(path.join(__dirname, '../js', file), 'utf8')
);

function engine() {
    const context = vm.createContext({});
    const run = code => vm.runInContext(code, context);
    for (const script of scripts) run(script);
    run(`const initializeLegacyModel = initializeGameModel;
        initializeGameModel = (seed, epoch, preferences = {}) => initializeLegacyModel(seed, epoch, {balanceVersion:2,...preferences});`);
    run('GAME_CONFIG.baseGameSpeed = 1; resetScore();');
    return {
        run,
        save: () => JSON.parse(run('JSON.stringify(exportGameState())')),
        restore: (state, now) => run(`restoreGameState(${JSON.stringify(state)}, ${now})`)
    };
}

const start = `initializeGameModel(123456, 1700000000000, {balanceVersion:2});
    gameState.gameStarted = true; startScore('replay-test'); setSimulationPaused(false, 0);`;

test('wersja Netlify nie rezerwuje pustego pasa na żadnym urządzeniu', () => {
    for (const hostname of ['fabulous-medovik-44941b.netlify.app', 'deploy-preview-5--farmwars.netlify.app', 'localhost', 'farmwars.example']) {
        for (const mobile of [false, true]) {
            const game = createGame({}, { location: { hostname, protocol: 'file:' }, matchMedia: () => ({ matches: mobile }) });
            assert.equal(game.document.body.classList.contains('hosting-overlay-space'), false);
        }
    }
});

test('obrót do poziomu pokazuje ekran wejścia, pełny ekran uruchamia dopiero dotknięcie', async () => {
    const game = createGame({}, { innerWidth: 390, innerHeight: 844, matchMedia: () => ({ matches: true }) });
    game.document.documentElement = new game.Element('html');
    let attempts = 0;
    game.document.documentElement.requestFullscreen = async () => { attempts++; throw new Error('activation required'); };
    game.run('window.innerWidth = 844; window.innerHeight = 390; syncDeviceLayout()');
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(attempts, 0);
    assert.equal(game.document.getElementById('fullscreenPrompt').hidden, false);
    assert.equal(game.document.getElementById('mobileLaunch').hidden, false);
    assert.equal(game.document.getElementById('appScale').inert, true);
    await game.document.getElementById('fullscreenPrompt').onclick();
    assert.equal(attempts, 1);
    assert.match(game.document.getElementById('mobileLaunchStatus').textContent, /ponownie/);
    game.run('syncDeviceLayout()');
    assert.equal(attempts, 1);
    game.document.documentElement.requestFullscreen = async () => {
        attempts++;
        game.document.fullscreenElement = game.document.documentElement;
    };
    await game.document.getElementById('fullscreenPrompt').onclick();
    assert.equal(attempts, 2);
    assert.equal(game.document.getElementById('fullscreenPrompt').hidden, true);
    assert.equal(game.document.getElementById('mobileLaunch').hidden, true);
    assert.equal(game.document.getElementById('appScale').inert, false);
    game.document.fullscreenElement = null;
    game.run('syncDeviceLayout()');
    assert.equal(game.document.getElementById('mobileLaunch').hidden, false);
});

test('pełny ekran obsługuje wejście, wyjście i odmowę bez zatrzymania gry', async () => {
    const game = createGame();
    game.document.documentElement = new game.Element('html');
    game.document.documentElement.requestFullscreen = async () => {
        game.document.fullscreenElement = game.document.documentElement;
    };
    game.document.exitFullscreen = async () => { game.document.fullscreenElement = null; };
    await game.run('toggleFullscreen()');
    assert.equal(game.document.getElementById('fullscreenButton').getAttribute('aria-pressed'), 'true');
    await game.run('toggleFullscreen()');
    assert.equal(game.document.getElementById('fullscreenButton').getAttribute('aria-pressed'), 'false');
    game.document.documentElement.requestFullscreen = async () => { throw new Error('denied'); };
    await game.run('toggleFullscreen()');
    assert.match(game.document.getElementById('fullscreenStatus').textContent, /Nie udało/);
    game.document.documentElement.requestFullscreen = undefined;
    game.run('syncFullscreenButton()');
    assert.equal(game.document.getElementById('fullscreenButton').hidden, true);
});

test('starszy zapis z małego ekranu zachowuje pozycję i przywraca wspólną prędkość robaków', () => {
    const game = engine();
    game.run(start);
    game.run(`gameState.tiles.forEach(tile => { tile.object = null; });
        gameState.isInvasionActive = true; spawnEnemy(0, 'normal'); spawnEnemy(1, 'boss');
        gameState.geometry = { tileWidth: 48, columnPitch: 48, projectileLimit: 480 };
        gameState.activeEnemies.forEach(enemy => { enemy.offsetX = 12; });`);
    const snapshot = game.save();
    game.restore(snapshot, 0);
    assert.equal(game.run('gameState.activeEnemies[0].offsetX'), 25);
    assert.equal(game.run('gameState.geometry.projectileLimit'), 1000);
    assert.equal(snapshot.state.geometry.tileWidth, 48);
    game.run('advanceGameTo(1000)');
    assert.ok(Math.abs(game.run('gameState.activeEnemies[0].offsetX') - 66.25) < 0.00001);
    assert.ok(Math.abs(game.run('gameState.activeEnemies[1].offsetX') - 58.75) < 0.00001);
});

test('pierwsze przygotowania pozwalają kupić i wyhodować sadzonkę nawet przy minimalnym plonie trawy', () => {
    const { run } = engine();
    run('GAME_CONFIG.freeLocalPurchases = false; gameRandom = () => 0;');
    run(start);
    const collectGrass = 'gameState.tiles.filter(tile => tile.object?.type === \'grass\').forEach(tile => collectResource(tile.id));';
    run(collectGrass);
    assert.equal(run('canAfford(\'seedling\')'), false);
    for (let time = 10000; time <= 70000; time += 10000) {
        run(`advanceGameTo(${time});`);
        run(collectGrass);
    }
    assert.equal(run('gameState.seedCount'), 20);
    run('const seedlingPlot = gameState.tiles.find(tile => !tile.object);');
    assert.equal(run('placeItem(seedlingPlot.id, \'seedling\')'), true);
    assert.equal(run('gameState.seedCount'), 0);
    run('advanceGameTo(85000);');
    assert.equal(run('seedlingPlot.object.type'), 'tree');
    assert.equal(run('gameState.isInvasionActive'), false);
});

test('początkowe złoża, kolejne spawny i limit pierwszego kamienia są zgodne z konfiguracją', () => {
    for (const seed of [1, 2, 3, 7, 42, 99, 123, 456, 2026, 123456]) {
        const { run } = engine();
        run(`initializeGameModel(${seed}, 1700000000000);
            gameState.gameStarted = true; startScore('opening'); setSimulationPaused(false, 0);`);
        assert.equal(run('gameState.tiles.length'), 50);
        assert.equal(run('gameState.tiles.filter(tile => tile.object?.type === \'grass\').length'), 6);
        assert.equal(run('gameState.tiles.filter(tile => tile.object?.type === \'stone\').length'), 11);
        assert.equal(run('gameState.tiles.filter(tile => tile.object?.type === \'grass\').every(tile => [1, 2, 3].includes(tile.object.size))'), true);
        run(`let grassDeposits = 0; let stoneDeposits = 0;
            function collectOpening() {
                for (const tile of gameState.tiles) {
                    if (tile.object?.type === 'grass') { grassDeposits++; collectResource(tile.id); }
                    if (tile.object?.type === 'stone') { stoneDeposits++; collectResource(tile.id); }
                }
            }
            collectOpening();`);
        for (let time = 10000; time < 120000; time += 10000) {
            run(`advanceGameTo(${time}); collectOpening();`);
        }
        assert.equal(run('grassDeposits'), 28);
        assert.equal(run('stoneDeposits'), 15);
        assert.ok(run('gameState.stoneCount') <= 28);
        assert.ok(run('gameState.seedCount') >= 28);
        assert.equal(run('gameState.isInvasionActive'), false);
        run('advanceGameTo(120000);');
        assert.equal(run('gameState.isInvasionActive'), true);
    }
});

test('armata ulepsza się do poziomu 5, zapisuje poziom i przypisuje pociskowi obrażenia oraz wylot', () => {
    const game = createGame();
    game.start();
    game.run(`const cannonTile = gameState.tiles.find(tile => !tile.object);
        gameState.woodCount = shopItems.cannon.wood;
        gameState.stoneCount = shopItems.cannon.stone;
        placeItem(cannonTile.id, 'cannon'); renderGameState();`);
    assert.equal(game.run('upgradeBuilding(cannonTile.id, cannonTile.object.id)'), false);
    game.run('gameState.stoneCount = 500');
    for (let level = 1; level <= 5; level++) {
        if (level > 1) assert.equal(game.run('upgradeBuilding(cannonTile.id, cannonTile.object.id)'), true);
        game.run('renderGameState(); fireCannon(cannonTile); renderGameState();');
        assert.equal(game.run('cannonTile.object.level'), level);
        assert.equal(game.run('tileViews[cannonTile.id].object.style.backgroundImage'),
            `url('assets/images/cannon_lvl_${level}.webp')`);
        assert.equal(game.run('inspectBuilding(cannonTile.id)'), true);
        assert.match(game.document.getElementById('buildingUpgradeProduction').textContent, /Obrażenia:/);
        assert.equal(game.run('gameState.activeProjectiles.at(-1).damage'), [3, 4, 5, 6, 8][level - 1]);
        assert.equal(game.run('gameState.activeProjectiles.at(-1).originX'), game.run(`cannonMuzzles[${level - 1}].x`));
        assert.equal(game.run('gameState.activeProjectiles.at(-1).originY'), game.run(`cannonMuzzles[${level - 1}].y`));
    }
    assert.equal(game.run('gameState.stoneCount'), 0);
    assert.equal(game.run('upgradeBuilding(cannonTile.id, cannonTile.object.id)'), false);
    assert.equal(game.document.getElementById('upgradeBuildingButton').disabled, true);
    game.run('const cannonSnapshot = exportGameState();');
    game.run('restoreGameState(cannonSnapshot, performance.now())');
    assert.equal(game.run('gameState.tiles[cannonTile.id].object.level'), 5);
    assert.equal(game.run('gameState.activeProjectiles[0].damage'), 3);
    assert.equal(game.run('gameState.activeProjectiles.at(-1).damage'), 8);
});

test('trafienia armat wszystkich poziomów odbierają właściwe HP', () => {
    for (let level = 1; level <= 5; level++) {
        const { run } = engine();
        run(start);
        run(`gameState.tiles.forEach(tile => { tile.object = null; });
            gameState.isInvasionActive = true; gameState.totalEnemiesInWave = 2;
            const tile = gameState.tiles[8];
            tile.object = createBoardObject('cannon', { level: ${level}, hp: 10, lastShot: 0 });
            spawnEnemy(0, 'normal'); fireCannon(tile);
            const shot = gameState.activeProjectiles[0];
            shot.xOffset = (9.5 - 8 - shot.originX) * gameState.geometry.columnPitch;
            updateProjectiles(0);`);
        assert.equal(run('gameState.activeEnemies[0].hp'), 10 - [3, 4, 5, 6, 8][level - 1]);
        assert.equal(run('gameState.activeProjectiles.length'), 0);
    }
});

test('silnik bez DOM zbiera zasoby, sprawdza ceny i nalicza drewno po wyrośnięciu sadzonki', () => {
    const { run, save } = engine();
    run('GAME_CONFIG.freeLocalPurchases = false');
    run(start);
    const initial = save();
    assert.equal(initial.state.tiles.filter(tile => tile.object?.type === 'grass').length, 6);
    assert.equal(initial.state.tiles.filter(tile => tile.object?.type === 'stone').length, 11);
    run(`const grass = gameState.tiles.find(tile => tile.object?.type === 'grass');
        const size = grass.object.size;`);
    assert.equal(run(`applyGameAction({ type: 'place', item: 'seedling', tileId: grass.id })`), false);
    assert.equal(run(`applyGameAction({ type: 'collect', tileId: grass.id })`), true);
    assert.equal(run('gameState.seedCount'), run('size'));
    assert.equal(run(`applyGameAction({ type: 'collect', tileId: grass.id })`), false);
    assert.equal(run(`applyGameAction({ type: 'place', item: 'seedling', tileId: grass.id })`), false);
    run('gameState.seedCount = shopItems.seedling.seeds');
    assert.equal(run(`applyGameAction({ type: 'place', item: 'seedling', tileId: grass.id })`), true);
    assert.equal(run(`applyGameAction({ type: 'place', item: 'seedling', tileId: grass.id })`), false);
    assert.equal(run('gameState.seedCount'), 0);
    const id = run('grass.object.id');
    run('advanceGameTo(14990);');
    assert.equal(run('grass.object.type'), 'seedling');
    run('advanceGameTo(15000);');
    assert.equal(run('grass.object.type'), 'tree');
    assert.equal(run('grass.object.id'), id);
    assert.equal(run('collectResource(grass.id)'), false);
    run('advanceGameTo(29990)');
    assert.equal(run('gameState.woodCount'), 0);
    run('advanceGameTo(30000)');
    assert.equal(run('gameState.woodCount'), 6);
    run('grass.object.level = 5; advanceGameTo(45000)');
    assert.equal(run('gameState.woodCount'), 21);
    assert.equal(save().score.points.resources, 12);
});

test('ulepszanie producentów pobiera odpowiedni surowiec i zwiększa następną wypłatę', () => {
    const { run, save, restore } = engine();
    run('GAME_CONFIG.freeLocalPurchases = false');
    run(start);
    run(`const [tree, quarry] = gameState.tiles.filter(tile => !tile.object);
        tree.object = createBoardObject('seedling');
        growToTree(tree, 0);
        gameState.stoneCount = shopItems.quarry.stone;
        gameState.woodCount = shopItems.quarry.wood;
        placeItem(quarry.id, 'quarry');`);
    assert.equal(run("applyGameAction({ type: 'upgrade', tileId: tree.id, objectId: tree.object.id })"), false);
    assert.equal(run("applyGameAction({ type: 'upgrade', tileId: quarry.id, objectId: quarry.object.id })"), false);
    run('gameState.woodCount = 250; gameState.stoneCount = 25; gameState.seedCount = 40;');
    assert.equal(run('upgradeBuilding(tree.id, quarry.object.id)'), false);
    assert.equal(run('upgradeBuilding(quarry.id, quarry.object.id)'), true);
    for (let level = 2; level <= 5; level++) {
        assert.equal(run('upgradeBuilding(tree.id, tree.object.id)'), true);
        assert.equal(run('tree.object.level'), level);
    }
    assert.equal(run('upgradeBuilding(tree.id, tree.object.id)'), false);
    assert.equal(run('gameState.woodCount + gameState.stoneCount'), 0);
    restore(save(), 0);
    run('advanceGameTo(14990);');
    assert.equal(run('gameState.woodCount + gameState.stoneCount'), 0);
    run('advanceGameTo(15000);');
    assert.equal(run('gameState.woodCount'), 15);
    assert.equal(run('gameState.stoneCount'), 11);
});

test('ulepszenie drzewa pobiera drewno i nasiona razem, a brak jednego zasobu blokuje całą operację', () => {
    const game = createGame();
    game.start();
    game.run(`const upgradedTree = gameState.tiles.find(tile => !tile.object);
        upgradedTree.object = createBoardObject('seedling');
        growToTree(upgradedTree, getGameTime());
        gameState.woodCount = 250; gameState.seedCount = 3;
        renderGameState(); inspectBuilding(upgradedTree.id);`);
    const button = game.document.getElementById('upgradeBuildingButton');
    assert.match(button.textContent, /25 drewna \+ 4 nasion/);
    assert.equal(button.disabled, true);
    assert.equal(game.run('upgradeBuilding(upgradedTree.id, upgradedTree.object.id)'), false);
    assert.equal(game.run('gameState.woodCount'), 250);
    assert.equal(game.run('gameState.seedCount'), 3);
    game.run('gameState.woodCount = 24; gameState.seedCount = 40;');
    assert.equal(game.run('upgradeBuilding(upgradedTree.id, upgradedTree.object.id)'), false);
    assert.equal(game.run('gameState.seedCount'), 40);
    game.run('gameState.woodCount = 250; updateBuildingUpgrade();');
    assert.equal(button.disabled, false);
    for (let level = 2; level <= 5; level++) {
        assert.equal(game.run('upgradeBuilding(upgradedTree.id, upgradedTree.object.id)'), true);
        game.run('renderGameState();');
        assert.equal(game.run('upgradedTree.object.level'), level);
        assert.equal(game.run('tileViews[upgradedTree.id].object.style.backgroundImage'),
            `url('assets/images/tree_lvl_${level}.webp')`);
    }
    assert.equal(game.run('gameState.woodCount + gameState.seedCount'), 0);
    assert.equal(button.disabled, true);
    assert.equal(game.run('upgradeBuilding(upgradedTree.id, upgradedTree.object.id)'), false);
    game.run('const treeUpgradeSave = exportGameState(); restoreGameState(treeUpgradeSave, performance.now());');
    assert.equal(game.run('gameState.tiles[upgradedTree.id].object.level'), 5);
    assert.equal(game.run('gameState.seedCount'), 0);
});

test('darmowy tryb nadal pomija oba koszty ulepszania drzew', () => {
    const { run } = engine();
    run(start);
    run(`GAME_CONFIG.freeLocalPurchases = true;
        const freeTree = gameState.tiles.find(tile => !tile.object);
        placeItem(freeTree.id, 'seedling'); growToTree(freeTree, 0);`);
    for (let level = 2; level <= 5; level++) assert.equal(run('upgradeBuilding(freeTree.id, freeTree.object.id)'), true);
    assert.equal(run('gameState.woodCount + gameState.seedCount'), 0);
});

test('naprawa kosztuje ćwierć ceny i przywraca połowę maksymalnego życia', () => {
    const { run } = engine();
    run(start);
    run(`const [fence, wall] = gameState.tiles.filter(tile => !tile.object);
        fence.object = createBoardObject('woodFence', { hp: 2 });
        wall.object = createBoardObject('stoneWall', { hp: 5 });
        gameState.woodCount = 24;
        gameState.stoneCount = 60;`);
    assert.equal(run('repairBuilding(fence.id, fence.object.id)'), false);
    assert.equal(run("gameState.woodCount = 25; applyGameAction({ type: 'repair', tileId: fence.id, objectId: fence.object.id })"), true);
    assert.equal(run('fence.object.hp'), 6);
    assert.equal(run('gameState.woodCount'), 0);
    assert.equal(run('repairBuilding(wall.id, wall.object.id)'), true);
    assert.equal(run('wall.object.hp'), 17.5);
    assert.equal(run('repairBuilding(wall.id, wall.object.id)'), true);
    assert.equal(run('wall.object.hp'), 25);
    assert.equal(run('repairBuilding(wall.id, wall.object.id)'), false);
    assert.equal(run('gameState.stoneCount'), 0);
});

test('geometria logiczna odpowiada dawnemu testowi prostokątów i progowi kontaktu', () => {
    const { run } = engine();
    run(start);
    for (const width of [48, 100, 135]) {
        run(`gameState.geometry.tileWidth = ${width}; gameState.activeEnemies = [];
            gameState.tiles.forEach(tile => { tile.object = null; });
            gameState.isInvasionActive = true; spawnEnemy(0, 'normal');`);
        const boundary = width - Math.min(55, width / 2);
        for (const [offset, column] of [[boundary - 0.01, 9], [boundary + 0.01, 8]]) {
            run(`gameState.activeEnemies[0].offsetX = ${offset}; updateGameLoop(0);`);
            assert.equal(run('gameState.activeEnemies[0].currentCol'), column);
        }
        for (const type of ['normal', 'boss']) {
            for (const offset of [0, 10, 28, 30, 45, 91, 140, 200]) {
                const enemyWidth = type === 'boss' ? 160 : 120;
                const center = 9.5 * width - 3;
                const rotatedHalfWidth = 22.5 * Math.SQRT2 *
                    Math.cos((offset * 2 % 90 - 45) * Math.PI / 180);
                const bullet = 8.5 * width + offset;
                const expected = bullet + rotatedHalfWidth >= center - enemyWidth / 2 + 20 &&
                    bullet - rotatedHalfWidth <= center + enemyWidth / 2;
                assert.equal(run(`projectileHitsEnemy({ column: 8, xOffset: ${offset} },
                    { type: '${type}', offsetX: 3 }, ${width})`), expected);
            }
        }
    }
});

test('migawka odtwarza generator, wzrost, kolejkę fali, trwający atak, pocisk i punktację', () => {
    const original = engine();
    original.run(start);
    original.run(`gameState.tiles.forEach(tile => { tile.object = null; });
        gameState.seedCount = shopItems.seedling.seeds; gameState.woodCount = shopItems.woodFence.wood;
        placeItem(2, 'seedling'); placeItem(9, 'woodFence');
        handleInvasionStart(); spawnEnemy(0, 'normal'); advanceGameTo(500);
        fireCannon(gameState.tiles[0]); advanceGameTo(755); setSimulationPaused(true, 755);
        changeGameSpeed(2, 755);`);
    const saved = original.save();
    assert.equal(saved.state.activeEnemies.length, 1);
    assert.equal(saved.state.activeProjectiles.length, 1);
    assert.ok(saved.timers.some(([, task]) => task.type === 'attack'));
    assert.ok(saved.timers.some(([, task]) => task.type === 'wave'));
    assert.equal(saved.state.tiles[2].object.type, 'seedling');
    const restored = engine();
    restored.restore(saved, 0);
    assert.deepEqual(restored.save(), saved);
    assert.throws(() => restored.restore({ ...saved, version: 2 }, 0), /wersja zapisu/);
    const invalid = JSON.parse(JSON.stringify(saved));
    invalid.timers.find(([, task]) => task.type === 'attack')[1].data.tileId = 500;
    assert.throws(() => restored.restore(invalid, 0), /Nieprawidłowy zapis/);
    assert.deepEqual(restored.save(), saved, 'odrzucenie zapisu nie zmienia stanu');
    original.run('setSimulationPaused(false, 755); advanceGameTo(8755);');
    restored.run('setSimulationPaused(false, 0);');
    for (let now = 32; now <= 8000; now += 32) restored.run(`advanceGameTo(${now});`);
    assert.deepEqual(restored.save(), original.save());

    const active = engine();
    active.restore(original.save(), 0);
    active.run('advanceGameTo(1000);');
    original.run('advanceGameTo(9755);');
    assert.deepEqual(active.save(), original.save());
});

test('wykrzyknik ulepszenia reaguje na wszystkie koszty, maksymalny poziom i usunięcie obiektu', () => {
    const game = createGame();
    game.start();
    for (const type of ['tree', 'quarry', 'cannon']) {
        game.run(`gameState.tiles[0].object = createBoardObject('${type}', { level: 1, hp: GAME_CONFIG.hpValues['${type}'] });
            gameState.woodCount = 0; gameState.stoneCount = 0; gameState.seedCount = 0;
            renderGameState();`);
        assert.equal(game.run('Boolean(tileViews[0].upgradeHint)'), false);
        game.run('gameState.woodCount = 1000; gameState.stoneCount = 1000; renderGameState();');
        assert.equal(game.run('Boolean(tileViews[0].upgradeHint)'), type !== 'tree');
        game.run('gameState.seedCount = 1000; renderGameState();');
        assert.equal(game.run('Boolean(tileViews[0].upgradeHint)'), true);
        game.run('upgradeBuilding(0, gameState.tiles[0].object.id); gameState.woodCount = 0; gameState.stoneCount = 0; renderGameState();');
        assert.equal(game.run('Boolean(tileViews[0].upgradeHint)'), false);
        game.run('gameState.tiles[0].object.level = 5; gameState.woodCount = 1000; gameState.stoneCount = 1000; renderGameState();');
        assert.equal(game.run('Boolean(tileViews[0].upgradeHint)'), false);
        game.run('gameState.tiles[0].object.level = 1; renderGameState(); gameState.tiles[0].object = null; renderGameState();');
        assert.equal(game.run('Boolean(tileViews[0].upgradeHint)'), false);
    }
});

test('projekcja DOM po przywróceniu pokazuje model, a dane wizualne nie sterują akcjami', () => {
    const game = createGame();
    game.start();
    game.run(`var resource = gameState.tiles.find(tile => tile.object?.type === 'grass');
        var checkpoint = exportGameState();
        var tileElement = tileViews[resource.id].element;
        tileElement.dataset.hp = '999';
        tileElement.dataset.size = '999';
        handleGridClick({ target: { closest: () => tileElement } });`);
    assert.equal(game.run('gameState.seedCount'), game.run('checkpoint.state.tiles[resource.id].object.size'));
    game.run('restoreGameView(checkpoint);');
    assert.equal(game.run('gameState.seedCount'), 0);
    assert.equal(game.run('tileViews[resource.id].object.classList.contains("game-tile__grass")'), true);
    assert.equal(game.frames.size, 1);
});

test('formularz końcowy przekazuje rejestr akcji i identyfikator partii', async () => {
    const calls = [];
    const responses = { session: { csrf: 'token' }, start: { runId: 'server-id', seed: 42, gameSpeed: 1.5 }, result: { saved: true },
        history: { results: [], nextOffset: null } };
    const game = createGame({ gameSpeed: '1.5' }, {
        location: new URL('http://localhost/farmwars/'),
        fetch: async (url, options) => {
            const action = url.searchParams.get('action');
            calls.push({ action, options });
            return { ok: true, json: async () => responses[action] };
        }
    });
    await game.run('handleStartButton()');
    game.run('finishTutorial()');
    game.advance(2000);
    game.run('gameOver(); renderGameState();');
    const form = game.document.getElementById('endScreen').querySelector('form');
    form.querySelector('input').value = 'Ogrodnik';
    await form.onsubmit({ preventDefault() {} });
    assert.equal(calls.filter(call => call.action === 'start').length, 1);
    const result = calls.find(call => call.action === 'result');
    assert.ok(result);
    assert.equal(result.options.headers['X-CSRF-Token'], 'token');
    assert.equal(game.summary().schemaVersion, 4);
    assert.equal(game.summary().points.time, 3);
    assert.deepEqual(JSON.parse(result.options.body), {
        runId: 'server-id', nickname: 'Ogrodnik', replay: { events: [], endMs: game.summary().activeTimeSeconds * 1000 }
    });
});

test('zmiana szerokości okna skaluje rysowanie wroga bez zmiany geometrii partii', () => {
    const browser = { tileWidth: 100 };
    const game = createGame({}, browser);
    game.start();
    game.run(`gameState.tiles.forEach(tile => { tile.object = null; });
        gameState.isInvasionActive = true; spawnEnemy(0, 'normal');
        gameState.activeEnemies[0].offsetX = 40;
        renderGameState();`);
    assert.match(game.run('enemyViews.values().next().value.style.transform'), /translateX\(-40px\)/);
    browser.tileWidth = 48;
    game.run('updateGameLoop(0); renderGameState();');
    assert.equal(game.run('gameState.geometry.tileWidth'), 100);
    assert.equal(game.run('gameState.activeEnemies[0].currentCol'), 9);
    assert.match(game.run('enemyViews.values().next().value.style.transform'), /translateX\(-19\.2px\)/);
    assert.ok(Math.abs(parseFloat(game.run('enemyViews.values().next().value.style.width')) - 57.6) < 0.00001);
});

test('start na małym i dużym ekranie zachowuje tę samą geometrię oraz proporcje walki', () => {
    for (const width of [25, 48, 100, 164]) {
        const browser = { tileWidth: width };
        const game = createGame({}, browser);
        game.start();
        game.run(`gameState.tiles.forEach(tile => { tile.object = null; });
            gameState.isInvasionActive = true; spawnEnemy(0, 'normal'); spawnEnemy(1, 'boss');
            fireCannon(gameState.tiles[0]); renderGameState();`);
        assert.equal(game.run('gameState.geometry.tileWidth'), 100);
        assert.equal(game.run('gameState.geometry.columnPitch'), 100);
        const drawnWidth = parseFloat(game.run('enemyViews.values().next().value.style.width'));
        assert.ok(Math.abs(drawnWidth - width * 1.2) < 0.00001);
        game.advance(1000);
        assert.ok(Math.abs(game.run('gameState.activeEnemies[0].offsetX') - 41.25) < 0.00001);
        assert.ok(Math.abs(game.run('gameState.activeEnemies[1].offsetX') - 33.75) < 0.00001);
    }
});


test('menu po zakończeniu odblokowuje wybór mapy i rozpoczyna nową partię', () => {
    for (const ending of ['gameOver', 'gameWin']) {
        const game = createGame();
        game.start();
        game.run(ending + '();renderGameState();');
        const button = game.document.getElementById('restartBtn');
        assert.equal(button.textContent, 'MENU GŁÓWNE');
        button.onclick();
        assert.equal(game.document.getElementById('endScreen'), null);
        assert.equal(game.document.getElementById('gameMenu').classList.contains('is-hidden'), false);
        assert.equal(game.run('gameState.gameStarted || gameState.gameEnded'), false);
        assert.equal(game.run('replaySession.ready'), false);
        assert.equal(game.storage.get('farmwarsGameV2'), '');
        assert.equal(game.run("selectMapSize('large')"), true);
        game.run("gameState.gameMode='endless';selectMapSize('large');");
        game.start();
        assert.equal(game.run('activeMapId'), 'large');
        assert.equal(game.run('gameState.gameMode'), 'endless');
        assert.equal(game.run('gameState.gameStarted'), true);
    }
});


test('naprawy maszyn: koszt według inwestycji, brak nadpłaty, zachowanie ulepszeń i zegarów', () => {
    for (const [type, costs] of [['cannon', [30, 43, 68, 105, 155]], ['quarry', [8, 14, 27, 45, 70]]]) {
        for (let level = 1; level <= 5; level++) {
            const { run } = engine();
            run(start);
            run("const tile = gameState.tiles.find(tile => !tile.object); tile.object = createBoardObject('" + type + "', { hp: 1, level: " + level + ", nextStoneAt: 15000, lastShotAt: 123 }); gameState.stoneCount = 1000;");
            assert.equal(run('getBuildingRepair(tile.object).cost'), costs[level - 1]);
            assert.equal(run('repairBuilding(tile.id, tile.object.id + 1)'), false);
            run('gameState.stoneCount = getBuildingRepair(tile.object).cost - 1;');
            assert.equal(run('repairBuilding(tile.id, tile.object.id)'), false);
            run('gameState.stoneCount++;');
            assert.equal(run("applyGameAction({type:'repair', tileId:tile.id, objectId:tile.object.id})"), true);
            assert.equal(run('gameState.stoneCount'), 0);
            assert.equal(run('tile.object.hp'), type === 'cannon' ? 6 : 13.5);
            assert.equal(run('tile.object.level'), level);
            assert.equal(run('tile.object.nextStoneAt'), 15000);
            assert.equal(run('tile.object.lastShotAt'), 123);
            run('tile.object.hp = GAME_CONFIG.hpValues[tile.object.type] - 1;');
            const partialCost = run('getBuildingRepair(tile.object).cost');
            assert.ok(partialCost < costs[level - 1]);
            run('gameState.stoneCount = getBuildingRepair(tile.object).cost;');
            assert.equal(run('repairBuilding(tile.id, tile.object.id)'), true);
            assert.equal(run('tile.object.hp'), type === 'cannon' ? 10 : 25);
            assert.equal(run('repairBuilding(tile.id, tile.object.id)'), false);
            run('tile.object.hp--; gameState.gamePaused = true; gameState.stoneCount = 1000;');
            assert.equal(run('repairBuilding(tile.id, tile.object.id)'), false);
            run('gameState.gamePaused = false; gameState.gameEnded = true;');
            assert.equal(run('repairBuilding(tile.id, tile.object.id)'), false);
        }
    }
});

test('panel maszyn ma osobną naprawę również na poziomie 5 i odświeża cenę', () => {
    const game = createGame(); game.start();
    game.run("const machine = gameState.tiles.find(tile => !tile.object); machine.object = createBoardObject('cannon', { hp: 9, level: 5 }); gameState.stoneCount = 30; inspectBuilding(machine.id);");
    const repair = game.document.getElementById('repairBuildingButton');
    const upgrade = game.document.getElementById('upgradeBuildingButton');
    assert.equal(repair.hidden, false);
    assert.equal(repair.disabled, true);
    assert.match(repair.textContent, /31 kamienia/);
    assert.equal(upgrade.disabled, true);
    game.run('gameState.stoneCount = 31; updateBuildingUpgrade();');
    assert.equal(repair.disabled, false);
    repair.onclick();
    assert.equal(game.run('machine.object.hp'), 10);
    assert.equal(game.run('machine.object.level'), 5);
    assert.equal(game.run('gameState.stoneCount'), 0);
    assert.equal(repair.disabled, true);
    assert.equal(repair.textContent, 'Pełne życie');
    game.run("const treeTile = gameState.tiles.find(tile => !tile.object); treeTile.object = createBoardObject('tree', {level:1}); inspectBuilding(treeTile.id);");
    assert.equal(repair.hidden, true);
});


test('jeż: pięć grafik i poziomów HP, koszty ulepszeń, naprawy oraz wznowienie', () => {
    const game = createGame(); game.start();
    game.run("const hedgehog = gameState.tiles.find(tile => !tile.object); gameState.stoneCount = 1000; placeItem(hedgehog.id, 'stoneWall'); inspectBuilding(hedgehog.id); renderGameState();");
    const expectedHp = [25, 40, 60, 85, 115];
    for (let level = 1; level <= 5; level++) {
        assert.equal(game.run('hedgehog.object.level'), level);
        assert.equal(game.run('getBuildingMaxHp(hedgehog.object)'), expectedHp[level - 1]);
        assert.match(game.run('tileViews[hedgehog.id].object.style.backgroundImage'), new RegExp('hedgehog_lvl_' + level + '.webp'));
        assert.equal(game.run('tileViews[hedgehog.id].levelBadge.textContent'), 'Poz. ' + level);
        assert.equal(game.document.getElementById('repairBuildingButton').hidden, false);
        if (level < 5) {
            const before = game.run('gameState.stoneCount');
            game.run('hedgehog.object.hp -= 3;');
            game.document.getElementById('upgradeBuildingButton').onclick();
            assert.equal(game.run('hedgehog.object.hp'), expectedHp[level] - 3);
            assert.equal(game.run('gameState.stoneCount'), before - [40,60,90,120][level - 1]);
            game.run('gameState.stoneCount = 1000; repairBuilding(hedgehog.id, hedgehog.object.id); renderGameState();');
        }
    }
    assert.equal(game.document.getElementById('upgradeBuildingButton').disabled, true);
    assert.equal(game.run('upgradeBuilding(hedgehog.id, hedgehog.object.id)'), false);
    game.run('hedgehog.object.hp = 1; gameState.stoneCount = 107; updateBuildingUpgrade();');
    assert.equal(game.document.getElementById('repairBuildingButton').disabled, true);
    game.run('gameState.stoneCount = 108; updateBuildingUpgrade();');
    game.document.getElementById('repairBuildingButton').onclick();
    assert.equal(game.run('hedgehog.object.hp'), 58.5);
    assert.equal(game.run('gameState.stoneCount'), 0);
    game.run('const hedgehogSave = exportGameState(); restoreGameView(hedgehogSave);');
    assert.equal(game.run('gameState.tiles[hedgehog.id].object.level'), 5);
    assert.equal(game.run('getBuildingMaxHp(gameState.tiles[hedgehog.id].object)'), 115);
    assert.equal(game.run('gameState.tiles[hedgehog.id].object.hp'), 58.5);
    assert.match(game.run('tileViews[hedgehog.id].object.style.backgroundImage'), /hedgehog_lvl_5/);
});


test('Escape i wyjście z pełnego ekranu pauzują raz niezależnie od kolejności zdarzeń', () => {
    for (const order of ['key-first', 'fullscreen-first']) {
        const game = createGame(); game.start();
        game.document.fullscreenElement = new game.Element('html');
        if (order === 'key-first') game.run("window.onkeydown({key:'Escape',repeat:false});");
        game.document.fullscreenElement = null;
        game.run('handleFullscreenChange();');
        if (order === 'fullscreen-first') game.run("window.onkeydown({key:'Escape',repeat:false});");
        assert.equal(game.run('gameState.gamePaused'), true);
        assert.equal(game.document.getElementById('gameMenu').classList.contains('is-hidden'), false);
        const before = game.summary().totalScore;
        game.advance(1000);
        assert.equal(game.summary().totalScore, before);
        game.run("window.onkeydown({key:'Escape',repeat:false});");
        assert.equal(game.run('gameState.gamePaused'), false);
    }
});

test('wejście w pełny ekran nie pauzuje gry ani nie wznawia istniejącej pauzy', () => {
    const game = createGame(); game.start();
    game.document.fullscreenElement = new game.Element('html');
    game.run('handleFullscreenChange();');
    assert.equal(game.run('gameState.gamePaused'), false);
    game.run('setGamePaused(true);handleFullscreenChange();');
    assert.equal(game.run('gameState.gamePaused'), true);
});


test('przechwycony Escape otwiera menu w pełnym ekranie, wyjście następuje przyciskiem', async () => {
    const game = createGame(); game.start();
    game.document.fullscreenElement = new game.Element('html');
    game.run("navigator.keyboard = { lock: async keys => { if (keys.join() !== 'Escape') throw new Error('wrong keys'); }, unlock: () => {} };");
    await game.run('handleFullscreenChange();');
    assert.equal(game.run('fullscreenEscapeCaptured'), true);
    game.run("window.onkeydown({key:'Escape',repeat:false});");
    assert.equal(game.run('gameState.gamePaused'), true);
    assert.equal(game.document.getElementById('gameMenu').classList.contains('is-hidden'), false);
    assert.ok(game.document.fullscreenElement);
    game.run("window.onkeydown({key:'Escape',repeat:false});");
    assert.equal(game.run('gameState.gamePaused'), false);
    game.document.exitFullscreen = async () => { game.document.fullscreenElement = null; };
    await game.document.getElementById('fullscreenButton').onclick();
    await game.run('handleFullscreenChange();');
    assert.equal(game.run('fullscreenEscapeCaptured'), false);
    assert.equal(game.run('gameState.gamePaused'), true);
});

test('odmowa przechwycenia Escape zachowuje bezpieczną pauzę po wyjściu', async () => {
    const game = createGame(); game.start();
    game.document.fullscreenElement = new game.Element('html');
    game.run("navigator.keyboard = { lock: async () => { throw new Error('denied'); }, unlock: () => {} };");
    await game.run('handleFullscreenChange();');
    assert.equal(game.run('fullscreenEscapeCaptured'), false);
    game.document.fullscreenElement = null;
    await game.run('handleFullscreenChange();');
    assert.equal(game.run('gameState.gamePaused'), true);
});


test('sklep i skróty wybierają tylko jedną sztukę, nieudane postawienie zachowuje wybór', () => {
    for (const viaKey of [false, true]) for (const [index, item] of ['cannon','seedling','woodFence','stoneWall','quarry'].entries()) {
        const game = createGame(); game.start();
        game.run('gameState.stoneCount = 5000; gameState.woodCount = 5000; gameState.seedCount = 5000; const emptyTiles = gameState.tiles.filter(tile => !tile.object).slice(0,2); const occupiedTile = gameState.tiles.find(tile => tile.object);');
        if (viaKey) game.run("window.onkeydown({key:'" + (index + 1) + "',repeat:false,preventDefault(){}});");
        else game.document.getElementById(item + 'Button').onclick();
        assert.equal(game.run('selectedItemToPlace'), item);
        game.run('handleGridClick({target:{closest:()=>tileViews[occupiedTile.id].element}});');
        assert.equal(game.run('selectedItemToPlace'), item);
        game.run('handleGridClick({target:{closest:()=>tileViews[emptyTiles[0].id].element}});');
        assert.equal(game.run('emptyTiles[0].object.type'), item);
        assert.equal(game.run('selectedItemToPlace'), null);
        assert.equal(game.document.getElementById(item + 'Button').getAttribute('aria-pressed'), 'false');
        game.run('handleGridClick({target:{closest:()=>tileViews[emptyTiles[1].id].element}});');
        assert.equal(game.run('emptyTiles[1].object'), null);
    }
});
