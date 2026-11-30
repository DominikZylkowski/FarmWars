const fs = require('node:fs');
const dir = 'reports/gameplay-rebalance';
const read = name => JSON.parse(fs.readFileSync(`${dir}/${name}.json`, 'utf8'));
const rows = read('matrix');
const speeds = read('speeds');
const controls = fs.existsSync(`${dir}/controls.json`) ? read('controls') : [];
const median = a => a.length ? [...a].sort((x,y)=>x-y)[Math.floor(a.length/2)] : null;
const mean = a => a.length ? a.reduce((s,x)=>s+x,0)/a.length : 0;
const f = value => value === null ? '—' : Number(value).toFixed(1).replace('.',',');
const completed = r => r.status==='won'?10:Math.min(10,r.end.wave-1);
const standard = v => rows.filter(r=>r.balanceVersion===v&&r.gameMode==='standard');
const names = { novice:'Początkujący z błędami', regular:'Przeciętny (mieszana)', experienced:'Doświadczony (mieszana)',
    economy:'Gospodarka', defense:'Obrona', upgrade:'Ulepszenia', swarm:'Wiele podstawowych armat',turtle:'Fortyfikacje',exploit:'Rozbiórka i odbudowa' };
const mapNames = { normal:'Normalna',large:'Duża',veryLarge:'Bardzo duża',huge:'Ogromna',gigantic:'Gigantyczna' };
const strategyTable = Object.entries(names).map(([profile,name])=>{
    const before=standard(2).filter(r=>r.profile===profile),after=standard(3).filter(r=>r.profile===profile);
    return `| ${name} | ${before.filter(r=>r.status==='won').length}/${before.length} | ${after.filter(r=>r.status==='won').length}/${after.length} | ${f(mean(after.map(r=>r.activity.lost)))} | ${f(median(after.map(r=>r.milestones.cannon?.realSeconds).filter(Number.isFinite)))} s |`;
}).join('\n');
const mapTable = Object.entries(mapNames).map(([mapId,name])=>{
    const a=standard(3).filter(r=>r.mapId===mapId);
    const select=profile=>a.filter(r=>r.profile===profile);
    return `| ${name} | ${select('novice').map(r=>r.end.wave).join('/')} | ${select('regular').filter(r=>r.status==='won').length}/3 | ${select('experienced').filter(r=>r.status==='won').length}/3 | ${f(median(a.filter(r=>r.status==='won').map(r=>r.end.stone)))} |`;
}).join('\n');
const phaseData=Array.from({length:11},(_,wave)=>{
    const value={wave};
    for(const v of [2,3]){
        const group=standard(v);
        value['survival'+v]=group.filter(r=>completed(r)>=wave).length/group.length*100;
        const phase=group.flatMap(r=>r.waveStats.filter(s=>s.wave===wave));
        value['stone'+v]=median(phase.map(s=>s.stone));
        value['losses'+v]=mean(phase.map(s=>s.lost??0));
        value['peak'+v]=median(phase.map(s=>s.peakEnemies));
    }
    return value;
});
fs.writeFileSync(`${dir}/curve-data.csv`,['wave,survival_v2,survival_v3,stone_v2,stone_v3,losses_v2,losses_v3',
    ...phaseData.map(r=>[r.wave,r.survival2,r.survival3,r.stone2,r.stone3,r.losses2,r.losses3].join(','))].join('\n'));
const escape = text => String(text).replaceAll('&','&amp;').replaceAll('<','&lt;');
function chart(title, data, keys, max, y, height=180) {
    const left=90,width=1010,top=y+40;
    let s=`<text x="${left}" y="${y+17}" font-size="19" font-weight="600">${escape(title)}</text>`;
    for(let i=0;i<=4;i++){
        const yy=top+height-i*height/4;
        s+=`<line x1="${left}" y1="${yy}" x2="${left+width}" y2="${yy}" stroke="#dce3e8"/><text x="${left-12}" y="${yy+5}" text-anchor="end">${Math.round(max*i/4)}</text>`;
    }
    for(let wave=0;wave<=10;wave++)s+=`<text x="${left+wave*width/10}" y="${top+height+23}" text-anchor="middle">${wave}</text>`;
    for(const [index,key]of keys.entries()){
        const color=index===0?'#ba5739':'#187979';
        const points=data.filter(row=>row[key]!==null).map(row=>`${left+row.wave*width/10},${top+height-row[key]/max*height}`).join(' ');
        s+=`<polyline points="${points}" fill="none" stroke="${color}" stroke-width="3"/>`;
    }
    return s;
}
const stoneMax=Math.max(100,...phaseData.map(r=>Math.max(r.stone2??0,r.stone3??0)));
let svg='<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="850" viewBox="0 0 1200 850"><rect width="1200" height="850" fill="#fff"/><g font-family="Segoe UI,Arial,sans-serif" font-size="14" fill="#243540">';
svg+='<text x="90" y="32" font-size="24" font-weight="700">FarmWars: zmierzona krzywa rozgrywki</text><text x="90" y="57">135 testów klasycznych na wersję; 9 strategii × 5 map × 3 ziarna</text><text x="760" y="32" fill="#ba5739">━ v2 przed</text><text x="940" y="32" fill="#187979">━ v3 po</text>';
svg+=chart('Ukończenie kolejnych rund [%] — rzeczywiste wyniki botów',phaseData,['survival2','survival3'],100,80);
svg+=chart('Mediana zapasu kamienia — tylko próby, które dotarły do danej rundy',phaseData.filter(r=>r.wave>0),['stone2','stone3'],Math.ceil(stoneMax/100)*100,340);
svg+='<text x="90" y="652" font-size="19" font-weight="600">Jak czytać wykres</text><text x="90" y="682">Spadek górnej krzywej oznacza porażki podczas danej rundy, nie opinię prawdziwych graczy.</text><text x="90" y="710">Dolny wykres obejmuje ocalałe próby: zmieniający się skład grupy ogranicza porównanie median.</text><text x="90" y="738">Boty nadal zbierają i budują. Brak ręcznych ataków nie oznacza pełnej bezczynności.</text><text x="90" y="782" font-size="16">Oś X: liczba ukończonych rund (góra) / numer bieżącej rundy (dół). Bez wygładzania danych.</text>';
svg+='</g></svg>';fs.writeFileSync(`${dir}/difficulty-curve.svg`,svg);
const ratings=[
    ['Pierwsze minuty',30,76,'Zasoby od startu, pierwsze armaty i trzy punkty ochrony; początkujący nadal potrzebuje pomocy przy bossie.'],
    ['Środek gry',60,74,'Kilka skutecznych szablonów obrony, grupy na linii i rundy odbudowy.'],
    ['Finał',42,69,'Mniej bezczynnego oczekiwania i zapasów; dobrze zaplanowana gospodarka nadal może wygrać bez ręcznego dobijania.'],
    ['Ekonomia',35,78,'Mniejsze nadwyżki, zauważalne koszty alternatywne i realny wybór między rozbudową a ulepszeniem.'],
    ['Konstrukcje',55,77,'Tańsza pierwsza obrona, użyteczny płot, rosnąca wytrzymałość armat i proporcjonalne naprawy.'],
    ['Przeciwnicy',60,75,'Stopniowe odblokowanie istniejących wyglądów/efektów, grupowanie i odporność na ciągłe zamrożenie.'],
    ['Poziomy trudności',35,60,'Lepszy początek, ale cztery nazwy nadal oznaczają tempo obsługi, a nie niezależny zestaw reguł.'],
    ['Większe mapy',40,71,'Dochód rośnie z liczbą linii, a większy dystans nie daje darmowego czasu reakcji.'],
    ['Spójność prędkości',68,86,'Test tego samego stanu dla 5 map × 10 temp; wejście gracza i trudność obsługi nadal zależą od czasu rzeczywistego.'],
    ['Sprawiedliwość',38,81,'Nie kończy po pierwszym błędzie, mniejszy próg trafień i ograniczone łańcuchy kontroli armat.'],
    ['Punktacja i nadużycia',25,85,'Wersja 5 wyniku: limity farmienia czasu/zapasów/przedmiotów i mniejszy bonus sekretu.'],
    ['Czytelność i tutorial',60,78,'Zapowiedź w menu, ochrona farmy, koszty i opis osłabionej produkcji podczas walki.'],
    ['Wydajność skrajnych scen',54,54,'Wyniki pomiarów są zmienne; brak potwierdzenia stałych 30 FPS i pomiaru fizycznego telefonu.']
];
const ratingsTable=ratings.map(([name,before,after,reason])=>`| ${name} | ${before} | ${after} | ${reason} |`).join('\n');
const speedTable=[0.75,1,1.25,1.5,1.75,2,2.25,2.5,2.75,3].map(speed=>{
    const a=speeds.filter(r=>r.balanceVersion===3&&r.gameSpeed===speed);
    const show=profile=>a.filter(r=>r.profile===profile&&r.status==='won').length+'/5';
    return `| ${speed.toFixed(2)}× | ${show('novice')} | ${show('regular')} | ${show('experienced')} |`;
}).join('\n');
const perfPath='reports/optimization/flow-v3-stress-final.json';
const perf=fs.existsSync(perfPath)?JSON.parse(fs.readFileSync(perfPath,'utf8')):null;
const perfTable=perf?.rows.map(r=>`| ${mapNames[r.mapId]} | ${r.speed}× | ${f(r.fps)} | ${f(r.low1)} | ${f(r.heapPeak/1048576)} MiB |`).join('\n')??'Brak pomiaru.';
const gameplayPath=fs.existsSync('reports/optimization/pre-publish-final.json')?'reports/optimization/pre-publish-final.json':'reports/optimization/flow-v3-gameplay-final.json';
const gameplay=fs.existsSync(gameplayPath)?JSON.parse(fs.readFileSync(gameplayPath,'utf8')):null;
const gameplayTable=gameplay?.rows.map(r=>`| ${mapNames[r.mapId]} | ${r.speed}× | ${f(r.fps)} | ${f(r.low1)} | ${r.enemies} | ${r.buildings} |`).join('\n')??'Brak pomiaru.';
const controlTable=['economy','mixed','swarm'].map(strategy=>{
    const a=controls.filter(r=>r.strategy===strategy);
    const show=control=>{const g=a.filter(r=>r.control===control);return g.filter(r=>r.status==='won').length+'/'+g.length;};
    return `| ${strategy === 'mixed' ? 'Mieszana' : names[strategy]} | ${show('noHitsAfter5')} | ${show('afkAfter5')} |`;
}).join('\n');
const testLogs=['all-tests-final','browser-flow','browser-input-final','browser-ui-final','browser-session-final','build-final','cloudflare-final','performance-final','performance-pre-publish'];
const testTable=testLogs.map(name=>{const file=`${dir}/${name}.txt`;if(!fs.existsSync(file))return `| ${name} | Oczekuje na wykonanie |`;
    const text=fs.readFileSync(file,'utf8');const pass=text.match(/ℹ pass (\d+)/)?.[1],fail=text.match(/ℹ fail (\d+)/)?.[1],skip=text.match(/ℹ skipped (\d+)/)?.[1];
    return `| ${name} | ${pass?`${pass} zaliczonych, ${fail} błędów, ${skip} pominiętych`:text.includes('Error:')?'Sprawdź log':'Zakończono; szczegóły w logu'} |`;}).join('\n');
const stats={runs:rows.length,speedRuns:speeds.length,controls:controls.length,ratings,phaseData};
fs.writeFileSync(`${dir}/summary.json`,JSON.stringify(stats,null,2));
const report=`# FarmWars — audyt i przebudowa balansu

Data: 30 listopada 2026. Stan: **lokalna wersja robocza balansu v3, bez wdrożenia i bez zmian produkcyjnej bazy**.

## 1. Zakres i metodyka

Przeanalizowano konfigurację, model, zegar, walkę, widok, punktację, replay, zapisy i oba backendy. Punktem wyjścia jest wcześniejszy audyt 237 rozgrywek w \`reports/mode-difficulty-audit/\`. Nowa porównywalna seria zawiera **${rows.length} rozgrywek**: 2 wersje × (5 map klasycznych + 2 mapy Infinity) × 9 strategii × 3 ziarna. Osobno wykonano **${speeds.length} prób wszystkich dziesięciu prędkości** oraz ${controls.length} prób kontrolnych zachowania po rundzie 5.

To **pomiary deterministycznych automatów, nie opinie ani odsetki sukcesu prawdziwych graczy**. Użyto ziaren 1, 42 i 99. Szybki bot ma 4 ataki/s, przeciętny 2, początkujący 1, ograniczony zbiór oraz pomija część decyzji. Bot kupuje najwyżej raz na sekundę i wybiera najbliższego przeciwnika. Buduje według szablonu, bez ludzkiej oceny każdej linii. Nie dodaje sobie zasobów. Infinity ograniczono do 30 minut pomiaru: \`active\` oznacza przeżycie do limitu, nie ukończenie trybu. Próba prędkości używa jednego ziarna na kombinację — nie daje mocnej oceny częstości zwycięstw.

Przed i po zastosowano te same algorytmy strategii i limity wejścia. Silnik referencyjny v2 ma zachowaną ekonomię, ceny i walkę. Zmieniono wyłącznie profil nowych partii. Poszczególne iteracje oraz surowe wyniki pozostają w \`reports/gameplay-rebalance/\`.

## 2. Co faktycznie istnieje

- Trzy zasoby: nasiona, drewno, kamień; brak monet i osobnego pieniężnego zakupu.
- Tryb klasyczny z 10 rundami i Infinity; pięć map 5×10, 6×12, 7×14, 8×16, 10×20. Na urządzeniach mobilnych dostępna jest Normalna.
- Cztery nazwy trudności są powiązane z dziesięcioma prędkościami 0,75–3×. Nie ma niezależnego wyboru trudności.
- Armaty, drzewa, kamieniołomy, jeże i kret mają 5 poziomów. Drewniany płot nie ma poziomów. „Murek” jest kluczem logicznym jeża, a „kosiarka” historycznym kluczem kreta — nie są osobnymi jednostkami nowej gry.
- Nowy kret kosztuje nasiona i zabiera wyłącznie małe potwory; boss/Master są odporni. Stare partie mają zachowaną wcześniejszą mechanikę.
- Istnieją 3 klasy siły przeciwników i warianty graficzne z lodem, ogniem, elektrycznością, leśnymi/ziemnymi, kwasem oraz mrokiem. Armaty działają w swojej linii; fortyfikacje zatrzymują ruch i pozwalają strzelać z tyłu.
- Jest tutorial, pauza/Escape, pełny ekran, historia, ranking, zapis lokalny i serwerowa weryfikacja replay.

## 3. Problemy stanu wyjściowego

1. Brak zasobów w plecaku na początku wymuszał ręczną obronę podczas rozkręcania gospodarki. Przy jednym ataku/s słabsze strategie odpadały w rundach 1–3.
2. Pierwsze armaty w gospodarczej strategii pojawiały się po wielu minutach. Początek premiował tempo klikania i znajomość optymalnych inwestycji.
3. Jedno przebicie kończyło całą partię. Było mało tolerancji błędu, zwłaszcza przy wielu liniach.
4. Dochód i złoża na dużych mapach rosły wraz z całą powierzchnią. W poprzednim audycie Gigantyczna kończyła z około 22 tys. kamienia i bardzo wczesną maksymalną gospodarką.
5. Stałe przerwy 120 s oraz późne tempo produkcji dawały zbyt duże nadwyżki i dużo oczekiwania.
6. Od 6. rundy rosła prędkość wrogów, ale finale brakowało kontrolowanych zmian tempa i czytelnych okresów odbudowy.
7. W Infinity mnożnik HP od rundy 2 przekraczał próg liczby kliknięć, podnosząc wymagania bardziej niż sugerował sam procent zdrowia.
8. Zamrażanie mogło być stale odnawiane przez kolejne ugryzienia; stare armaty miały tylko 10 HP, również po ulepszeniu.
9. Drewniany płot za 100 drewna i z 8 HP był mało atrakcyjny. Częściowe naprawy płotów kosztowały tyle co pełne pół paska.
10. Nielimitowane ręczne trafienia i premie za czas/zapasy pozwalały nadużywać szybkości wejścia lub przetrzymywać słabego wroga. Sekret za 2500 punktów miał nieproporcjonalną wagę.
11. Dane z prób nie opisują subiektywnej satysfakcji. Interaktywne testy wykrywają błędy i czytelność, ale nie zastępują panelu graczy.

## 4. Docelowa krzywa i iteracje

- Rundy 1–2: możliwość pierwszej obrony i gospodarki, małe błędy nie kończą partii.
- Runda 3: pierwszy boss i lód, stopniowy wzrost liczby trafień.
- Runda 4: lokalne natarcie; runda 5: wolniejszy napływ i dłuższa odbudowa.
- Runda 6: pierwszy Master; runda 8: oblężenie; runda 9: przegrupowanie.
- Runda 10: krótszy, gęstszy finał ze znanych typów i kombinacji.
- Infinity: powtarzane cykle, rosnąca liczebność i tempo, niewielki wzrost HP dopiero po rundzie 10.

Pierwszą iterację odrzucono jako zbyt ograniczającą ekonomię: nowa obrona nie nadążała za natarciem. Przywrócono większą część produkcji i obniżono koszt pierwszej armaty. Druga seria ujawniła próg rundy 3: HP rosło, a siła kliknięcia jednocześnie malała. Zastąpiono go stałym uderzeniem i progresją 2 → 3 → 4 trafienia dla małego potwora. Zachowano wyniki wcześniejszej iteracji do porównań.

Trzecia seria ujawniła osłabienie presji na większych mapach: przybywało linii, ale częstotliwość spawnu nie rosła proporcjonalnie. Poprawiono odstępy między grupami względem liczby przeciwników i linii; Masterzy tworzą ostatnią grupę fali. Po tej korekcie pełna bezczynność od rundy 6 nie dała żadnej wygranej w 18 próbach kontrolnych. To wynik konkretnych botów i ziaren, a nie dowód wykluczenia każdej strategii AFK.

![Rzeczywista krzywa ukończenia rund i zapasów](reports/gameplay-rebalance/difficulty-curve.svg)

Wykres przedstawia **zmierzone ukończenie rund**, a nie teoretyczne HP. Mediany ekonomii obejmują tylko próby docierające do danej fazy; występuje więc selekcja ocalałych. CSV i JSON pozwalają odtworzyć wykres.

## 5. Parametry przed i po

| Parametr | v2 przed | v3 po |
|---|---|---|
| Plecak na start, Normalna | 0/0/0 | 20 nasion, 110 drewna, 150 kamienia |
| Start na większej mapie | brak | proporcjonalny do liczby linii |
| Ochrona farmy | porażka po pierwszym przebiciu | 3 punkty; przebicie nie daje punktów za zabicie |
| Przerwa | zawsze 120 s | pierwsza 90 s; następne 60–90 s według cyklu |
| Mały potwór: HP rundy 1–2 / 3–4 / 5+ | 10 / 10 / 10 | 6 / 8 / 10 |
| Ręczny atak | 2 HP, bez limitu tempa | 3 HP; co najmniej 0,2 s czasu gry między trafieniami; można przytrzymać |
| Boss w rundach 3–4 | 30 HP | 24 HP, później 30 HP |
| Master | 75 HP, od rundy 4 | 60 HP, od rundy 6 |
| HP Infinity | +5% od rundy 2 | +2,5% za rundę dopiero po 10.; dodatkowo cykle liczebności i napływu |
| Armata: zakup | 60 drewna + 120 kamienia | 40 drewna + 80 kamienia |
| Armata: DPS 1–5 | 3/4/5/6/8 | 3/5/7/10/14 |
| Armata: ulepszenia, kamień | 50/100/150/200 | 35/60/90/130 |
| Armata: maksymalne HP 1–5 | 10 na każdym | 18/22/27/33/40 |
| Płot | 100 drewna, 8 HP | 50 drewna, 24 HP |
| Jeż: zakup / HP 1–5 | 120 kamienia / 25/40/60/85/115 | 90 kamienia / 35/50/70/95/125 |
| Drzewo: plon 1–5 | 6/8/10/12/15 co 15 s | 6/8/11/14/18 co 18 s |
| Kopalnia: plon 1–5 | 7/11/17/23/28 co 15 s | 7/10/14/19/25 co 18 s |
| Produkcja podczas walki | 100% | 75%, całkowity plon zaokrąglany w dół, minimum 1 |
| Ulepszenia producentów | 25/50/75/100 | 25/45/75/110; drzewo nadal wymaga nasion |
| Złoża na większej mapie | mnożnik powierzchni | mnożnik liczby linii |
| Duża mapa: tempo ruchu | mnożnik pierwiastka szerokości | mnożnik szerokości; podobny czas dojścia do farmy |
| Duża mapa: liczba wrogów | do mnożnika powierzchni | linie + stopniowo do 15% nadwyżki na Gigantycznej |
| Odporność po kontroli armaty | brak | 5 s od nałożenia efektu |
| Naprawa płotu/jeża | stałe 25% inwestycji | proporcjonalna do uzupełnianego HP; brak nadpłaty za drobną rysę |
| Rozbiórka | 25% ceny budowy | 25%; nie zwraca ulepszeń, nie tworzy dodatniej pętli zasobów |
| Sekret | 2500 punktów raz | 250 punktów raz |
| Bonus czasu | nieograniczony czas symulacji | do 180 + 3 × pokonani wrogowie sekund punktowanych |
| Bonus zapasów | nieograniczony; 3/2/1 pkt za 5 | te same stawki; limit zaliczanego zasobu zależny od planszy i pokonanych wrogów |

Parametry nowych partii są w \`GAME_CONFIG.flowBalance\`. Stare wartości pozostają dla zgodności zapisów, a nie jako drugi aktywny balans nowej gry. Reguły nie zależą od wybranego tempa: zmienia się wyłącznie relacja czasu gry do czasu rzeczywistego i dostępny czas obsługi gracza.

## 6. Ekonomia, DPS i zastosowania

Skład pierwszych dziesięciu fal na mapie Normalnej, kolejno małe/boss/Master. Odstęp dotyczy kolejnych spawnowanych jednostek; grupy na tej samej linii zwiększają chwilową presję:

| Runda | Skład v2 | Skład v3 | Odstęp v3 | Przygotowanie v3 |
|---|---|---|---:|---:|
| 1 | 5/0/0 | 5/0/0 | 2,8 s | 90 s |
| 2 | 10/0/0 | 8/0/0 | 2,5 s | 75 s |
| 3 | 15/1/0 | 11/1/0 | 2,1 s | 70 s |
| 4 | 20/2/1 | 12/2/0 | 1,5 s | 65 s |
| 5 | 25/3/2 | 12/2/0 | 2,4 s | 90 s |
| 6 | 30/5/3 | 18/3/1 | 1,6 s | 70 s |
| 7 | 35/7/4 | 22/4/2 | 1,4 s | 65 s |
| 8 | 40/10/5 | 28/6/3 | 1,0 s | 60 s |
| 9 | 45/15/6 | 22/5/2 | 1,8 s | 85 s |
| 10 | 50/20/7 | 28/12/8 | 0,45 s | 75 s |

Poniższe rachunki są **analityczne**, przy ciągłej produkcji w przygotowaniach. Nie są zmierzonym dochodem gracza:

- Drzewo poziomu 1: 24 drewna/min przed, 20 po; różnica dotyczy dłuższego cyklu oraz produkcji w walce. Drzewo poziomu 5: 60/min przed i 60/min po w przygotowaniach, mniej w walce.
- Kopalnia poziomu 1: 28 kamienia/min przed, około 23,3 po. Poziom 5: 112/min przed, około 83,3 po; w walce plon 18 na 18 s, czyli 60/min.
- Kamienny koszt kopalni poziomu 1 zwraca się po około 77 s przygotowań (30 / (7/18)); koszt 50 drewna pozostaje dodatkowym kosztem alternatywnym. Przerwy i walki wydłużają rzeczywisty zwrot.
- Przyrost wydajności kopalni zwraca kamienne ulepszenia po około 150/203/270/330 s przygotowań. Dla drzewa przyrost drewna zwraca koszt po 225/270/450/495 s, do tego dochodzi koszt nasion. Ostatni poziom ma sens przy dłuższej partii/Infinity, nie zawsze tuż przed finałem.
- Podstawowa armata: około 26,7 kamienia na DPS i 40 drewna. Pełna armata poziomu 5: 395 kamienia, 40 drewna, 14 DPS, około 28,2 kamienia na DPS. Nowe armaty dają szerokość pokrycia, ulepszenia oszczędzają drewno i miejsce oraz zwiększają odporność na kontakt.
- Tani drewniany płot zatrzymuje przeciwnika i pozwala przeznaczyć kamień na armaty. Jeż ma droższy rozwój, ale dużo więcej życia na jednym polu. Fortyfikacja przed armatą jest rzeczywistą synergią.
- Kret nie jest źródłem nieograniczonych zasobów. Zakup 50 nasion, ulepszenia 25/40/60/90, próba co 18/16/14/12/10 s z szansą 35/40/45/50/55%; tylko małe potwory, bez premii za bossów. Losowanie jest deterministyczne.

Nie dodano sztucznego limitu plecaka ani opłat za samo posiadanie budynków. W Infinity zasoby nadal mogą rosnąć bardzo długo — ograniczono nadwyżki i wynik z przetrzymywania gry, nie obiecano matematycznego braku akumulacji w nieskończoności.

## 7. Strategie — wyniki pomiarów

Klasyczny, tempo 1×, każda strategia ma 15 prób (5 map × 3 ziarna). Straty obejmują konstrukcje postawione przez bota, a nie naturalne złoża. Rozbiórka jest liczona osobno. Średnia strat nie opisuje otrzymanych obrażeń — bot może naprawiać budynek zanim zostanie zniszczony.

| Strategia | Wygrane v2 | Wygrane v3 | Średnie straty konstrukcji v3 | Mediana pierwszej armaty v3 |
|---|---:|---:|---:|---:|
${strategyTable}

Wysoka skuteczność dwóch różnych strategii nie dowodzi gwarancji wygranej w całej grze. Trzy ziarna i szablony botów nie wystarczają do takiego wniosku. Szczególnie gospodarka i masowe armaty wymagają dalszej oceny przez graczy; celem nie jest wymuszanie klikania potworów do końca, jeśli wcześniejsza farma została dobrze przygotowana.

## 8. Mapy i prędkości

| Mapa v3 | Runda końca początkującego (3 ziarna) | Wygrane przeciętnego | Wygrane doświadczonego | Mediana kamienia ocalałych zwycięzców, wszystkie strategie |
|---|---|---:|---:|---:|
${mapTable}

Próba prędkości, ziarno 1, strategia mieszana. Każda komórka oznacza liczbę wygranych na pięciu mapach, nie pięć niezależnych powtórzeń tego samego scenariusza:

| Tempo | Początkujący | Przeciętny | Doświadczony |
|---|---:|---:|---:|
${speedTable}

Testy 5 map × 10 temp porównują identyczny stan po tej samej liczbie sekund wewnętrznych. Nie wykazały zmiany produkcji, RNG, planszy czy kolejki przez samą szybkość. Wysokie tempo nadal ogranicza ludzką reakcję. Duże mapy mają więcej linii do osłony i nie powinny być pierwszym wyborem początkującego.

## 9. Kontrola końcówki i nadużyć

Wyłączenie samych ataków od rundy 6 nadal pozostawia zbieranie, naprawy i budowę. AFK oznacza wyłączenie **wszystkich** tych decyzji po rundzie 5. Próby obejmują Normalną i Gigantyczną, po trzy ziarna:

| Strategia | Wygrane bez ręcznych ataków od 6. | Wygrane przy pełnym AFK od 6. |
|---|---:|---:|
${controlTable}

Testy jednostkowe sprawdzają tysiąc prób trafienia w tym samym momencie, limity punktów za czas i zapasy, jednorazowość sekretu, odrzucenie podrobionych akcji i brak dodatniej pętli napraw/rozbiórki. Ograniczenie ręcznego ataku dotyczy czasu gry; przytrzymanie przeciwnika ułatwia obsługę i nadal rejestruje zwykłe, serwerowo sprawdzane trafienia.

## 10. Czytelność i interaktywne testy

Zachowano grafiki i ich styl. Dodano ochronę farmy do statusu, zapowiedź składu bieżącej/nadchodzącej fali w menu, opis produkcji podczas walki i zaktualizowany tutorial. Efekty lodu, prądu, ognia i kwasu pozostają widoczne na konstrukcjach. Poziom wyglądu kreta odpowiada poziomowi jednostki.

Testy Chrome obejmują rzeczywiste przyciski zakupu i postawienia pierwszych trzech konstrukcji, trafianie myszą/dotykiem, pierwsze dwie rundy w obu trybach, pauzę, odczyt zapowiedzi, przeładowanie i wznowienie. Osobne testy sprawdzają cztery warianty zakończenia, ranking i brak poziomego przewijania w siedmiu viewportach. Screenshoty i wyniki znajdują się w katalogach \`reports/gameplay-rebalance/browser/\`, \`reports/gameplay-rebalance/ui-final-v3/\` i logach testów. Test trafień obejmuje też ciasną grupę przeciwników: pierwszy widoczny wróg musi przejąć kliknięcie. Nie jest to test fizycznego telefonu ani pomiar satysfakcji.

## 11. Wydajność

Zachowano stały krok 10 ms, buforowanie indeksów i pulę pocisków. Nie dodano zapytań do API podczas normalnej walki. Przetestowano cache bitmap 512 px, ale wycofano go: nie potwierdził poprawy FPS uzasadniającej dodatkową złożoność i przetwarzanie grafik. Oryginalne pliki i sposób wyświetlania sprite'ów pozostają zachowane.

Poniżej **skrajny test syntetyczny wcześniejszej iteracji v3** w Chrome 1920×1080: armata na każdym polu, historyczne maksymalne zagęszczenie przeciwników, HP 1 mln, rozgrzewka i 5 s pomiaru. Dane pozostawiono jako próbę granic obciążenia; nie są pomiarem końcowej rewizji. To większe obciążenie niż typowa nowa fala i nie jest odpowiednikiem sprzętu telefonu. 1% low to średnia najwolniejszego procenta klatek:

| Mapa | Tempo | Średni FPS | 1% low FPS | Szczyt sterty JS |
|---|---:|---:|---:|---:|
${perfTable}

Osobny, odświeżony dla końcowej rewizji scenariusz z **czterema armatami na linię** i składem finału v3 wprowadzonym naraz, nadal z HP 1 mln (celowo cięższy niż faktyczna fala):

| Mapa | Tempo | Średni FPS | 1% low FPS | Przeciwnicy | Armaty |
|---|---:|---:|---:|---:|---:|
${gameplayTable}

Jeden z przebiegów uzyskał około 14–27 FPS, znacznie mniej od wcześniejszego przebiegu. Dodatkowa kontrola na Normalnej przy 1×, z jednakową ciężką sceną 77 przeciwników i 50 armat, dała wtedy 9,6 FPS dla reguł v2 oraz 12,4 FPS dla v3. Obie kontrole używają obecnego renderera; nie zastępują pomiaru oryginalnej wersji kodu. Pliki kontroli i niekorzystny pomiar zachowano w \`reports/optimization/\`.

Przed publikacją powtórzono pomiar bez zmiany kodu oraz wykonano profil CPU/renderowania. Profilowana scena uzyskała 138 FPS na Normalnej oraz 65,9 FPS na Gigantycznej (1% low odpowiednio 66,9 i 28,8 FPS). Powyższa tabela zawiera osobny powtórzony przebieg wszystkich map przy 1× i 3×: \`pre-publish-final.json\`. Nie odtworzył wcześniejszego silnego spadku. Przyczyna zmienności pozostaje nieustalona; na tej podstawie nie przypisuje się jej zmianom balansu ani nie deklaruje przyspieszenia kodu. Krótkie spadki i testy fizycznych urządzeń pozostają ograniczeniem.

**Nie potwierdzono bezwarunkowego minimum 30 FPS na wszystkich urządzeniach i w skrajnych scenach.** Wcześniejsze przebiegi z równoległymi symulacjami są oznaczone jako robocze; nie służą do oceny regresji. Nie należy porównywać pojedynczych FPS jak dokładnego, niezależnego benchmarku sprzętowego. Największa plansza z setkami pocisków nadal wymaga ostrożności. Pomiar sceny odpowiadającej realnemu układowi obrony i testy na fizycznych urządzeniach są osobnymi dowodami, nie zastępuje ich powyższa tabela.

## 12. Regresje i bezpieczeństwo zapisu

| Kontrola | Wynik |
|---|---|
${testTable}

Zachowano silnik v1 i zamrożony silnik v2 do odtwarzania istniejących partii. Nowe partie mają profil v3, nowy hash reguł i format wyniku 5. Klient i serwer używają tych samych parametrów. Stare zapisy nie dostają po cichu nowych cen, zasobów, punktów ochrony ani premii. Zgodnie z decyzją użytkownika ranking pokazuje razem wyniki wszystkich wersji, z zachowaniem filtrów mapy i trybu. Nie kasuje ani nie przelicza zapisanych wyników. Testy historyczne jawnie pracują na v2, a nowy zestaw oraz rzeczywista przeglądarka sprawdzają v3. Zestaw integracyjny obejmuje oba adaptery, sesje/CSRF, restart, idempotencję, izolację, odzyskanie sesji i D1/SQLite DO.

Dodatkowo zachowano dokładne reguły historycznej czterogodzinnej partii z commitu 67f4624. Replay 43 663 akcji odtworzył wynik 750 714 i rundę 44 na PostgreSQL/PGlite oraz lokalnym Workerd/D1, przy prędkościach 1× i 3×. Wyniki znajdują się w \`reports/four-hour-online.json\`.

Testy wymagające jawnie skonfigurowanej instancji HTTP lub zdalnego prototypu są pomijane, gdy nie podano izolowanego adresu. Nie zastępowano go produkcją. Nie wykonano migracji ani zapisu do produkcyjnej bazy, nie utworzono wdrożenia i nie wypchnięto zmian do gałęzi uruchamiającej publikację.

## 13. Oceny 0–100 — wyraźnie oddzielone od pomiarów

To **oceny projektowe autora zmian**, nie wyniki ankiet, statystycznie skalibrowany UX ani niezależna walidacja ekspercka. Liczby oznaczają orientacyjną ocenę zgodności z założeniami; niepewność co najmniej ±10 punktów.

| Element | Przed | Po | Uzasadnienie oceny |
|---|---:|---:|---|
${ratingsTable}

Średnia arytmetyczna tych ocen: **${Math.round(mean(ratings.map(r=>r[1])))} → ${Math.round(mean(ratings.map(r=>r[2])))}**. Nie jest to zmierzona „jakość gry”.

## 14. Pozostałe problemy i potrzebne testy graczy

- Początkujący nadal może utknąć przy pierwszych bossach, szczególnie na dużej mapie. Należy sprawdzić, czy tutorial wystarcza do osłony kilku linii.
- Gospodarka i podstawowe armaty pozostają bardzo skuteczne. Nie udowodniono braku dominującej strategii we wszystkich ustawieniach; próbka botów jest ograniczona.
- Brak niezależnego wyboru trudności pozostaje ograniczeniem. Prędkość 3× mocno ogranicza czas reakcji nawet przy spójnej symulacji.
- Trzy punkty ochrony są wspólne dla całej partii i nie odnawiają się między rundami. W Infinity oznacza to rosnące znaczenie drobnych błędów.
- W Infinity zasoby mogą się akumulować, jeśli obrona trwale przewyższa falę. Ograniczono wpływ na wynik, nie dodawano sztucznej utraty zasobów.
- Replay ma istniejący limit liczby akcji i długości. Wielogodzinne Infinity z ciągłym atakiem wymaga odrębnego testu limitów.
- Trzeba ocenić dotykiem przytrzymanie ataku, rozmiary celów, czytelność zapowiedzi i trzy punkty ochrony na prawdziwym telefonie/tablecie.
- Trzeba sprawdzić satysfakcję z ulepszeń, poczucie zagrożenia finału, opłacalność ostatnich poziomów producentów oraz chęć ponownej gry.
- Potrzebne są dłuższe pomiary FPS na fizycznych słabszych urządzeniach. Syntetyczny wynik desktopowy nie uzasadnia deklaracji 30 FPS wszędzie.

## 15. Artefakty i odtwarzanie

- \`npm run test:balance:flow\`: porównanie strategii; \`node tests/flow-speed-matrix.cjs\`: wszystkie prędkości.
- \`node tests/flow-controls.cjs\`: kontrole po rundzie 5; \`node --test tests/flow-balance.test.mjs\`: mechaniki i zgodność czasu.
- \`node tests/flow-browser.mjs\`: lokalne interakcje w Chrome; testy nie otwierają produkcyjnej gry.
- \`node tests/report-flow-balance.cjs\`: odtworzenie tego raportu i wykresu z JSON.
- Surowe dane: \`matrix.json\`, \`speeds.json\`, \`controls.json\`, próbki, iteracja 1, CSV wykresu i logi w \`reports/gameplay-rebalance/\`.

Wersja jest gotowa do lokalnego przeglądu i testów graczy. Publikacja wymaga oddzielnej zgody użytkownika.
`;
fs.writeFileSync('GAMEPLAY_BALANCE_REPORT.md',report.replaceAll('\\`','`'));
console.log('Zapisano raport, SVG, CSV i podsumowanie.');
