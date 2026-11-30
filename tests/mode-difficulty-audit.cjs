const { simulateBalance } = require('./balance-simulation.cjs');
const fs = require('node:fs');
const output = 'reports/mode-difficulty-audit';
fs.mkdirSync(output, { recursive: true });
const rows = [];
const profiles = {
    casual: { clickInterval: 1000, collectionLimit: 2 },
    regular: { clickInterval: 500, collectionLimit: 2 },
    fast: { clickInterval: 250, collectionLimit: 4 }
};
const scenarios = [
    ...['normal', 'large', 'veryLarge', 'huge', 'gigantic'].map(mapId => ({ mapId, gameSpeed: 1 })),
    ...['normal', 'gigantic'].flatMap(mapId => [0.75, 1.5, 3].map(gameSpeed => ({ mapId, gameSpeed })))
];
function play(scenario, gameMode, seed, profile, settings) {
    const result = simulateBalance(seed, { ...scenario, gameMode, ...settings, audit: true,
        collectionInterval: 1000, lawnmowerUpgrades: true, maxRealTimeMs: 3600000 });
    rows.push({ ...scenario, gameMode, seed, profile, ...result });
    fs.writeFileSync(output + '/runs.json', JSON.stringify(rows, null, 2));
    console.log(scenario.mapId, scenario.gameSpeed, gameMode, seed, profile, result.status, result.end.wave);
}
for (const scenario of scenarios) for (const gameMode of ['standard', 'endless']) {
    for (const seed of [1, 42, 99]) for (const [profile, settings] of Object.entries(profiles)) {
        play(scenario, gameMode, seed, profile, settings);
    }
}
// Zależność końcówki od klikania: ta sama strategia, ale po rundzie 5 tylko budynki i kret.
for (const mapId of ['normal', 'gigantic']) for (const gameMode of ['standard', 'endless']) {
    for (const seed of [1, 42, 99]) play({ mapId, gameSpeed: 1 }, gameMode, seed, 'stopClicksAfter5',
        { ...profiles.fast, clickUntilWave: 5 });
}
