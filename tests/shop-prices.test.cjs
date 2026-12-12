const test = require('node:test');
const assert = require('node:assert/strict');
const { createGame } = require('./game-harness.cjs');

test('ceny sklepu po wznowieniu każdej wersji partii odpowiadają pobranym surowcom; nowa gra odświeża cennik', () => {
    const game = createGame({}, { balanceVersion: 3 });
    for (const item of ['cannon', 'seedling', 'woodFence', 'stoneWall', 'quarry']) {
        const container = new game.Element('div');
        container.id = `${item}Costs`;
        game.document.body.appendChild(container);
    }
    game.run('renderShopCosts();');
    const displayed = item => Object.fromEntries(game.document.getElementById(`${item}Costs`).children
        .map(row => [row.dataset.resource, Number(row.children[1].textContent.slice(1))]));
    assert.deepEqual(displayed('cannon'), { wood: 40, stone: 80 });
    for (const version of [1, 2, 3]) {
        game.run(`initializeGameModel(1,0,{balanceVersion:${version}});
            gameState.gameStarted=true;startScore();setSimulationPaused(false,performance.now());
            restoreGameView(exportGameState());`);
        for (const item of ['cannon', 'seedling', 'woodFence', 'stoneWall', 'quarry']) {
            const price = JSON.parse(game.run(`JSON.stringify(getShopCost('${item}'))`));
            assert.deepEqual(displayed(item), price, `wersja ${version}: ${item}`);
            const spent = JSON.parse(game.run(`gameState.seedCount=gameState.woodCount=gameState.stoneCount=1000;
                placeItem(gameState.tiles.find(tile=>!tile.object).id,'${item}');
                JSON.stringify({seeds:1000-gameState.seedCount,wood:1000-gameState.woodCount,stone:1000-gameState.stoneCount});`));
            for (const resource of ['seeds', 'wood', 'stone']) assert.equal(spent[resource], price[resource] ?? 0);
        }
    }
    game.run('initializeGameModel(1,0,{balanceVersion:1});restoreGameView(exportGameState());');
    assert.equal(displayed('cannon').stone, 200);
    game.run('returnToMainMenu();');
    assert.deepEqual(displayed('cannon'), { wood: 40, stone: 80 });
});
