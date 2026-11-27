# FarmWars — wybór wielkości mapy

Pełna implementacja lokalna. Nie publikowano zmian, nie zmieniano konfiguracji
hostingów i nie wykonywano migracji produkcyjnej. Raport dotyczy wyłącznie
funkcji map; wcześniejsze niezacommitowane zmiany repozytorium pozostają osobno.

## Zachowanie gry

| Identyfikator | Nazwa | Wymiary | Pola | Surowce | Przeciwnicy |
| --- | --- | --- | ---: | ---: | ---: |
| normal | Normalna | 5 × 10 | 50 | 100% | 100% |
| large | Duża | 6 × 12 | 72 | 144% | 120% |
| veryLarge | Bardzo duża | 7 × 14 | 98 | 196% | 140% |
| huge | Ogromna | 8 × 16 | 128 | 256% | 160% |
| gigantic | Gigantyczna | 10 × 20 | 200 | 400% | 200% |

Centralna konfiguracja jest w `js/config.js` (`MAP_SIZES`). Backend otrzymuje
jej dane podczas builda, a nie z drugiej ręcznie utrzymywanej listy reguł.
Wybór w menu pokazuje miniatury siatek, nazwę, wymiary i liczbę pól. Pierwszy
wybór domyślny to Normalna; komputer może zapamiętać późniejszy wybór.
Mapa jest zablokowana podczas oczekiwania na start online, samouczka, gry i pauzy.

Telefon/tablet jest rozpoznawany przez UA, iPad z maskowaniem Macintosh,
userAgentData oraz możliwości urządzeń wskazujących, bez testowania samej
szerokości okna. Komputer z myszą i dotykiem nie traci dużych map. Mobilny
nowy start zawsze wybiera Normalną, niezależnie od orientacji i preferencji.
Zapis większej mapy na urządzeniu mobilnym pozostaje zachowany; można go
wznowić na komputerze. Nie jest automatycznie przekształcany do 5 × 10.
Ograniczenie mobilne jest funkcją interfejsu, nie zabezpieczeniem backendu.

Wszystkie współrzędne, granice, rozmiar planszy, pozycje wejścia przeciwników,
wystrzały i kolizje wynikają z wybranej mapy. Pola zachowują kwadratowe proporcje.
Pozycja domu pozostaje przy lewej krawędzi. Zmiana okna nie zmienia aktywnej mapy.

## Zasady skalowania

- Początkowa trawa i kamienie: `Math.round(baseCount * rows * columns / 50)`.
- Spawny: niezmienione interwały. Licznik całkowitoliczbowy przenosi resztę
  dzielenia przez 50 do następnego spawnu, osobno dla trawy i kamieni.
  Na przykład 25 spawnów po bazowe 2 trawy daje dokładnie tyle roślin, ile pól
  ma dana mapa, jeśli wszystkie pola pozostają wolne. Pełne pola ograniczają
  faktyczny spawn; nie odkłada się zaległych surowców do późniejszego wybuchu.
- Zachowano prawdopodobieństwa wielkości surowca. Pierwszy limit kamienia
  skaluje się powierzchnią, z uwzględnieniem początkowych i czasowych złóż.
- Przeciwnicy: `Math.round(baseCount * rows / 5)` osobno dla normalnych,
  bossów i Masterów. To deterministyczna reguła zaokrąglania; suma małych
  kategorii może różnić się od osobnego zaokrąglenia całej sumy.
- Pozostaje dotychczasowa metoda tworzenia i mieszania kolejki typów.
  Większe mapy rozdzielają spawny cyklicznie po wszystkich wierszach od
  deterministycznie losowanego początku. Normalna zachowuje stare losowania
  wierszy i całą kolejność RNG.
- Nie zwiększano HP, obrażeń ani prędkości z powodu mapy. Ceny, produkcja,
  punkty za zdarzenie i istniejące zależności od szybkości nie zostały zmienione.

## Zapisy, ranking i backend

Stan gry i podsumowanie wyniku zapisują `mapId`, `mapRows`, `mapColumns`.
Snapshot zachowuje także reszty spawnów i stan kolejki wierszy. Stary snapshot
bez tych pól jest mapą Normalną. Stare lokalne wyniki są odczytywane jako
Normalna bez destrukcyjnego przepisywania pamięci.

Start API przyjmuje opcjonalne `mapId` (domyślnie `normal`). Serwer wyznacza
wymiary z konfiguracji; odrzuca przekazywanie własnych wymiarów i mnożników.
W `game_runs` utrwala identyfikator mapy. Retry startu z inną mapą zwraca 409.
Przy zapisie liczy wynik z mapy zapisanej na serwerze, nie z deklaracji klienta.
Każdy zweryfikowany wynik zawiera jej identyfikator i wymiary.

Ranking ma filtr mapy. Dla online używa `history&mapId=…` z parametryzowanym
zapytaniem SQL i osobnym cache 30 s. Bez filtra prywatna historia nadal zwraca
wszystkie mapy. Najlepszy wynik gracza jest wybierany osobno w każdej kategorii.
Zakres prywatnej sesji, CSRF, limity, idempotencja i weryfikacja replay pozostają.

Poprzedni znany hash reguł `f0b6f7d7…` jest dopuszczony tylko dla Normalnej:
zgodność potwierdzają zapisane przed zmianą dane referencyjne i pełna wygrana.
Inne nieznane wersje reguł nadal otrzymują `RULES_CHANGED`; nie ma ogólnego
wyłączenia kontroli wersji. Nie przeliczano historycznych wyników.

### Migracja

`netlify/database/migrations/0002_map_sizes.sql` dodaje `map_id` z domyślną
wartością `normal`, ograniczeniem do pięciu ID oraz indeksem prywatnej historii
według mapy. Nie usuwa tabel ani rekordów i nie zmienia punktacji istniejących
wyników. Sprawdzono zachowanie istniejącego rekordu w izolowanej bazie.

`npm run dev` stosuje migrację lokalnie. Produkcja wymaga osobnego wdrożenia
migracji po kopii zapasowej i sprawdzeniu środowiska. Nie wykonano jej tutaj.
W pustym QA stosuje się 0001, następnie 0002; w istniejącym 0001 tylko 0002.
Instrukcja `HOSTING_SETUP.md` została odpowiednio uzupełniona.

## Optymalizacje

- Bez przebudowy planszy w każdej klatce; istniejące widoki encji są używane ponownie.
- Cache geometrii pocisków unieważniany po zmianie położenia/rozmiaru planszy.
- Odczyty layoutu przed zapisami stylów, jeden współczynnik grafiki zamiast
  odczytu CSS dla każdego pocisku.
- Przesuwanie pocisków większych map transformacją CSS, bez zmiany wizualnej
  pozycji i kąta ani reguł kolizji.
- Ponowne użycie zbioru zajętych wierszy i buforów przeciwników według wiersza.
- Wyliczanie obwiedni pocisku raz na krok zamiast raz dla każdego kandydata.
- Indeks wyszukiwania przeciwnika po ID, odświeżany po zmianie kolekcji.
- Filtr rankingu w SQL ogranicza transfer do wybranej mapy; indeks wspiera zapytanie.

## Testy

| Zestaw | Wynik |
| --- | --- |
| npm test (dotychczasowe + mapy) | 86/86 |
| test:balance | 2/2 |
| test:netlify | 5/5 |
| test:hosting | 4/4 |
| test:durable | 3/3 |
| test:migration | 1/1 |
| test:free | 4/4 |
| HTTP Netlify: dotychczasowy / pięć map | 1/1 + 1/1 |
| HTTP Durable Object: wszystkie mapy | 1/1 |
| HTTP zwykły Worker Free | 1/1 |
| Wydajność DO i wcześniejsze symulacje | 1/1 + 8 scenariuszy |
| Chromium: układy, mapy, ranking, mobile, konsola | OK |
| Sass, build, oba dry-run Cloudflare | OK |
| git diff --check | OK |

Testy HTTP używały wyłącznie lokalnych, izolowanych instancji. Testu zdalnego Cloudflare Free nie wykonano: brak skonfigurowanego środowiska QA.

Nowe testy obejmują 5 map × 10 prędkości (wszystkie cztery istniejące poziomy
trudności), pełne legalne wygrane na wszystkich mapach i identyczne punkty
replay, końcowe pola i granice, fale 1–10, typy i wiersze, akumulację spawnów,
wolne pola, stare i nowe checkpointy, ranking i filtr SQL, niezmienność mapy
oraz próbę podmiany parametrów klienta. Golden fixture sprzed zmiany sprawdza
trzy seedy początkowych zasobów/RNG, wszystkie kolejki fal oraz hash pełnego
replay zwycięskiej Normalnej. Wynik Normalnej: 10 729 pkt, identyczny rejestr.

Przeglądarka: 15 kombinacji mapy i proporcji 16:9 / 21:9 / 32:9, kwadratowe
pola i plansza w widoku; iPhone oraz iPad z maskowaniem Mac w obu orientacjach,
blokada dużych map, wybór filtra rankingu oraz brak wyjątków JS. Dodatkowo
testy modelu emulują 16 wariantów UA/orientacji i komputer z myszą/dotykiem.
Nie używano fizycznych telefonów ani monitorów — testowano emulację Chromium.

## Wydajność

Raporty maszynowe: `maps-performance.json`, `maps-winning-replays.json`.
Próbka przeglądarki: 1920 × 1080, około 2,5 s, szybkość 3×, wszystkie pola
z armatami poziomu 5, maksymalna liczba przeciwników fali 10. HP/maxHP w scenie
testowej jest sztucznie wysokie, aby utrzymać obiekty. Nie jest to fałszywy
replay akceptowany przez serwer, lecz izolowany test obciążenia.

| Mapa | Budynki / wrogowie | FPS | CPU Chrome [ms] | RAM Chrome [MiB] | Peak JS heap [MiB] | CPU silnika: 1 s sceny [ms] |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| normal | 50 / 77 | 69.6 | 5637 | 820.6 | 20.0 | 374 |
| large | 72 / 92 | 51.6 | 5842 | 830.2 | 16.5 | 579 |
| veryLarge | 98 / 108 | 29.2 | 5716 | 792.5 | 16.6 | 845 |
| huge | 128 / 123 | 25.5 | 6335 | 807.0 | 17.5 | 1108 |
| gigantic | 200 / 154 | 19.8 | 6105 | 892.3 | 18.5 | 1860 |

RAM to suma working set procesów uruchomionego Chrome z cache poprzednich
nawigacji, nie rozmiar samego stanu gry. JS heap jest mierzony osobno.
CPU Chrome sumuje czas wielu procesów i może przekraczać czas ścienny próbki.
FPS jest lokalną kadencją RAF w headless Chromium, nie gwarancją fizycznego GPU.
Wyniki silnie zależą od obciążenia komputera; nie deklarujemy stałych 60 FPS.

### Pełna legalna rozgrywka — weryfikacja na serwerze

| Mapa | Zdarzenia | Czas gry [s] | Punkty | Replay wall [ms] | Replay CPU [ms] |
| --- | ---: | ---: | ---: | ---: | ---: |
| normal | 2135 | 1622.6 | 10729 | 299.0 | 422 |
| large | 2796 | 1729.9 | 12594 | 533.4 | 641 |
| veryLarge | 3335 | 1827.3 | 14518 | 729.9 | 813 |
| huge | 3939 | 1943.3 | 16463 | 914.6 | 1000 |
| gigantic | 5124 | 2143.3 | 20247 | 1599.4 | 1672 |

To jedna legalna wygrana seed=1 przy 1× na mapę, bez skrótów reguł. CPU Node
nie obejmuje HTTP/TLS/PostgreSQL, a zegar Windows ma ograniczoną rozdzielczość.
Wcześniejsze testy 1/24 h i checkpointów w DO również uruchomiono ponownie.
Lokalne pomiary nie potwierdzają produkcyjnego CPU Cloudflare Free; nie zmieniano
limitów ani zasad prototypu DO.

## Ograniczenia i pozostałe czynności

- Gigantyczna w ekstremalnej scenie jest kosztowna: obserwowany FPS jest niższy
  niż dla Normalnej. To jawny wynik testu, nie obietnica płynności na każdym PC.
- Największe obciążenie wymaga desktopu; ograniczenie mobilne ma charakter UX.
- Produkcyjna migracja i publikacja nie zostały wykonane. Zdalne testy Free
  pozostają zależne od konfiguracji QA opisanej w instrukcji hostingowej.
- Pełny replay nadal podlega istniejącym limitom zasobów backendu. Przetestowane
  pełne wygrane się mieszczą, ale nie dowodzi to limitu dla każdego możliwego
  24-godzinnego przebiegu na Gigantycznej.
- Dotychczasowy zwykły Worker Free zachowuje swój wariant lokalny; online dla
  Cloudflare działa w zachowanym prototypie DO. Nie przełączano konfiguracji hostingu.

## Pliki zmienione przez funkcję map

- `index.html` — selektor i komunikaty mobilne.
- `js/config.js`, `game_model.js`, `war_logic.js`, `runtime.js`, `score.js` —
  konfiguracja, skalowanie, współrzędne, checkpointy i metadane punktacji.
- `js/main.js`, `game_view.js` — wybór, blokady urządzeń i renderowanie.
- `js/replay_client.js`, `ranking.js`, `ranking_ui.js` — start online, wyniki i filtr.
- `server/api.mjs`, `engine.mjs`, `results.mjs` — mapy serwerowe i prywatny ranking.
- `netlify/server/engine.mjs`, `scripts/build-engine.mjs` — diagnostyka i wspólny build.
- `netlify/database/migrations/0002_map_sizes.sql` — migracja addytywna.
- `styles/scss/main.scss`, `styles/css/main.css` — źródłowe i skompilowane style.
- `tests/maps.test.mjs`, `maps-api.test.mjs`, `maps-http.test.mjs`,
  `maps-browser.mjs`, `fixtures/normal-map-baseline.json` — nowe testy i wzorzec.
- `tests/game-harness.cjs`, `balance-simulation.cjs`, `ranking.test.cjs`,
  `schema.test.cjs` — dynamiczne fixture i aktualizacja oczekiwań interfejsu/schematu.
- `tests/netlify.test.mjs`, `hosting.test.mjs`, `durable.test.mjs`,
  `durable-http.test.mjs`, `migration-audit.test.mjs` — migracja w izolowanych bazach
  i weryfikacja map w DO.
- `package.json`, `package-lock.json` — testy oraz Playwright Core jako zależność
  wyłącznie developerska; użyto już zainstalowanego Chrome, bez pobierania przeglądarki.
- `README.md`, `HOSTING_SETUP.md` oraz niniejszy raport.
- `reports/maps-performance.json`, `maps-winning-replays.json`, `maps/*.png` —
  pomiary i zrzuty menu, map, rankingu i urządzeń.
- `reports/free-performance.json`, `durable-local-performance.json` — odświeżone
  dotychczasowe pomiary regresyjne.

`netlify.toml`, `wrangler.jsonc`, `wrangler.prototype.jsonc`, workflow wdrożeniowy
i grafiki gry nie zostały zmienione w ramach tej funkcji.
