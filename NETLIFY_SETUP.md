# FarmWars — Netlify

> Raport historyczny z 25 listopada 2026. Bieżąca implementacja działa także
> na Cloudflare Workers. Aktualne instrukcje, ograniczenia sesji oraz konfiguracja
> wspólnej bazy i automatycznych wdrożeń: [HOSTING_SETUP.md](HOSTING_SETUP.md).
> Poniższe historyczne stany produkcji i podglądu nie są bieżącym audytem konta.

Stan: 25 listopada 2026. Projekt jest przeznaczony do Netlify Functions
(Node.js) i Netlify Database (PostgreSQL). Strona i instancja bazy pozostały
te same: `fabulous-medovik-44941b`.

## Implementacja

- Jedna gra i jeden aktualny zestaw reguł. Przeglądarka i serwer wykonują
  `config.js`, `runtime.js`, `score.js`, `game_model.js`, `war_logic.js`.
- Zachowano wszystkie obecne budynki i poziomy, automatyczną produkcję,
  ulepszenia, naprawy, rozbiórkę, dziesięć fal, Masterów, sekret i punktację.
  Nie zmieniono stawek, cen, grafik, stylów ani struktury interfejsu.
- `replay_client.js` zapisuje udane akcje i aktywny czas. Początek partii
  otrzymuje z serwera losowe ziarno. Końcowy zapis jest odtwarzany na serwerze:
  surowce, zakup, trafienia i koniec partii wynikają z reguł, a nie z deklaracji
  punktów klienta. Wpis dostaje `validationLevel=replay_verified`.
- Odtwarzanie po stronie serwera zastępuje ciągłą synchronizację. Nie ma
  pollingu ani zapytań na klatkę, strzał, kliknięcie, przyrost surowca czy pauzę.
  Zapis lokalny zachowuje również rejestr akcji potrzebny po przeładowaniu.
- Ranking i historia zachowują zakres sesji. Różni gracze mają oddzielne cookie;
  dla każdej nazwy tabela wybiera najlepszy wynik. Nie jest to system kont.
- Sesja ma losowy token HttpOnly, SameSite=Strict, Secure na HTTPS i okres
  30 dni. Baza przechowuje hash tokenu, nie jego jawny tekst.
- API używa parametryzowanych zapytań, CSRF, kontroli pochodzenia, limitów
  żądań IP/sesji i transakcji. Równoległe zapisy blokują wiersz partii;
  identyczne ponowienie nie tworzy duplikatu, inna treść zwraca konflikt 409.
- Serwer weryfikuje również czas od rozpoczęcia partii. Nielegalny lub
  niezakończony przebieg jest odrzucany. Akceptowany jest rejestr do 20 000
  akcji, do 24 godzin aktywnego czasu i do 2 MB żądania; wykonanie replay ma
  limit 8 sekund. To limity ochrony usługi. Wykrycie automatyzacji klikania
  nie jest gwarantowane — serwer potwierdza legalność mechanik i punktów.
- Zmiana źródeł silnika daje nowy hash reguł. Partia rozpoczęta na innej wersji
  nie jest cicho przeliczana według nowych reguł; zapis otrzymuje 409.

## Uporządkowane pliki

Usunięto aktywny wcześniejszy backend, jego schematy, importer/eksporter,
sterownik bazy, testy poprzedniej technologii, osobny historyczny silnik,
klienta cyklicznej synchronizacji oraz nieaktualne przekierowania.
Dotychczasowa notatka z prac została przeniesiona do kopii archiwalnej.
`README.md`, `.env.example`, `AGENTS.md`, `package.json` i plik blokady zależności
opisują bieżący projekt. Nie ma importowania dawnych wyników.

Kopia stanu przed czyszczeniem znajduje się w:

```text
C:\Users\zylko\Desktop\Gra w HTML\private-backups\before-netlify-only-20261125
```

Jest poza `dist/` i poza Gitem. Zawiera kod, konfigurację, testy i poprzednie
migracje. Poprzednia lokalna baza developerska została tam zachowana jako
`local-database`, zamiast ją kasować. Starsza kopia `pre-netlify-20261125`
również pozostała prywatna. Żadna z kopii nie jest publikowana.

Najważniejsze aktywne pliki:

| Plik | Zadanie |
| --- | --- |
| `netlify/functions/api.mjs` | Sesje, start, wynik i historia HTTP |
| `netlify/server/engine.mjs` | Uruchomienie wspólnego silnika i weryfikacja przebiegu |
| `netlify/server/results.mjs` | Rejestracja partii, zapis i odczyt wyników |
| `netlify/server/database.mjs` | Oficjalny klient i transakcje PostgreSQL |
| `netlify/server/local-database-lock.mjs` | Serializacja transakcji tylko lokalnego emulatora |
| `netlify/database/migrations/0001_initial.sql` | Czysty schemat początkowy |
| `js/replay_client.js` | Rejestr akcji, start i wznowienie dowodu partii |
| `scripts/dev.mjs` | Pojedyncze netlify dev i migracje lokalnej bazy |
| `scripts/netlify-audit.mjs` | Kontrole stanu, testy i administracja izolowanym podglądem |

`netlify.toml` publikuje tylko `dist/`, pakuje funkcję z wymaganymi źródłami
silnika i kieruje `/api/ranking` do funkcji. `build-static.cjs` odtwarza katalog
publiczny z jawnej listy. Sekrety i źródłowe migracje nie trafiają do `dist/`.

## Baza i migracje

Przed połączeniem migracji odczytano pełną listę zdalnych gałęzi przez Netlify
API: istniała tylko `production`. Nie miała zastosowanych migracji ani tabel
publicznych. Potwierdzono również rzeczywiste połączenie read-only do tej
chmurowej bazy. Raport odczytu zapisano w prywatnej kopii projektu.

Trzy nieużyte migracje zastąpiono jedną: `0001_initial.sql`. Schemat zawiera
wyłącznie:

1. `game_sessions` — sesje, tokeny i CSRF.
2. `game_runs` — ziarno, reguły, własność partii, nazwa i zweryfikowane podsumowanie.
3. `api_rate_limits` — wspólne limity żądań instancji Functions.

Nie ma tabel przykładowych, nieużywanych ustawień, osobnych reguł historycznych
ani dodatkowych kopii statystyk. Podsumowanie wyniku zawiera statystyki w JSONB.
Nie usuwano instancji Netlify Database i nie resetowano żadnej zdalnej bazy.

Migracje umieszcza się w `netlify/database/migrations/`. Netlify dostarcza je
w wewnętrznym pakiecie wdrożenia, a stosuje przed jego publikacją. Lokalne
`netlify database migrations apply` dotyczy lokalnej bazy — nie należy zakładać,
że migruje produkcję. Podczas tego testu wdrożenie CLI czekało w stanie
`processed`; wykonano oficjalną operację `runSiteDatabaseMigrations` dla
zweryfikowanego identyfikatora podglądu. Operacja dotyczyła wyłącznie osobnej
gałęzi testowej i zakończyła przetwarzanie wdrożenia.

Źródła: [migracje Netlify](https://docs.netlify.com/build/data-and-storage/netlify-database/migrations/),
[CLI](https://docs.netlify.com/build/data-and-storage/netlify-database/cli/),
[klient i transakcje](https://docs.netlify.com/build/data-and-storage/netlify-database/api/).
Aktualny schemat operacji dostarcza też zainstalowany oficjalny klient CLI.

## Uruchamianie i koszty

```powershell
npm ci
npm run build
npm run dev
```

Node.js >=22.12. Po komunikacie „Lokalny PostgreSQL gotowy” otwórz
`http://localhost:8888`. `scripts/dev.mjs` odczytuje wyłącznie lokalne połączenie
uruchomionego CLI i stosuje do niego migracje. Odrzuca adres chmurowy.
Nie kopiuje sekretów do frontendu i nie wymaga produkcyjnej bazy do pracy.

Zwykła partia wymaga sesji i startu, a po zakończeniu zapisu i odczytu historii.
Historia jest buforowana w przeglądarce przez 30 sekund i unieważniana po zapisie.
Nie uruchamia się funkcji w odstępach czasu podczas grania. Renderowanie
pozostaje płynne, ponieważ działa lokalnie ten sam silnik. LocalStorage
nadal obsługuje ustawienia szybkości, samouczek i wznowienie.
Nie zmieniono planu hostingowego, limitów autoskalowania ani płatnych ustawień.

## API

Wspólny adres: `/api/ranking?action=…`.

| Operacja | Metoda i dane | Odpowiedź |
| --- | --- | --- |
| `session` | POST `{}` | `{csrf}` i cookie |
| `start` | POST `{clientRunId,gameSpeed}` | `{runId,seed,gameSpeed,rulesVersion}` |
| `result` | POST `{runId,nickname,replay:{events,endMs}}` | `{saved:true}` |
| `history` | GET, opcjonalnie `offset` | `{results,nextOffset}` |

Start i wynik wymagają `X-CSRF-Token`. Historia jest stronicowana po 100 wyników.
Klient nie otrzymuje połączenia do bazy. Kod szczegółowego błędu SQL i sekrety
nie pojawiają się w odpowiedziach. Niedostępność usługi daje 503, brak sesji 401,
obca partia 404, nielegalny replay 422, przekroczenie limitu 429 z Retry-After.

## Odizolowane wdrożenie

- Projekt: `fabulous-medovik-44941b`, bez tworzenia nowej strony.
- Gałąź bazy: `codex-clean-farmwars-20261125`.
- Wdrożenie końcowe: `6b06d2d090c2151fce9abcb8`, typ nieprodukcyjny.
- [Podgląd gry](https://codex-clean-farmwars-20261125--fabulous-medovik-44941b.netlify.app).
- [Wdrożenie w panelu](https://app.netlify.com/projects/fabulous-medovik-44941b/deploys/6b06d2d090c2151fce9abcb8).

Na gałęzi testowej istnieją trzy nowe tabele, a `0001_initial` jest zastosowana.
Produkcja pozostała pusta, z zerem zastosowanych migracji. Nie przeniesiono
wyników ani rekordów użytkowników. Gałąź testowa zawiera wyłącznie nowe dane QA.

Podgląd ma włączoną ochronę logowaniem Netlify. Żądanie bez zalogowania zwraca
401 „Login Redirect” jeszcze przed funkcją. Nie wyłączano tej ochrony ani nie
zmieniano uprawnień strony. Do obejrzenia podglądu użyj konta Netlify z dostępem
do tego projektu.

## Testy

- `npm test`: 76/76 regresji mechanik, UI, szybkości, zapisów i klienta replay.
- `npm run test:balance`: 2/2; nie zmieniono wyników strategii rozwoju.
- `npm run test:netlify`: 5/5; aktualny silnik, Masterzy, pełna legalna wygrana
  dziesięciu fal i identyczne punkty po replay, nielegalne akcje, manipulacja
  czasem, zmiany szybkości, pauza i wznowienie rejestru po przeładowaniu,
  PostgreSQL, sesje, CSRF, równoległe retry, historia i bezpieczna awaria bazy.
- Lokalny `test:netlify:http`: 1/1 przez rzeczywiste netlify dev i PostgreSQL;
  obejmuje również realny czas partii, odrzucenie fałszywego podsumowania,
  izolację graczy i prywatność plików.
- `npm run build` i `git diff --check`: zaliczone. Automatycznie porównano
  bieżącą konfigurację z kopią sprzed czyszczenia: identyczne reguły, ceny,
  mapowania grafik i geometria wylotów armat; HTML różni się tylko ścieżką
  skryptu sieciowego. Style i zasoby nie mają zmian.
- `npm audit --omit=dev`: zero zgłoszonych podatności produkcyjnych.
  Pozostaje 12 umiarkowanych zgłoszeń zależności narzędziowych Netlify CLI;
  nie stosowano wymuszonego cofania CLI do starej wersji.
- Chmurowy PostgreSQL: zaliczone rzeczywiste połączenie, utworzenie trzech tabel,
  sesje, równoległy start, pełny legalny replay, transakcje, blokady wiersza,
  równoległe retry wyniku, jego odczyt i izolacja sesji. Wykorzystano ten sam
  handler HTTP i oficjalnego klienta z połączeniem osobnej gałęzi chmurowej.
  Jest to test backendu z chmurą, nie zaliczenie zewnętrznego HTTP podglądu.
- Zewnętrzne HTTP podglądu: dostęp zatrzymany przez ochronę logowaniem Netlify
  (401 przed funkcją); tego scenariusza nie oznaczono jako zaliczony.
- Przeglądarka na localhost: zaliczone start z serwerowym ziarnem, samouczek,
  zbieranie, pauza Escape, wznowienie po przeładowaniu oraz wygląd przy
  szerokościach 1280 i 844 pikseli. W odczytanych logach nie było błędów JS.
  Nie wykonano pełnej ręcznej partii na fizycznym telefonie.

W drugim terminalu przy uruchomionym serwerze lokalnym:

```powershell
$env:FARMWARS_TEST_URL = 'http://localhost:8888'
npm run test:netlify:http
```

Test działa około minuty, ponieważ celowo nie fałszuje zegara. Bez tej zmiennej
jest pomijany. Zewnętrzny HTTP podglądu wymaga dodatkowo zalogowania Netlify;
nie zalicza się strony logowania jako pozytywnego testu API.

## Pozostałe czynności przed produkcją

1. Obejrzyj podgląd po zalogowaniu do Netlify i zaakceptuj przygotowaną wersję.
2. W panelu istniejącego projektu sprawdź Build command `npm run build`,
   Publish directory `dist` i Node.js 22. Konfiguracja Functions jest w pliku.
3. Nie twórz kolejnej bazy i nie konfiguruj ręcznie sekretów połączenia.
   `@netlify/database` otrzymuje je automatycznie dla właściwej gałęzi.
4. Dopiero po osobnej zgodzie opublikuj bieżące źródła jako produkcję.
   Nie publikuj samego katalogu `dist/` metodą przeciągnięcia plików.
5. Migracja `0001_initial` ma utworzyć trzy tabele w pustej produkcji przed
   udostępnieniem kodu. Jeśli wdrożenie CLI czeka na migracje, użyj oficjalnej
   operacji dla identyfikatora tego wdrożenia dopiero w ramach zgody na publikację.
6. Sprawdź sesję, start, zapis wyniku i ranking na docelowej domenie.
   Cookie podglądu nie przenosi się między subdomenami — produkcja zaczyna od zera.
7. Po zakończeniu oceny można osobno usunąć testową gałąź i testowe dane
   w panelu; nie zrobiono tego w ramach bieżącego zadania.

Nie wykonano produkcyjnej publikacji, migracji produkcyjnej, resetowania
zdalnej bazy ani zmiany planu. Przed wysłaniem kodu na gałąź produkcyjną
sprawdź automatyczne publikowanie w panelu — push może uruchomić je samodzielnie.
