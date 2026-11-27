# FarmWars — optymalizacja wydajności

## Zakres i bezpieczeństwo

Optymalizacja lokalna, bez publikacji, operacji na produkcyjnej bazie ani zmian
konfiguracji Netlify, Cloudflare i Durable Objects. Grafiki, liczby obiektów,
animacje, ceny, obrażenia, punktacja, kolejność trafień i mobilna mapa 5 × 10
pozostają zachowane. Nie dodano limitu FPS.

| ID w tabelach | Mapa |
| --- | --- |
| normal | Normalna 5 × 10 |
| large | Duża 6 × 12 |
| veryLarge | Bardzo duża 7 × 14 |
| huge | Ogromna 8 × 16 |
| gigantic | Gigantyczna 10 × 20 |

Symulacja nadal wykonuje stałe kroki 10 ms, niezależnie od requestAnimationFrame.
Nie pomija kroków przy opóźnieniach. Nie zwiększano kroku symulacji.

- Granice przeciwnika liczone raz na krok, z buforami według wierszy i szybką
  eliminacją pocisków poza obszarem wrogów. Kandydaci nadal mają kolejność spawnu.
- Usunięto tymczasowy obiekt granic i callback wyszukiwania dla każdego pocisku.
- Wymiary mapy i prędkość są pobierane raz na wywołanie gorących pętli.
- Zegar pomija skan timerów przed najbliższym terminem. Odtworzenie checkpointu
  odbudowuje najbliższy termin; kolejność wykonywania timerów pozostaje bez zmian.
- Niezmienione kafelki i paski HP nie powodują zapisów do DOM. Cache uwzględnia
  obrażenia, koniec migania, strzał, ulepszenia i salda zasobów.
- Odczyty geometrii poprzedzają zapisy stylów w klatce.
- Synchronizacja encji używa znacznika generacji zamiast nowego zbioru ID.
- Pula do 128 odłączonych węzłów pocisków ogranicza tworzenie i usuwanie DOM.
  Nie ogranicza liczby aktywnych pocisków. Przy ponownym użyciu resetuje rozmiar.

Eksperyment ze wspólną warstwą pocisków został w całości wycofany: porównanie
RGBA wykryło zmianę rasteryzacji sprite'ów mimo identycznej geometrii. Pociski
pozostają bezpośrednimi dziećmi appScale, z oryginalnymi stylami. Nie obniżano
ostrości, żeby uzyskać więcej FPS. `experimental-layer.json` dokumentuje odrzucony
wariant; końcowe `after.json` zmierzono ponownie bez niego. Dodatkowy eksperymentalny
test obrazu tej warstwy również usunięto, zachowując dotychczasowe regresje
przeglądarkowe. Pierwsza próba bezpośredniego porównania dużych buforów PNG
wyczerpała pamięć Node przy formatowaniu różnicy; diagnostyka RGBA pozwoliła
ostatecznie odrzucić tę zmianę.

Znany hash wersji sprzed optymalizacji `51fdb505…` jest jawnie zgodny z nową
wersją. Inne nieznane hashe nadal są odrzucane. Wzorzec stanu z wersji sprzed
zmiany obejmuje 50 kombinacji, cztery momenty, kolizje, śmierć wrogów, timery,
RNG, wynik oraz odtworzenie checkpointu. Weryfikacja serwerowa pozostaje pełna.

## Metoda pomiaru

`before.json`: pięć map × dziesięć prędkości. `after.json` / `after-controlled.json`:
pięć map przy 3×, z ostatecznej implementacji. Pozostałe końcowe pomiary nie są
porównywalne z powodu zmiany obciążenia komputera. Ten sam Chrome i viewport
1920 × 1080. Próba serwera ma seed 42; scena
przeglądarki po wymianie obiektów i wyczyszczeniu timerów nie korzysta z RNG.
Każde pole ma armatę
poziomu 5; liczba wrogów odpowiada maksimum fali 10. Wrogowie i budynki mają
testowe HP 1 000 000. To izolowana scena obciążeniowa, nie replay przyjmowany
do rankingu. Nie usuwano obiektów, aby poprawić pomiar.

Każdy przypadek ma 2 s rozgrzewki i 5 s próbkowania. FPS = liczba interwałów /
czas próbki; 1% low = 1000 / średnia najwolniejszych ceil(1% N) interwałów.
Raport obejmuje też średni i p99 czas klatki, maksimum oraz czas samego renderu
i symulacji. Ocena stabilności wymaga co najmniej 30 FPS także dla 1% low.

CPU Chrome sumuje procesy przeglądarki, renderera i GPU; może przekraczać czas
ścienny. RAM to suma Windows working set tych procesów, z cache poprzednich
nawigacji; nie oznacza rozmiaru samej gry. Peak JS heap jest osobnym pomiarem.
Nie wymuszano garbage collection. Przeglądarka headless nie certyfikuje płynności
na każdym fizycznym komputerze. Mniejsze różnice i pojedyncze najgorsze klatki
podlegają zakłóceniom systemowym. Pomiary wykonywano bez równoległych regresji.

Nowe próbki są dłuższe i mają rozgrzewkę; nie należy ich bezpośrednio porównywać
z dawnym raportem maps-performance.json (około 2,5 s bez tej samej rozgrzewki).
Porównanie poniżej korzysta wyłącznie z nowej, identycznej metody przed/po.

## Wynik i ograniczenia

<!-- GENERATED:CONCLUSION -->
Cel stabilnego minimum 30 FPS **nie został potwierdzony**: 0/5 porównywalnych przypadków po zmianie ma średni FPS i 1% low ≥ 30. Średnia ≥ 30: 4/5.

Dostępne końcowe pomiary porównywalne: pięć map przy 3×. Pełna końcowa macierz 50 pomiarów została przerwana z powodu zmiennego obciążenia komputera (odczyt CPU około 82%, ten sam test Normalnej od kilku do ponad 100 FPS). Użytkownik polecił zakończyć z dostępnymi pomiarami i opisać ograniczenie. Znak — oznacza brak porównywalnego pomiaru, a nie zero ani zaliczony próg. Plik after-contaminated.json zachowuje przerwaną serię; experimental-layer.json dotyczy wycofanego wariantu i nie jest wynikiem końcowym.

| Mapa przy 3× | Średni FPS przed → po | Poprawa | 1% low przed → po | Symulacja średnia [ms] przed → po |
| --- | ---: | ---: | ---: | ---: |
| normal | 118.4 → 116.9 | -1.3% | 33.2 → 27.9 | 0.2 → 0.1 |
| large | 94.1 → 83.0 | -11.7% | 26.7 → 27.7 | 0.5 → 0.1 |
| veryLarge | 59.1 → 54.7 | -7.4% | 24.0 → 21.6 | 1.2 → 0.2 |
| huge | 41.9 → 41.5 | -1.0% | 17.3 → 16.6 | 2.5 → 0.4 |
| gigantic | 25.6 → 25.9 | 1.2% | 14.4 → 13.7 | 8.1 → 1.0 |

Najwolniejsze klatki pozostają ograniczeniem. Spadek kosztu symulacji i wzrost średniej nie oznaczają spełnienia wymagania stabilności. Profilowanie wykazuje koszt layoutu, budowania warstw i renderowania licznych elementów DOM. Nie obniżano jakości ani liczby efektów, aby ukryć ten koszt. Wyniki mniejszych map oraz ujemne różnice są jawnie pokazane poniżej; pojedynczy przebieg nie rozstrzyga małych różnic i zakłóceń 1% low.
<!-- END:CONCLUSION -->

Nie wdrożono eksperymentów z wymuszaniem warstw kompozytora ani containment
na kafelkach/wrogach: pomiary kontrolne nie wykazały poprawy stabilności.
Pliki pilot-*.json oraz profile-*.json dokumentują te pomiary diagnostyczne;
nie są podstawą tabel końcowych. Nie rozpoczęto przebudowy do Canvas/WASM
ani zmian grafiki lub częstotliwości symulacji.

Diagnostyczny profil eksperymentalnej warstwy przy 3× (`profile-layer.json`,
dodatkowa próba z narzutem tracingu, poza porównaniem końcowego FPS) wykazał:

| Zdarzenie Chrome | Liczba | Łącznie [ms] | Najdłuższe [ms] |
| --- | ---: | ---: | ---: |
| UpdateLayoutTree | 284 | 675,3 | 13,85 |
| Layout | 277 | 459,3 | 4,14 |
| Layerize | 151 | 469,9 | 5,78 |
| Paint | 11242 | 363,1 | 8,47 |
| MajorGC | 5 | 17,6 | 4,50 |
| MinorGC | 25 | 15,7 | 0,91 |

Zdarzenia mogą się zagnieżdżać; nie należy ich sumować do czasu klatki.
Pauzy GC występują; w tym eksperymencie same nie wyjaśniały najgorszych interwałów
RAF. Profil odrzuconej warstwy nie certyfikuje czasów ostatecznej wersji.
Dalsza duża poprawa wymagałaby osobnego eksperymentu z organizacją renderowania
licznych sprite'ów i animacji, popartego testami identyczności obrazu. Nie ma
podstaw do obiecywania 30 FPS dla każdej klatki na podstawie samego szybszego
silnika kolizji. Nie wprowadzono takiej przebudowy w tej zmianie.

## FPS i czasy klatek — wszystkie kombinacje

W kolumnach pary oznaczają **przed → po**. Poprawa FPS jest dodatnia przy wzroście.
Poprawa czasu/CPU/RAM jest dodatnia przy spadku; wartości ujemne są pogorszeniem.

<!-- GENERATED:FRAME_TABLE -->
| Mapa | × | Średni FPS | Poprawa | 1% low | Poprawa | Klatka średnia [ms] | Klatka p99 [ms] |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| normal | 0.75 | 136.2 → — | — | 30.5 → — | — | 7.3 → — | 14.0 → — |
| normal | 1 | 138.8 → — | — | 38.8 → — | — | 7.2 → — | 20.8 → — |
| normal | 1.25 | 137.4 → — | — | 48.0 → — | — | 7.3 → — | 20.8 → — |
| normal | 1.5 | 135.2 → — | — | 37.3 → — | — | 7.4 → — | 20.9 → — |
| normal | 1.75 | 132.9 → — | — | 38.7 → — | — | 7.5 → — | 20.9 → — |
| normal | 2 | 130.3 → — | — | 34.8 → — | — | 7.7 → — | 27.7 → — |
| normal | 2.25 | 112.8 → — | — | 27.9 → — | — | 8.9 → — | 34.7 → — |
| normal | 2.5 | 125.9 → — | — | 33.6 → — | — | 7.9 → — | 27.7 → — |
| normal | 2.75 | 124.5 → — | — | 31.5 → — | — | 8.0 → — | 27.8 → — |
| normal | 3 | 118.4 → 116.9 | -1.3% | 33.2 → 27.9 | -16.0% | 8.4 → 8.6 (-1.3%) | 27.8 → 34.6 (-24.5%) |
| large | 0.75 | 137.7 → — | — | 41.9 → — | — | 7.3 → — | 14.0 → — |
| large | 1 | 131.9 → — | — | 32.6 → — | — | 7.6 → — | 27.6 → — |
| large | 1.25 | 123.6 → — | — | 30.6 → — | — | 8.1 → — | 27.7 → — |
| large | 1.5 | 118.9 → — | — | 28.8 → — | — | 8.4 → — | 27.9 → — |
| large | 1.75 | 116.8 → — | — | 27.0 → — | — | 8.6 → — | 34.7 → — |
| large | 2 | 106.4 → — | — | 23.4 → — | — | 9.4 → — | 41.6 → — |
| large | 2.25 | 104.1 → — | — | 27.8 → — | — | 9.6 → — | 34.7 → — |
| large | 2.5 | 101.2 → — | — | 27.0 → — | — | 9.9 → — | 34.7 → — |
| large | 2.75 | 94.2 → — | — | 30.0 → — | — | 10.6 → — | 27.8 → — |
| large | 3 | 94.1 → 83.0 | -11.7% | 26.7 → 27.7 | 3.8% | 10.6 → 12.0 (-13.3%) | 34.7 → 34.6 (0.3%) |
| veryLarge | 0.75 | 120.7 → — | — | 22.9 → — | — | 8.3 → — | 34.8 → — |
| veryLarge | 1 | 106.3 → — | — | 20.6 → — | — | 9.4 → — | 41.7 → — |
| veryLarge | 1.25 | 83.3 → — | — | 18.0 → — | — | 12.0 → — | 55.4 → — |
| veryLarge | 1.5 | 82.5 → — | — | 18.9 → — | — | 12.1 → — | 48.6 → — |
| veryLarge | 1.75 | 75.6 → — | — | 18.6 → — | — | 13.2 → — | 48.7 → — |
| veryLarge | 2 | 71.4 → — | — | 20.6 → — | — | 14.0 → — | 48.6 → — |
| veryLarge | 2.25 | 69.6 → — | — | 19.9 → — | — | 14.4 → — | 41.7 → — |
| veryLarge | 2.5 | 66.6 → — | — | 20.6 → — | — | 15.0 → — | 48.6 → — |
| veryLarge | 2.75 | 57.2 → — | — | 21.6 → — | — | 17.5 → — | 41.7 → — |
| veryLarge | 3 | 59.1 → 54.7 | -7.4% | 24.0 → 21.6 | -9.9% | 16.9 → 18.3 (-8.0%) | 41.7 → 41.7 (0.0%) |
| huge | 0.75 | 96.6 → — | — | 16.4 → — | — | 10.3 → — | 55.6 → — |
| huge | 1 | 69.9 → — | — | 14.0 → — | — | 14.3 → — | 69.4 → — |
| huge | 1.25 | 67.0 → — | — | 14.0 → — | — | 14.9 → — | 62.5 → — |
| huge | 1.5 | 59.6 → — | — | 16.0 → — | — | 16.8 → — | 62.4 → — |
| huge | 1.75 | 53.9 → — | — | 16.0 → — | — | 18.6 → — | 55.6 → — |
| huge | 2 | 53.8 → — | — | 18.8 → — | — | 18.6 → — | 48.7 → — |
| huge | 2.25 | 50.1 → — | — | 19.6 → — | — | 20.0 → — | 48.6 → — |
| huge | 2.5 | 45.5 → — | — | 19.6 → — | — | 22.0 → — | 48.6 → — |
| huge | 2.75 | 39.4 → — | — | 15.2 → — | — | 25.4 → — | 62.5 → — |
| huge | 3 | 41.9 → 41.5 | -1.0% | 17.3 → 16.6 | -3.9% | 23.9 → 24.1 (-1.0%) | 55.5 → 55.6 (-0.2%) |
| gigantic | 0.75 | 48.3 → — | — | 10.0 → — | — | 20.7 → — | 90.2 → — |
| gigantic | 1 | 44.4 → — | — | 13.1 → — | — | 22.5 → — | 69.5 → — |
| gigantic | 1.25 | 37.0 → — | — | 12.5 → — | — | 27.1 → — | 76.4 → — |
| gigantic | 1.5 | 37.3 → — | — | 16.0 → — | — | 26.8 → — | 62.5 → — |
| gigantic | 1.75 | 31.7 → — | — | 15.2 → — | — | 31.5 → — | 62.5 → — |
| gigantic | 2 | 26.5 → — | — | 9.6 → — | — | 37.7 → — | 97.3 → — |
| gigantic | 2.25 | 27.6 → — | — | 15.2 → — | — | 36.2 → — | 62.6 → — |
| gigantic | 2.5 | 25.9 → — | — | 13.7 → — | — | 38.6 → — | 69.4 → — |
| gigantic | 2.75 | 24.5 → — | — | 13.7 → — | — | 40.8 → — | 69.5 → — |
| gigantic | 3 | 25.6 → 25.9 | 1.2% | 14.4 → 13.7 | -4.7% | 39.1 → 38.7 (1.2%) | 69.4 → 69.5 (-0.1%) |
<!-- END:FRAME_TABLE -->

## CPU, RAM i renderowanie

<!-- GENERATED:RESOURCE_TABLE -->
| Mapa | × | Render średni / p99 [ms], przed → po | CPU Chrome [ms] | Poprawa CPU | RAM [MiB] | Poprawa RAM | Peak heap [MiB] |
| --- | ---: | --- | ---: | ---: | ---: | ---: | ---: |
| normal | 0.75 | 1.6 / 3.5 → — | 8314.2 → — | — | 749.2 → — | — | 3.4 → — |
| normal | 1 | 1.6 / 3.4 → — | 8324.8 → — | — | 762.0 → — | — | 3.8 → — |
| normal | 1.25 | 1.6 / 3.8 → — | 9345.3 → — | — | 720.0 → — | — | 3.8 → — |
| normal | 1.5 | 1.7 / 3.7 → — | 10170.7 → — | — | 716.4 → — | — | 3.8 → — |
| normal | 1.75 | 1.7 / 3.8 → — | 10315.2 → — | — | 720.3 → — | — | 5.3 → — |
| normal | 2 | 1.7 / 4.0 → — | 10360.4 → — | — | 736.8 → — | — | 5.3 → — |
| normal | 2.25 | 2.1 / 5.3 → — | 10902.8 → — | — | 748.2 → — | — | 5.3 → — |
| normal | 2.5 | 1.8 / 4.1 → — | 10657.2 → — | — | 701.3 → — | — | 5.3 → — |
| normal | 2.75 | 1.7 / 4.1 → — | 10606.3 → — | — | 710.8 → — | — | 5.3 → — |
| normal | 3 | 1.8 / 4.4 → 1.7 / 2.9 (3.8% / 34.1%) | 10929.4 → 11028.5 | -0.9% | 724.4 → 681.3 | 6.0% | 5.3 → 3.2 (38.5%) |
| large | 0.75 | 1.9 / 4.0 → — | 8179.3 → — | — | 701.5 → — | — | 5.6 → — |
| large | 1 | 2.0 / 4.9 → — | 9886.4 → — | — | 767.0 → — | — | 8.7 → — |
| large | 1.25 | 2.1 / 4.9 → — | 11019.1 → — | — | 746.5 → — | — | 8.7 → — |
| large | 1.5 | 2.1 / 5.1 → — | 11622.2 → — | — | 768.4 → — | — | 8.7 → — |
| large | 1.75 | 2.1 / 5.4 → — | 11635.1 → — | — | 758.3 → — | — | 8.7 → — |
| large | 2 | 2.2 / 5.8 → — | 11651.7 → — | — | 721.8 → — | — | 8.7 → — |
| large | 2.25 | 2.2 / 5.5 → — | 11744.8 → — | — | 807.0 → — | — | 8.7 → — |
| large | 2.5 | 2.3 / 5.8 → — | 11701.9 → — | — | 791.9 → — | — | 8.7 → — |
| large | 2.75 | 2.4 / 5.8 → — | 11756.8 → — | — | 777.4 → — | — | 8.7 → — |
| large | 3 | 2.4 / 7.0 → 2.4 / 4.7 (-0.8% / 32.9%) | 11803.9 → 11667.3 | 1.2% | 788.9 → 758.2 | 3.9% | 8.8 → 3.9 (56.1%) |
| veryLarge | 0.75 | 2.6 / 6.0 → — | 10118.1 → — | — | 767.6 → — | — | 8.7 → — |
| veryLarge | 1 | 2.7 / 6.3 → — | 11731.0 → — | — | 827.5 → — | — | 8.8 → — |
| veryLarge | 1.25 | 3.0 / 7.4 → — | 12011.4 → — | — | 828.9 → — | — | 12.4 → — |
| veryLarge | 1.5 | 3.0 / 7.6 → — | 10998.7 → — | — | 785.7 → — | — | 15.1 → — |
| veryLarge | 1.75 | 3.1 / 7.7 → — | 11823.8 → — | — | 825.9 → — | — | 15.3 → — |
| veryLarge | 2 | 3.2 / 7.5 → — | 11772.7 → — | — | 843.0 → — | — | 15.1 → — |
| veryLarge | 2.25 | 3.2 / 7.7 → — | 11914.7 → — | — | 814.1 → — | — | 15.2 → — |
| veryLarge | 2.5 | 3.3 / 8.2 → — | 11938.3 → — | — | 846.7 → — | — | 15.0 → — |
| veryLarge | 2.75 | 3.6 / 8.4 → — | 11882.2 → — | — | 833.1 → — | — | 15.3 → — |
| veryLarge | 3 | 3.6 / 8.2 → 3.2 / 5.6 (11.5% / 31.7%) | 11990.7 → 11639.2 | 2.9% | 823.1 → 720.1 | 12.5% | 15.1 → 3.7 (75.3%) |
| huge | 0.75 | 3.3 / 8.7 → — | 11498.7 → — | — | 793.4 → — | — | 15.6 → — |
| huge | 1 | 3.8 / 9.6 → — | 12347.6 → — | — | 850.8 → — | — | 15.1 → — |
| huge | 1.25 | 3.9 / 9.7 → — | 12325.3 → — | — | 805.3 → — | — | 15.2 → — |
| huge | 1.5 | 4.2 / 10.0 → — | 12250.1 → — | — | 822.4 → — | — | 15.2 → — |
| huge | 1.75 | 4.6 / 13.2 → — | 12242.0 → — | — | 825.1 → — | — | 15.6 → — |
| huge | 2 | 4.4 / 10.5 → — | 12267.4 → — | — | 827.6 → — | — | 15.8 → — |
| huge | 2.25 | 4.6 / 10.7 → — | 12514.3 → — | — | 830.3 → — | — | 15.7 → — |
| huge | 2.5 | 4.9 / 10.8 → — | 12444.9 → — | — | 830.1 → — | — | 15.5 → — |
| huge | 2.75 | 5.8 / 16.2 → — | 12604.7 → — | — | 806.6 → — | — | 15.6 → — |
| huge | 3 | 5.2 / 10.4 → 4.1 / 7.5 (20.6% / 27.9%) | 12550.1 → 11948.7 | 4.8% | 823.8 → 759.7 | 7.8% | 15.5 → 5.5 (64.9%) |
| gigantic | 0.75 | 5.7 / 15.7 → — | 12429.4 → — | — | 852.1 → — | — | 16.8 → — |
| gigantic | 1 | 6.3 / 14.3 → — | 12744.4 → — | — | 889.3 → — | — | 16.1 → — |
| gigantic | 1.25 | 7.5 / 24.1 → — | 12815.8 → — | — | 883.8 → — | — | 15.7 → — |
| gigantic | 1.5 | 7.5 / 16.1 → — | 13178.1 → — | — | 895.1 → — | — | 17.0 → — |
| gigantic | 1.75 | 8.3 / 18.3 → — | 13123.9 → — | — | 900.7 → — | — | 26.4 → — |
| gigantic | 2 | 9.7 / 28.4 → — | 13173.8 → — | — | 911.7 → — | — | 28.8 → — |
| gigantic | 2.25 | 9.6 / 17.7 → — | 13515.0 → — | — | 869.2 → — | — | 28.8 → — |
| gigantic | 2.5 | 9.6 / 18.7 → — | 13289.9 → — | — | 907.2 → — | — | 29.5 → — |
| gigantic | 2.75 | 10.0 / 18.8 → — | 13192.5 → — | — | 908.3 → — | — | 29.5 → — |
| gigantic | 3 | 9.6 / 18.6 → 8.0 / 15.2 (17.0% / 18.3%) | 13054.0 → 13152.1 | -0.8% | 882.8 → 797.5 | 9.7% | 30.6 → 5.9 (80.7%) |
<!-- END:RESOURCE_TABLE -->

## Serwerowa weryfikacja pełnych rozgrywek

`replays.json`: ten sam pełny legalny replay seed=1 dla danej mapy i prędkości,
mediana trzech weryfikacji każdej wersji, naprzemienna kolejność. Porównano całe
podsumowania, w tym wynik i status. Czas CPU Node nie obejmuje sieci i SQL;
lokalny pomiar nie potwierdza produkcyjnych limitów Cloudflare Free.
Scena bez akcji z macierzy browser jest mierzona oddzielnie w plikach JSON.

<!-- GENERATED:REPLAY_TABLE -->
| Mapa | × | Wynik / zdarzenia | Replay wall [ms] | Poprawa | Replay CPU [ms] | Poprawa |
| --- | ---: | --- | ---: | ---: | ---: | ---: |
| normal | 0.75 | won, 10727 pkt / 2462 | 264.6 → 194.7 | 26.4% | 344.0 → 282.0 | 18.0% |
| normal | 1 | won, 10729 pkt / 2135 | 235.8 → 155.8 | 33.9% | 250.0 → 157.0 | 37.2% |
| normal | 1.25 | won, 10746 pkt / 1934 | 227.8 → 178.5 | 21.6% | 266.0 → 203.0 | 23.7% |
| normal | 1.5 | won, 10751 pkt / 1743 | 212.2 → 149.9 | 29.4% | 204.0 → 156.0 | 23.5% |
| normal | 1.75 | won, 10789 pkt / 1673 | 248.1 → 163.5 | 34.1% | 250.0 → 172.0 | 31.2% |
| normal | 2 | won, 10808 pkt / 1576 | 244.1 → 167.0 | 31.6% | 250.0 → 157.0 | 37.2% |
| normal | 2.25 | lost, 1886 pkt / 505 | 56.5 → 30.2 | 46.5% | 78.0 → 31.0 | 60.3% |
| normal | 2.5 | lost, 2754 pkt / 658 | 80.6 → 57.0 | 29.3% | 79.0 → 62.0 | 21.5% |
| normal | 2.75 | lost, 1713 pkt / 437 | 52.9 → 25.1 | 52.6% | 62.0 → 16.0 | 74.2% |
| normal | 3 | lost, 1725 pkt / 438 | 51.9 → 22.9 | 55.9% | 47.0 → 31.0 | 34.0% |
| large | 0.75 | won, 12583 pkt / 3250 | 315.1 → 225.4 | 28.5% | 328.0 → 218.0 | 33.5% |
| large | 1 | won, 12594 pkt / 2796 | 327.6 → 234.7 | 28.4% | 328.0 → 234.0 | 28.7% |
| large | 1.25 | won, 12598 pkt / 2474 | 339.8 → 242.7 | 28.6% | 344.0 → 250.0 | 27.3% |
| large | 1.5 | won, 12613 pkt / 2236 | 346.9 → 277.2 | 20.1% | 360.0 → 266.0 | 26.1% |
| large | 1.75 | won, 12630 pkt / 2060 | 355.6 → 245.4 | 31.0% | 359.0 → 250.0 | 30.4% |
| large | 2 | won, 12664 pkt / 1930 | 362.1 → 247.8 | 31.6% | 358.0 → 250.0 | 30.2% |
| large | 2.25 | won, 12700 pkt / 1835 | 369.0 → 257.0 | 30.4% | 375.0 → 250.0 | 33.3% |
| large | 2.5 | won, 12716 pkt / 1684 | 418.5 → 249.9 | 40.3% | 437.0 → 250.0 | 42.8% |
| large | 2.75 | lost, 2154 pkt / 582 | 71.6 → 42.3 | 40.9% | 78.0 → 46.0 | 41.0% |
| large | 3 | lost, 3355 pkt / 810 | 142.3 → 84.5 | 40.6% | 141.0 → 79.0 | 44.0% |
| veryLarge | 0.75 | won, 14520 pkt / 3876 | 426.3 → 303.9 | 28.7% | 437.0 → 297.0 | 32.0% |
| veryLarge | 1 | won, 14518 pkt / 3335 | 459.8 → 310.1 | 32.6% | 454.0 → 312.0 | 31.3% |
| veryLarge | 1.25 | won, 14522 pkt / 2941 | 457.9 → 333.0 | 27.3% | 469.0 → 328.0 | 30.1% |
| veryLarge | 1.5 | won, 14536 pkt / 2665 | 510.0 → 334.7 | 34.4% | 500.0 → 344.0 | 31.2% |
| veryLarge | 1.75 | won, 14555 pkt / 2462 | 501.5 → 348.9 | 30.4% | 500.0 → 343.0 | 31.4% |
| veryLarge | 2 | won, 14579 pkt / 2308 | 503.0 → 340.5 | 32.3% | 500.0 → 344.0 | 31.2% |
| veryLarge | 2.25 | won, 14628 pkt / 2172 | 515.3 → 346.4 | 32.8% | 516.0 → 344.0 | 33.3% |
| veryLarge | 2.5 | won, 14634 pkt / 2047 | 563.0 → 359.2 | 36.2% | 562.0 → 359.0 | 36.1% |
| veryLarge | 2.75 | won, 14677 pkt / 1960 | 532.6 → 378.7 | 28.9% | 532.0 → 375.0 | 29.5% |
| veryLarge | 3 | won, 14631 pkt / 1829 | 527.4 → 352.8 | 33.1% | 531.0 → 359.0 | 32.4% |
| huge | 0.75 | won, 16449 pkt / 4549 | 550.5 → 419.7 | 23.8% | 547.0 → 421.0 | 23.0% |
| huge | 1 | won, 16463 pkt / 3939 | 607.4 → 425.7 | 29.9% | 609.0 → 437.0 | 28.2% |
| huge | 1.25 | won, 16463 pkt / 3492 | 628.8 → 443.8 | 29.4% | 625.0 → 438.0 | 29.9% |
| huge | 1.5 | won, 16480 pkt / 3172 | 651.3 → 472.8 | 27.4% | 641.0 → 468.0 | 27.0% |
| huge | 1.75 | won, 16506 pkt / 2922 | 661.9 → 444.5 | 32.8% | 672.0 → 453.0 | 32.6% |
| huge | 2 | won, 16534 pkt / 2726 | 668.8 → 462.3 | 30.9% | 672.0 → 468.0 | 30.4% |
| huge | 2.25 | won, 16540 pkt / 2532 | 673.9 → 461.6 | 31.5% | 672.0 → 469.0 | 30.2% |
| huge | 2.5 | lost, 2670 pkt / 890 | 146.6 → 101.8 | 30.6% | 140.0 → 94.0 | 32.9% |
| huge | 2.75 | won, 16537 pkt / 2261 | 716.4 → 498.9 | 30.4% | 704.0 → 500.0 | 29.0% |
| huge | 3 | lost, 2786 pkt / 848 | 128.8 → 95.3 | 26.0% | 125.0 → 94.0 | 24.8% |
| gigantic | 0.75 | won, 20237 pkt / 5918 | 944.9 → 659.2 | 30.2% | 954.0 → 656.0 | 31.2% |
| gigantic | 1 | won, 20247 pkt / 5124 | 1072.7 → 708.5 | 34.0% | 1078.0 → 718.0 | 33.4% |
| gigantic | 1.25 | won, 20258 pkt / 4586 | 1128.7 → 733.5 | 35.0% | 1125.0 → 735.0 | 34.7% |
| gigantic | 1.5 | won, 20258 pkt / 4132 | 1137.7 → 755.0 | 33.6% | 1125.0 → 734.0 | 34.8% |
| gigantic | 1.75 | won, 20275 pkt / 3790 | 1177.6 → 763.7 | 35.1% | 1171.0 → 766.0 | 34.6% |
| gigantic | 2 | won, 20300 pkt / 3546 | 1183.4 → 800.1 | 32.4% | 1187.0 → 797.0 | 32.9% |
| gigantic | 2.25 | won, 20304 pkt / 3333 | 1198.3 → 798.7 | 33.3% | 1188.0 → 781.0 | 34.3% |
| gigantic | 2.5 | won, 20321 pkt / 3182 | 1218.1 → 827.0 | 32.1% | 1218.0 → 828.0 | 32.0% |
| gigantic | 2.75 | won, 20337 pkt / 3043 | 1232.9 → 817.8 | 33.7% | 1250.0 → 813.0 | 35.0% |
| gigantic | 3 | won, 20362 pkt / 2936 | 1243.0 → 818.7 | 34.1% | 1235.0 → 813.0 | 34.2% |
<!-- END:REPLAY_TABLE -->

## Regresje

| Zestaw | Wynik końcowy |
| --- | --- |
| npm test — dotychczasowe i nowe regresje | 90/90 |
| test:balance | 2/2 |
| test:netlify | 5/5 |
| test:hosting | 4/4 |
| test:durable | 3/3 |
| test:migration | 1/1, baza izolowana |
| test:free | 4/4 |
| HTTP Netlify / pięć map / Worker Free | 1/1 + 1/1 + 1/1, localhost |
| HTTP Durable Object, SQL, oszustwa i restarty | 1/1 |
| test:durable:performance | 1/1 + 8 dotychczasowych scenariuszy; w tym 1/24 h |
| Przeglądarka — ostateczny renderer | OK: 15 układów, ranking, 4 warianty mobile, brak pageerror |
| Równoważność stanu sprzed zmiany | 50 kombinacji × 4 snapshoty, w npm test |
| Pełne legalne replay przed/po | 50 kombinacji, 300 weryfikacji; identyczne podsumowania |
| Pomiar FPS/RAM/CPU | przed 50/50, po 5 kontrolowanych przy 3×; pozostałe niepotwierdzone |
| Sass, build, oba dry-run Cloudflare | OK; bez publikacji |
| Zdalny Cloudflare QA | SKIP: brak konfiguracji QA, bez wdrażania |
| git diff --check | OK |

Pierwsza rozszerzona próba obrazu zakończyła się błędem diagnostyki, a kolejne
wykazały zmianę rasteryzacji eksperymentalnej warstwy. Wycofano cały eksperyment
i ponowiono oryginalny zestaw przeglądarkowy z wynikiem poprawnym. Historię
przebiegów zachowano w regressions.json. Kontrolna seria natywnego replay
odbyła się przed znaczną zmianą obciążenia systemu, oddzielnie od regresji.

## Zmienione pliki tej optymalizacji

- `js/war_logic.js`, `js/runtime.js` — kolizje, bufory i zegar.
- `js/game_view.js` — cache widoków, odczyty layoutu, synchronizacja i pula.
- `server/engine.mjs` — zgodność konkretnego poprzedniego hasha reguł.
- `tests/performance-matrix.mjs`, `tests/replay-performance-matrix.mjs` — pomiary.
- `tests/optimization.test.mjs`, `tests/optimization-probe.mjs`,
  `tests/fixtures/optimization-baseline.json` — równoważność i regresje cache/puli.
- `tests/balance-simulation.cjs` — opcjonalna prędkość symulacji, domyślnie nadal 1×.
- `scripts/report-optimization.mjs` — generowanie tabel ze wszystkich próbek.
- `package.json` — polecenia testów; bez nowych zależności.
- `reports/optimization/*` — pełne pomiary i niniejszy raport.
- Dotychczasowe raporty `maps-performance.json`, `maps-winning-replays.json`,
  `free-performance.json`, `durable-local-performance.json` oraz zrzuty w `maps/`
  mogą być odświeżone przez ponowione zestawy regresji.

Pliki SCSS/CSS i test przeglądarkowy nie zawierają odrzuconej warstwy. Nie zmieniano
konfiguracji hostingów, migracji bazy ani grafik. Wyniki wskazują pogorszenie
średniego FPS w części prób (m.in. Duża −11,7%); nie ma podstaw do potwierdzenia
wymogu „bez pogorszenia mniejszych map”. Wobec późniejszej zmiany obciążenia
nie rozstrzygnięto, jaka część tej różnicy wynika z kodu, a jaka z warunków pracy
komputera. To jawne niespełnione kryterium odbioru, mimo poprawy kosztu symulacji.

## Powtórzenie

1. `npm run test:performance:matrix -- after` — build i 50 scenariuszy.
2. `npm run test:optimization` — wzorce stanu i cache widoków.
3. `npm test`, pozostałe zestawy z tabeli regresji.
4. Do porównania dwóch wersji pełnych replay przed zmianą zachowaj wygenerowany
   `server/generated/game-runtime.mjs` poza katalogiem generowanym; potem ustaw
   `FARMWARS_BASELINE_RUNTIME` na tę kopię i uruchom
   `npm run test:performance:replays`. W tej sesji kopia była w ignorowanym
   `.wrangler/optimization-baseline/`; nie zawiera danych ani sekretów bazy.

Opcjonalne filtry pomiaru: `FARMWARS_PERF_MAPS=gigantic`,
`FARMWARS_PERF_SPEEDS=3`. Wyniki wszystkich kombinacji wymagają braku filtrów.
`FARMWARS_BROWSER_PATH` wybiera lokalny Chrome/Edge. Nie pobieramy przeglądarki.
