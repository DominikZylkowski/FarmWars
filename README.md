# FarmWars

Przed nową grą można wybrać jedną z pięciu map: od Normalnej 5 × 10 do
Gigantycznej 10 × 20. Telefony i tablety uruchamiają wyłącznie Normalną.
Rankingi są rozdzielone według mapy. Raport implementacji i pomiarów:
[reports/map-sizes.md](reports/map-sizes.md).

Nowy backend wymaga addytywnej migracji `0002_map_sizes.sql`; lokalny
`npm run dev` stosuje ją automatycznie. Nie wykonano jej na produkcji.

Polska gra tower defense działająca na Netlify i Cloudflare Workers. Frontend to HTML,
JavaScript i SCSS. Netlify obsługuje pełny backend online. Domyślne wdrożenie
Cloudflare Free uruchamia grę z zapisem lokalnym: pełny replay online nie ma
potwierdzonej zgodności z limitem 10 ms CPU. Adapter online i wspólna baza
pozostają w kodzie, ale nie są domyślnym backendem Cloudflare Free.
Konfiguracja obu hostingów: [HOSTING_SETUP.md](HOSTING_SETUP.md).

Osobny lokalny prototyp pełnego zapisu online: `wrangler.prototype.jsonc` i
`npm run dev:cloudflare:prototype`. Przenosi weryfikację do SQLite-backed
Durable Object Free. Nie zastępuje produkcji i nie jest automatycznie publikowany.

## Uruchomienie

Wymagany Node.js >=22.12. W katalogu projektu:

```powershell
npm ci
npm run build
npm run dev
```

Otwórz `http://localhost:8888`. Polecenie uruchamia Netlify CLI w trybie offline
oraz stosuje migrację do jego lokalnej bazy. Dane developerskie pozostają w
`.netlify/`. Ctrl+C zatrzymuje serwer. Zmiany frontendu wymagają ponownego builda.
`npm run sass-compile` kompiluje SCSS, a `npm run watch` obserwuje style.

## Rozgrywka

Zbieraj trawę i kamień, sadź drzewa, buduj kamieniołomy i obronę domu.
Drzewa i kamieniołomy produkują surowce. Producenci i armaty mają pięć poziomów.
Płoty i murki można naprawiać; rozbiórka zwraca 25% ceny zakupu.
Dziesięć fal obejmuje zwykłych przeciwników, bossów i coraz liczniejszych Masterów.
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
bieżącej sesji, a API udostępnia pełną historię tej sesji.
Cookie sesji trwa 30 dni. Usunięcie cookie lub jego wygaśnięcie odłącza dostęp
do prywatnej historii; nie jest to system kont użytkowników.

## Pliki

- `js/config.js`, `runtime.js`, `score.js`, `game_model.js`, `war_logic.js` —
  wspólny silnik i aktualne reguły gry; backend wykonuje te same źródła.
- `js/main.js`, `game_view.js` — dotychczasowy interfejs i rysowanie.
- `js/replay_client.js` — rejestrowanie akcji i wznowienie dowodu partii.
- `js/ranking.js`, `ranking_ui.js` — zapis i tabela rankingu.
- `netlify/functions/api.mjs` — API sesji, startu, wyników i historii.
- `server/` — wspólne API, odtwarzanie gry, wyniki i transakcje.
- `netlify/server/` — adapter PostgreSQL Netlify i interfejs diagnostyczny Node.
- `cloudflare/` — Worker, zasoby statyczne i adapter PostgreSQL przez Hyperdrive.
- `scripts/build-engine.mjs` — generowanie wspólnego modułu silnika bez eval i VM.
- `wrangler.jsonc` — konfiguracja Cloudflare Workers i Hyperdrive.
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
