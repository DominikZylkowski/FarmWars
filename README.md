# FarmWars

Przed nową grą można wybrać jedną z pięciu map: od Normalnej 5 × 10 do
Gigantycznej 10 × 20. Telefony i tablety uruchamiają wyłącznie Normalną.
W menu można też wybrać „Bez końca” dla każdej mapy. Tryb klasyczny nadal
kończy się po 10 falach. Tryb bez końca trwa do porażki; od fali 11 dodaje co
rundę 5 zwykłych przeciwników, 5 bossów i jednego Mastera (przed skalowaniem
mapy). HP wszystkich typów rośnie o 5% wartości bazowej co falę od fali 2;
prędkość rośnie tak samo jak w trybie klasycznym, od fali 6. Przygotowania,
ekonomia i nagrody za przeciwników pozostają takie same.
Rankingi są rozdzielone według mapy i trybu. Tryb przypina serwer przy starcie
przez osobny hash reguł w istniejącym polu `rules_version`; wynik klienta nie
może zmienić trybu. Nie wymaga to migracji ani usuwania danych.
Limity bezpiecznego zapisu online: 24 godziny aktywnego czasu partii,
200 000 akcji, 2 MB żądania i 1,9 MB skompaktowanego wejścia zadania.
Od 1000 akcji przeglądarka przechowuje bezstratny, krótszy zapis. Długie partie
są sprawdzane etapowo, ze stanem zapisanym wyłącznie na serwerze. Po zakończeniu
gry cały replay wysyłany jest raz; kolejne żądania przekazują tylko identyfikator
weryfikacji. Podczas samej gry nadal nie ma zapytań z każdą akcją.
„Bez końca” oznacza brak końcowej fali, nie nieograniczony rozmiar replay.
Test ponad 4 h: `npm run test:long:http` (lokalne PostgreSQL i workerd/D1,
bez produkcyjnej bazy). Wyniki: [reports/four-hour-online.json](reports/four-hour-online.json).
Raport implementacji i pomiarów map:
[reports/map-sizes.md](reports/map-sizes.md).

PostgreSQL Netlify wymaga addytywnej migracji `0002_map_sizes.sql`; lokalny
`npm run dev` stosuje ją automatycznie. D1 ma własny schemat w
`cloudflare/d1/migrations/0001_initial.sql`.

Polska gra tower defense działająca na Netlify i Cloudflare Workers. Frontend to HTML,
JavaScript i SCSS. Główne wdrożenie Cloudflare Free ma pełny backend online:
lekki Worker kieruje API do SQLite-backed Durable Object, który wykonuje replay
i zapisuje wynik w D1 `farmwars`. Nie wymaga Hyperdrive, Neon ani Netlify.
Adapter Netlify/PostgreSQL pozostaje dostępny osobno; dane nie są automatycznie
kopiowane pomiędzy D1 a PostgreSQL. Gra otwarta przez HTTP/HTTPS zawsze korzysta z serwera, także ze starym parametrem `?mode=local`. Otwarcie pliku `index.html` bez hostingu pozostaje trybem offline.
Konfiguracja obu hostingów: [HOSTING_SETUP.md](HOSTING_SETUP.md).

Historyczny prototyp PostgreSQL/Hyperdrive pozostaje w `wrangler.prototype.jsonc`.
Produkcja D1 korzysta z `wrangler.jsonc`, `npm run dev:cloudflare` i
`npm run deploy:cloudflare`. Zdalny deploy najpierw stosuje migracje D1.

## Uruchomienie

Wymagany Node.js >=22.12. W katalogu projektu:

```powershell
npm ci
npm run build
npm run dev:cloudflare
```

Otwórz `http://localhost:8787`. Polecenie stosuje migrację do lokalnej D1
i uruchamia lokalny workerd/DO; nie używa produkcyjnej bazy. Dane są w
`.wrangler/`. Alternatywny `npm run dev` nadal uruchamia Netlify/PostgreSQL
na `http://localhost:8888`, z danymi w `.netlify/`. Ctrl+C zatrzymuje serwer.
Zmiany frontendu wymagają ponownego builda.
`npm run sass-compile` kompiluje SCSS, a `npm run watch` obserwuje style.

## Rozgrywka

Siedem szybkich kliknięć lub dotknięć domku na mapie przyznaje sekret
+2500 pkt raz na partię. Logo nie uruchamia sekretu.
Po wygranej lub porażce nowa partia otrzymuje jednorazowy bonus za pozostałe
zapasy: każde pełne 5 nasion = 3 pkt, 5 drewna = 2 pkt, 5 kamienia = 1 pkt.
Surowce liczą się osobno; reszta poniżej kolejnej piątki nie daje punktów.
Bonus nie jest naliczany między falami i nie zużywa surowców. Serwer oblicza
zapasy przez replay, niezależnie od danych wyniku klienta. Rozpoczęte przed
zmianą partie i stare wyniki zachowują dotychczasową punktację.

Zbieraj trawę i kamień, sadź drzewa, buduj kamieniołomy i obronę domu.
Drzewa i kamieniołomy produkują surowce. Producenci i armaty mają pięć poziomów.
Armaty i kamieniołomy można naprawiać za kamień: do 50% maksymalnego HP za 25% kamienia wydanego na budowę i dotychczasowe ulepszenia. Mniejsze uszkodzenie obniża cenę proporcjonalnie; koszt zaokrągla się w górę. Poziom, produkcja i rytm strzałów pozostają zachowane. Murek zastępuje jeż przeciwpancerny z grafikami hedgehog_lvl_1–5: 25/40/60/85/115 HP, ulepszenia za 40/60/90/120 kamienia. Ulepszenie zwiększa HP o różnicę między poziomami, zachowując odniesione obrażenia. Naprawa przywraca do połowy HP za 25% kamienia wydanego na budowę i ulepszenia. Płoty również można naprawiać; rozbiórka zwraca 25% ceny zakupu.
Dziesięć fal obejmuje zwykłych przeciwników, bossów i coraz liczniejszych Masterów.
W nowych partiach przeciwnicy od fali 6 poruszają się o 5% bazowej prędkości
szybciej za każdą kolejną falę (fala 6: +5%, fala 10: +25%). Istniejące zapisy
i rozpoczęte wcześniej partie online zachowują poprzednią regułę ruchu.
Działają dotyk, przeciąganie, skróty 1–5, pauza Escape, samouczek i wznowienie zapisu.
Telefon i tablet wymagają orientacji poziomej.

Wygląd, grafiki, animacje, responsywność, ceny i reguły punktowania pozostają
w dotychczasowych plikach. `js/config.js` jest źródłem konfiguracji aktualnego
balansu. Skryptów w `index.html` nie należy przestawiać.

## Zapis i bezpieczeństwo wyniku

Przed partią serwer nadaje losowe ziarno i identyfikator. Przeglądarka wykonuje
ten sam deterministyczny silnik, którego serwer używa do weryfikacji. Zapis
zawiera akcje gracza i aktywny czas; serwer odtwarza całą partię i oblicza
punktację samodzielnie. Deklarowane przez klienta punkty ani zwycięstwo nie są
podstawą wpisu w rankingu. Weryfikacja obejmuje obecne budynki, ulepszenia,
produkcję, naprawy, rozbiórkę, szybkości, sekret i walkę.

Rozgrywka nie odpytuje cyklicznie API. Zbieranie, budowanie, strzelanie i klatki
animacji nie wykonują zapytań sieciowych. Zapis lokalnej migawki i rejestru akcji
pozwala kontynuować partię po przeładowaniu. Po zakończeniu wpisz nazwę gracza
i wybierz „ZAPISZ WYNIK”. Ranking pokazuje najlepszy wynik każdego profilu
ze wszystkich sesji i komputerów, a API udostępnia także prywatną historię bieżącej sesji.
Po zmianie lub wygaśnięciu cookie gra może odzyskać powiązanie partii z sesją przy użyciu prywatnego losowego identyfikatora z lokalnego zapisu. Publiczny ranking nie ujawnia tego identyfikatora. Zakończona partia pozostaje lokalnie do udanego zapisu wyniku lub świadomego wybrania nowej gry. Cookie sesji trwa 30 dni. Usunięcie cookie lub jego wygaśnięcie odłącza dostęp
do prywatnej historii; nie jest to system kont użytkowników.

Kret obok domu odblokowuje się bezpłatnie po ukończeniu 3. rundy. Zbiera jedną losową kępkę trawy lub złoże kamienia obecne na planszy (całą zawartość złoża). Poziomy 1–5 pracują co 4/3/2/1,5/1 sekundę symulacji; ulepszenia kosztują 40/80/140/220 kamienia. Pauza zatrzymuje zbieranie, zapis zachowuje poziom i czas do następnego zbioru.

## Pliki

- `js/config.js`, `runtime.js`, `score.js`, `game_model.js`, `war_logic.js` —
  wspólny silnik i aktualne reguły gry; backend wykonuje te same źródła.
- `js/main.js`, `game_view.js` — dotychczasowy interfejs i rysowanie.
- `js/replay_client.js` — rejestrowanie akcji i wznowienie dowodu partii.
- `js/ranking.js`, `ranking_ui.js` — zapis i tabela rankingu.
- `netlify/functions/api.mjs` — API sesji, startu, wyników i historii.
- `server/` — wspólne API, odtwarzanie gry, wyniki i transakcje.
- `netlify/server/` — adapter PostgreSQL Netlify i interfejs diagnostyczny Node.
- `cloudflare/` — produkcyjny adapter D1/DO oraz historyczny prototyp PG/Hyperdrive.
- `scripts/build-engine.mjs` — generowanie wspólnego modułu silnika bez eval i VM.
- `wrangler.jsonc` — produkcyjne Workers, SQLite-backed DO i D1.
- `netlify/database/migrations/0001_initial.sql` — jedyna migracja początkowa.
- `styles/scss/`, `assets/` — style i grafiki.
- `tests/` — regresje mechanik i testy API.

Schemat zawiera tylko `game_sessions`, `game_runs` i `api_rate_limits`.
`dist/` powstaje z jawnej listy plików publicznych. Kod serwerowy, migracje,
sekrety i kopie prywatne nie są do niego kopiowane.

## Testy

```powershell
npm test
npm run test:balance
npm run test:netlify
npm run test:hosting
npm run check:cloudflare
npm run test:free
npm run test:performance
npm run test:durable
npm run test:durable:http
npm run test:migration
```

Przy uruchomionym `npm run dev`, w drugim terminalu:

```powershell
$env:FARMWARS_TEST_URL = 'http://localhost:8888'
npm run test:netlify:http
```

Test HTTP zapisuje wyłącznie dane testowe i odczekuje rzeczywisty czas partii
(ok. 50 sekund przy szybkości 3×), aby sprawdzić także ochronę przed manipulacją
zegarem. Wskazanie produkcyjnego adresu jest blokowane. Brak adresu oznacza
jawne pominięcie testu, a nie zaliczenie.

Aktualne kroki publikacji: [HOSTING_SETUP.md](HOSTING_SETUP.md).
Historyczny raport wdrożenia Netlify: [NETLIFY_SETUP.md](NETLIFY_SETUP.md).
