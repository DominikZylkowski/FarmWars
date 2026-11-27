import { readFileSync, writeFileSync } from 'node:fs';
const read = name => JSON.parse(readFileSync(`reports/optimization/${name}.json`, 'utf8'));
const before = read('before'), after = read('after'), replay = read('replays');
if (before.rows.length !== 50 || replay.rows.length !== 50) throw new Error('Wymagane kompletne macierze bazowa i replay.');
const f = value => Number(value).toFixed(1);
const pair = (a, b) => `${f(a)} → ${f(b)}`;
const delta = (a, b, lower = false) => `${f((lower ? a - b : b - a) / a * 100)}%`;
const frame = ['| Mapa | × | Średni FPS | Poprawa | 1% low | Poprawa | Klatka średnia [ms] | Klatka p99 [ms] |', '| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |'];
const resource = ['| Mapa | × | Render średni / p99 [ms], przed → po | CPU Chrome [ms] | Poprawa CPU | RAM [MiB] | Poprawa RAM | Peak heap [MiB] |', '| --- | ---: | --- | ---: | ---: | ---: | ---: | ---: |'];
const replays = ['| Mapa | × | Wynik / zdarzenia | Replay wall [ms] | Poprawa | Replay CPU [ms] | Poprawa |', '| --- | ---: | --- | ---: | ---: | ---: | ---: |'];
for (const a of before.rows) {
    const b = after.rows.find(b => b.mapId === a.mapId && b.speed === a.speed);
    if (!b) {
        frame.push(`| ${a.mapId} | ${a.speed} | ${f(a.fps)} → — | — | ${f(a.low1)} → — | — | ${f(a.frameMs.mean)} → — | ${f(a.frameMs.p99)} → — |`);
        resource.push(`| ${a.mapId} | ${a.speed} | ${f(a.renderMs.mean)} / ${f(a.renderMs.p99)} → — | ${f(a.browserCpuMs)} → — | — | ${f(a.workingSetBytes / 1048576)} → — | — | ${f(a.heapPeak / 1048576)} → — |`);
        continue;
    }
    frame.push(`| ${a.mapId} | ${a.speed} | ${pair(a.fps, b.fps)} | ${delta(a.fps, b.fps)} | ${pair(a.low1, b.low1)} | ${delta(a.low1, b.low1)} | ${pair(a.frameMs.mean, b.frameMs.mean)} (${delta(a.frameMs.mean, b.frameMs.mean, true)}) | ${pair(a.frameMs.p99, b.frameMs.p99)} (${delta(a.frameMs.p99, b.frameMs.p99, true)}) |`);
    resource.push(`| ${a.mapId} | ${a.speed} | ${f(a.renderMs.mean)} / ${f(a.renderMs.p99)} → ${f(b.renderMs.mean)} / ${f(b.renderMs.p99)} (${delta(a.renderMs.mean, b.renderMs.mean, true)} / ${delta(a.renderMs.p99, b.renderMs.p99, true)}) | ${pair(a.browserCpuMs, b.browserCpuMs)} | ${delta(a.browserCpuMs, b.browserCpuMs, true)} | ${pair(a.workingSetBytes / 1048576, b.workingSetBytes / 1048576)} | ${delta(a.workingSetBytes, b.workingSetBytes, true)} | ${pair(a.heapPeak / 1048576, b.heapPeak / 1048576)} (${delta(a.heapPeak, b.heapPeak, true)}) |`);
}
for (const row of replay.rows) replays.push(`| ${row.mapId} | ${row.speed} | ${row.status}, ${row.totalScore} pkt / ${row.events} | ${pair(row.before.wallMs, row.after.wallMs)} | ${delta(row.before.wallMs, row.after.wallMs, true)} | ${pair(row.before.cpuMs, row.after.cpuMs)} | ${delta(row.before.cpuMs, row.after.cpuMs, true)} |`);
const passing = after.rows.filter(row => row.fps >= 30 && row.low1 >= 30).length;
const conclusion = `Cel stabilnego minimum 30 FPS **nie został potwierdzony**: ${passing}/${after.rows.length} porównywalnych przypadków po zmianie ma średni FPS i 1% low ≥ 30. Średnia ≥ 30: ${after.rows.filter(row => row.fps >= 30).length}/${after.rows.length}.\n\n` +
    `Dostępne końcowe pomiary porównywalne: pięć map przy 3×. Pełna końcowa macierz 50 pomiarów została przerwana z powodu zmiennego obciążenia komputera (odczyt CPU około 82%, ten sam test Normalnej od kilku do ponad 100 FPS). Użytkownik polecił zakończyć z dostępnymi pomiarami i opisać ograniczenie. Znak — oznacza brak porównywalnego pomiaru, a nie zero ani zaliczony próg. Plik after-contaminated.json zachowuje przerwaną serię; experimental-layer.json dotyczy wycofanego wariantu i nie jest wynikiem końcowym.\n\n` +
    '| Mapa przy 3× | Średni FPS przed → po | Poprawa | 1% low przed → po | Symulacja średnia [ms] przed → po |\n| --- | ---: | ---: | ---: | ---: |\n' +
    before.rows.filter(a => a.speed === 3).map(a => { const b = after.rows.find(b => b.mapId === a.mapId && b.speed === 3); return `| ${a.mapId} | ${pair(a.fps, b.fps)} | ${delta(a.fps, b.fps)} | ${pair(a.low1, b.low1)} | ${pair(a.simulationMs.mean, b.simulationMs.mean)} |`; }).join('\n') +
    '\n\nNajwolniejsze klatki pozostają ograniczeniem. Spadek kosztu symulacji i wzrost średniej nie oznaczają spełnienia wymagania stabilności. Profilowanie wykazuje koszt layoutu, budowania warstw i renderowania licznych elementów DOM. Nie obniżano jakości ani liczby efektów, aby ukryć ten koszt. Wyniki mniejszych map oraz ujemne różnice są jawnie pokazane poniżej; pojedynczy przebieg nie rozstrzyga małych różnic i zakłóceń 1% low.';
let text = readFileSync('reports/optimization/README.md', 'utf8');
for (const [marker, value] of Object.entries({ CONCLUSION: conclusion, FRAME_TABLE: frame.join('\n'), RESOURCE_TABLE: resource.join('\n'), REPLAY_TABLE: replays.join('\n') })) {
    const generated = `<!-- GENERATED:${marker} -->\n${value}\n<!-- END:${marker} -->`;
    const pattern = new RegExp(`<!-- GENERATED:${marker} -->[\\s\\S]*?<!-- END:${marker} -->`);
    text = pattern.test(text) ? text.replace(pattern, generated) : text.replace(`<!-- ${marker} -->`, generated);
}
writeFileSync('reports/optimization/README.md', text);
console.log(conclusion);
