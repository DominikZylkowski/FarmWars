const { simulateBalance } = require('./balance-simulation.cjs');
const { mkdirSync, writeFileSync } = require('node:fs');
const results = [];
// Strategie wykonują legalne akcje silnika. Zbiór jest idealizowany: wszystkie
// dostępne złoża co 2 sekundy. Nie zastępuje to testów z prawdziwymi graczami.
for (const legacy of [true, false]) {
    for (const mapId of ['normal', 'large', 'veryLarge', 'huge', 'gigantic']) {
        for (const seed of [1, 42, 99]) {
            for (const strategy of ['economy', 'defense']) {
                const result = simulateBalance(seed, { legacy, mapId, collectionInterval: 2000,
                    clickInterval: strategy === 'economy' ? 250 : 500,
                    defenseFirst: strategy === 'defense', lawnmowerUpgrades: true });
                results.push({ legacy, mapId, strategy, ...result });
                console.log(legacy ? 'przed' : 'po', mapId, seed, strategy, result.status, result.end.wave);
            }
        }
    }
}
mkdirSync('reports/combat-balance', { recursive: true });
writeFileSync('reports/combat-balance/strategies.json', JSON.stringify(results, null, 2));
