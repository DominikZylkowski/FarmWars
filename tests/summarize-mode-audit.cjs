const fs = require('node:fs');
const directory = 'reports/mode-difficulty-audit';
const rows = ['runs', 'after8', 'maintained'].flatMap(name => JSON.parse(fs.readFileSync(`${directory}/${name}.json`, 'utf8')));
const median = values => values.length ? values.sort((a, b) => a - b)[Math.floor(values.length / 2)] : null;
const groups = new Map();
for (const row of rows) {
    const key = [row.mapId, row.gameSpeed, row.gameMode, row.profile].join(':');
    const group = groups.get(key) ?? [];
    group.push(row);
    groups.set(key, group);
}
const summary = {
    runs: rows.length,
    methodology: {
        seeds: [1, 42, 99], maxMinutesPerGame: 60,
        profiles: { casual: '1 atak/s, do 2 złóż/s', regular: '2 ataki/s, do 2 złóż/s', fast: '4 ataki/s, do 4 złóż/s' },
        strategy: 'Gospodarka przed pełną obroną; legalne zakupy i ulepszenia, bez dodawania zasobów. Jeden zakup/ulepszenie na sekundę. Normalna obsługa kreta. Osobny wariant z naprawami maszyn i ulepszaniem jeży.',
        limitations: 'Automatyczna obsługa, natychmiastowy wybór celu i zbiór kilku złóż w jednej chwili. To porównanie konkretnych strategii na trzech ziarnach, nie odsetek wygranych wszystkich graczy. Active oznacza przerwanie pomiaru po godzinie, nie wygraną w Infinity.'
    },
    groups: [...groups.values()].map(group => ({
        mapId: group[0].mapId, gameSpeed: group[0].gameSpeed, gameMode: group[0].gameMode, profile: group[0].profile,
        samples: group.length, wins: group.filter(row => row.status === 'won').length,
        reachedWaves: group.map(row => ({ seed: row.seed, wave: row.end.wave, status: row.status })),
        medianFirstCannonSeconds: median(group.map(row => row.milestones.cannon?.realSeconds).filter(Number.isFinite)),
        medianEconomyAndCannonsLevel5Wave: median(group.map(row => row.firstMax?.wave).filter(Number.isFinite)),
        medianRemainingStone: median(group.map(row => row.end.stone)),
        medianRemainingWood: median(group.map(row => row.end.wood))
    }))
};
fs.writeFileSync(`${directory}/summary.json`, JSON.stringify(summary, null, 2));
console.log('Rozgrywki:', summary.runs, 'Grupy:', summary.groups.length);
