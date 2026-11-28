# FarmWars — Cloudflare Free: D1 i Durable Objects

## Bieżące wdrożenie: nowa, czysta baza D1

Aktualny `wrangler.jsonc` publikuje **pełne API online**, bez Hyperdrive,
Neon i Netlify. Baza `farmwars` ma ID `96bf7080-dbd0-4055-a5cd-12a7cfa6b914`
z panelu właściciela. ID nie jest hasłem. Binding to `DB`; klasa
`D1ReplayVerifier` używa SQLite-backed Durable Objects z migracją `d1-v1`.
Router tylko przekazuje żądanie; JSON, sesje, SQL i pełny replay są liczone w DO.
Nie ustawiono płatnego limitu CPU. Obowiązują limity darmowych planów D1/DO/Workers.

### Ustawienia Workers Builds

**Workers & Pages → farmwars → Settings → Build**:

| Pole | Wartość |
| --- | --- |
| Production branch | `master` |
| Build command | `npm run build` |
| Deploy command | `npx wrangler d1 migrations apply DB --remote && npx wrangler deploy` |

Nie dodawaj `CLOUDFLARE_HYPERDRIVE_ID`, połączenia PostgreSQL ani hasła bazy.
Native Workers Builds korzysta ze swojego uwierzytelniania Cloudflare. Następnie
wybierz **Retry build**. Jeśli wcześniejszy ręczny token nie ma uprawnień D1,
konieczne będzie nadanie przez właściciela odpowiedniego dostępu lub użycie
automatycznego uwierzytelniania Workers Builds — kod nie obchodzi uprawnień.

Przy zwykłym CLI po zalogowaniu: `npm run deploy:cloudflare` buduje pliki,
stosuje migracje wyłącznie tej D1, a dopiero potem publikuje Workera. Automatyczny
workflow GitHub wymaga nadal `CLOUDFLARE_ACCOUNT_ID` i `CLOUDFLARE_API_TOKEN`;
nie jest potrzebny do niezależnego wdrażania przez Workers Builds.

### Długie partie: zapis 4 h i weryfikacja etapowa

Gra nadal zapisuje akcje w pamięci przeglądarki oraz lokalnym zapisie podczas
rozgrywki. Przy zapisie końcowego wyniku wysyła replay raz, a nie z każdym ruchem.
Format `compact-v1` przechowuje dokładne czasy i argumenty w krótkich tablicach;
nie zaokrągla czasu i nie usuwa akcji. Stary format nadal jest przyjmowany.

Partie z ponad 20 000 akcji lub końcem replay przekraczającym godzinę są
odtwarzane etapowo. `POST /api/ranking?action=result` zwraca `202` z postępem,
a klient automatycznie ponawia z `{runId,verificationId}`. Każdy etap ma limit
4000 akcji i najwyżej 90 000 kroków symulacji również przy 3×. Limit kontrolny
8 s w silniku nie został podniesiony. Suma całej weryfikacji może potrwać dłużej;
interfejs pokazuje postęp. Zamknięcie/utrata odpowiedzi serwera nie cofa już
zatwierdzonych checkpointów. Przy utracie sieci użyj ponownie zapisu na tym samym
ekranie końcowym; nie zamykaj karty przed komunikatem o zapisaniu wyniku.

Serwer zapisuje wejście i stan w dwóch rekordach pomocniczej tabeli
`game_verifications`, powiązanych z partią, skrótem wejścia i rewizją CAS.
Klient nie przesyła ani nie modyfikuje checkpointu. Każda kontynuacja sprawdza
właściciela, CSRF i hash. Wynik trafia do historii dopiero po pełnej weryfikacji;
wtedy pomocnicze rekordy są usuwane. Porzucone zadania wygasają po 24 h;
kolejne długie zapisy sprzątają je małymi partiami. Restart procesu/DO nie usuwa postępu.
Zwykłe zapisy nadal mają limit 10/min na sesję; uwierzytelnione kontynuacje
mają oddzielny limit 120/min. Zadanie ma najwyżej 512 etapów.

Addytywne migracje:

- D1: `cloudflare/d1/migrations/0002_verifications.sql`;
- PostgreSQL: `netlify/database/migrations/0003_verifications.sql`.

`npm run deploy:cloudflare` stosuje migracje D1; `npm run dev` stosuje migracje
lokalnego PostgreSQL. W istniejącym PostgreSQL zastosuj `0003_verifications.sql`
kontem uprawnionym do tworzenia tabel. API dodatkowo wykonuje idempotentne
`CREATE TABLE IF NOT EXISTS` przy pierwszym długim zapisie, co obsługuje także
istniejącą D1, gdy stary Build używa samego `wrangler deploy`. Nie wymaga nowych
sekretów, płatnego planu, drugiej bazy ani zmian `wrangler.jsonc`/`netlify.toml`.
Migracje nie kasują ani nie zmieniają istniejących wyników.

Nadal obowiązują zabezpieczające granice: 200 000 akcji, 24 h aktywnego czasu,
2 MB całego żądania, 1,9 MB wejścia zadania i 1,9 MB pojedynczego checkpointu.
Gra bez końca nie oznacza nieograniczonego obciążenia darmowej usługi. Pozostają
również dobowe limity Free. Nie ma automatycznego kupowania dodatkowych zasobów.

Testy: `npm test`, `npm run test:d1`, `npm run test:hosting`,
`npm run test:long:http`. Ten ostatni używa niezależnie wygenerowanego, legalnego
replay 4 h 00 min 29 s na mapie 10 × 20 (43 663 akcje), kontroluje zgodność punktów,
restart w trakcie, izolację sesji, CSRF i retry. Raport jest w
`reports/four-hour-online.json`. Czasy HTTP lokalnego workerd nie są pomiarem
produkcyjnego CPU Cloudflare; panel produkcji musi nadal potwierdzić brak błędów
1102 przy rzeczywistym ruchu. Domyślny limit CPU DO opisuje
[dokumentacja Cloudflare](https://developers.cloudflare.com/durable-objects/platform/limits/).

### Podstawowy schemat danych

`cloudflare/d1/migrations/0001_initial.sql` tworzy wyłącznie `game_sessions`,
`game_runs` i `api_rate_limits` oraz indeksy. Nie importuje i nie usuwa danych
Netlify. Pole mapy jest od początku w schemacie D1. Skrypt jest idempotentny,
więc można zastosować go również w konsoli tej pustej D1; Wrangler prowadzi
swoją tabelę historii migracji. Nie wklejaj do D1 migracji PostgreSQL.

Wspólne API i silnik są zachowane. D1 tłumaczy parametry na `?N`, daty na ISO
i JSON na tekst. Każde żądanie korzysta z nowej sesji `first-primary`.
Nie emuluje transakcji PostgreSQL ani ich rollbacku: start i limity są atomowymi
upsertami, a wynik jest zatwierdzany przez warunkowe UPDATE (CAS) i sprawdzenie
hasha przy wyścigu. Zużyte limity pozostają zużyte także po odrzuconej operacji.
Unikalność, właściciel, CSRF, origin, rozmiar żądania, czas ścienny, wersja reguł,
pełny replay i zgodność ponowienia są sprawdzane tak jak w adapterze PG.

Netlify Functions oraz konfiguracja PostgreSQL pozostają w repozytorium jako
osobny adapter; nie są potrzebne Cloudflare i nie wykonano migracji starej bazy.
Poprzedni wariant wyłącznie lokalny jest w `wrangler.legacy-free.jsonc`.
Prototyp PG/Hyperdrive pozostaje w `wrangler.prototype.jsonc` i nie jest
publikowany poleceniem produkcyjnym.

### Uruchomienie i sprawdzenie

- `npm run dev:cloudflare` — lokalna D1 i lokalne DO; bez połączenia z produkcją.
- `npm run test:d1` — prawdziwy lokalny workerd, D1 i DO: sesje, CSRF, limity,
  pełna wygrana, 5 map × 10 prędkości, równoczesne zapisy i restart runtime.
- `npm run check:cloudflare` — build i dry-run, bez publikacji i migracji zdalnej.
- `GET /__health` — identyfikacja wdrożenia (`database=d1`, `verifier=durable-object`).
- Otwórz grę bez `?mode=local`, aby korzystać z zapisu online.

Sukces dry-run nie dowodzi utworzenia zdalnych tabel ani poprawnego zapisu online.
Po publikacji trzeba sprawdzić sesję, start, legalny wynik i odczyt historii
na rzeczywistej domenie. Wyniki poniższych historycznych etapów nie zastępują
tego sprawdzenia.

---

## Historia: PostgreSQL/Hyperdrive i prototyp

## Cloudflare Workers Builds: naprawa błędu 10157

Komunikat `HYPERDRIVE references config 00000000000000000000000000000000`
oznacza użycie przykładowego ID z szablonu, nie awarię PostgreSQL. Wpis
`env.HYPERDRIVE (000...)` w logu nie jest ID istniejącego zasobu.

1. W tym samym koncie Cloudflare otwórz **Storage & databases → Hyperdrive**.
   Otwórz konfigurację wskazującą dotychczasową wspólną bazę i skopiuj jej
   **Hyperdrive ID** (32 znaki). To nie Account ID, nazwa bindingu ani URL bazy.
   Jeśli lista jest pusta, utwórz konfigurację Hyperdrive do ISTNIEJĄCEGO
   PostgreSQL, z wyłączonym query caching. Nie twórz drugiej bazy. Dane połączenia
   wprowadza się bezpośrednio w Cloudflare, nigdy do repozytorium ani czatu.
2. Otwórz **Workers & Pages → farmwars → Settings → Build**. Ustaw:

   | Pole | Wartość |
   | --- | --- |
   | Production branch | `master` |
   | Build command | `npm run build` |
   | Deploy command | `node scripts/cloudflare-config.mjs && npx wrangler deploy --config wrangler.deploy.jsonc` |
   | Build variable `CLOUDFLARE_HYPERDRIVE_ID` | prawdziwe Hyperdrive ID z kroku 1 |

   Zmienna należy do **Build variables and secrets**, a nie do runtime
   **Variables & Secrets**. Domyślne `npx wrangler deploy` pomija generator
   i czyta szablon z zerami. Samo dodanie zmiennej bez zmiany polecenia nie wystarcza.
3. Zapisz ustawienia i ponów nieudane wdrożenie przez **Retry build**.
   Cloudflare stosuje przy ponowieniu aktualne ustawienia budowania.
   `wrangler.deploy.jsonc` jest generowany i ignorowany przez Git.

Workers Builds ma własne uwierzytelnianie wdrożenia. To osobna ścieżka od
GitHub Actions: nie wymaga kopiowania tokenu Cloudflare do GitHuba, jeśli
publikacja odbywa się wyłącznie przez Workers Builds. Workflow GitHub Actions
nadal wymaga dwóch sekretów (`CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN`)
i zmiennej (`CLOUDFLARE_HYPERDRIVE_ID`) w ustawieniach repozytorium.

Ta naprawa dotyczy konfiguracji wdrożenia i nie przełącza produkcyjnego Workera
na prototyp Durable Objects. Nie zmienia trybu gry ani zabezpieczeń.

Źródła: [konfiguracja Workers Builds](https://developers.cloudflare.com/workers/ci-cd/builds/configuration/),
[Hyperdrive](https://developers.cloudflare.com/hyperdrive/get-started/).

> Aktualizacja: wybór map wymaga `0002_map_sizes.sql` po `0001_initial.sql`.
> W istniejącej bazie ze schematem 0001 wykonuje się wyłącznie 0002, po
> sprawdzeniu kopii zapasowej i docelowego środowiska. Migracja przypisuje
> dawne partie do Normalnej; nie zmienia punktów i nie usuwa danych.
> Przygotowano ją i sprawdzono lokalnie, bez wykonywania na produkcji.
> Raport map: [reports/map-sizes.md](reports/map-sizes.md).

Stan: 27 listopada 2026. Prototyp pełnego zapisu online został zaimplementowany
oraz przetestowany lokalnie w workerd. Nie został opublikowany na produkcji.
Nie zmieniono planów kont, nie wykupiono usług, nie wykonywano SQL w zdalnej
produkcyjnej bazie, nie rozpoczęto portu do WASM ani wdrożenia Render.

## Architektura i zakres prototypu

```text
Netlify Free: gra → Netlify Functions ────────────────┐
                                                    ├→ jeden PostgreSQL
Cloudflare Free: gra → lekki Worker → Durable Object ┘   (Hyperdrive po stronie CF)
```

Prototyp korzysta z `wrangler.prototype.jsonc`, nazwa `farmwars-do-prototype`.
Produkcyjny `wrangler.jsonc`, Netlify Functions, `netlify.toml` i SQL migracji
pozostają oddzielne. Domyślne dotychczasowe wdrożenie Cloudflare nie zostało
przełączone na prototyp. CI sprawdza prototyp, ale nie publikuje go.

- `cloudflare/durable-router.mjs`: routing `/api/ranking`, hash nazwy obiektu,
  przekazanie strumienia i zaufanego IP. Nie odczytuje JSON ani nie wykonuje gry.
- `cloudflare/durable-object.mjs`: klasa `ReplayVerifier` z `cloudflare:workers`.
- `cloudflare/verifier-service.mjs`: uruchamia istniejący wspólny handler.
- `server/api.mjs`, `results.mjs`, `engine.mjs`: ten sam backend i silnik co Netlify.
- `wrangler.prototype.jsonc`: binding `REPLAY_VERIFIERS`, migracja
  `new_sqlite_classes: ["ReplayVerifier"]`, Hyperdrive i statyczna gra.

Kosztowne parsowanie danych, SQL, walidacja i replay wykonują się w DO.
Zwykły Worker ma nadal budżet 10 ms CPU; przekazanie strumienia nie nadaje
mu budżetu DO. Domyślny limit DO wynosi 30 s CPU. Nie dodano płatnego limitu
`cpu_ms`. Nie jest to certyfikacja produkcyjnego Free: potrzebny jest test
na rzeczywistym koncie i pomiar obu komponentów oddzielnie.

SQLite-backed namespace jest wymagany przez Free. Nie zapisujemy w SQLite
kopii sesji, partii, checkpointów ani wyników: jedynym źródłem danych gry
pozostaje PostgreSQL. Test diagnostyczny potwierdza dostęp do SQLite przez
`SELECT 1`, ale jego punkt wejścia nie trafia do deploya prototypu.

[Limity DO](https://developers.cloudflare.com/durable-objects/platform/limits/),
[SQLite-backed namespace](https://developers.cloudflare.com/durable-objects/best-practices/access-durable-objects-storage/),
[cennik DO Free](https://developers.cloudflare.com/durable-objects/platform/pricing/),
[cennik Hyperdrive Free](https://developers.cloudflare.com/hyperdrive/platform/pricing/).

## Zachowane zabezpieczenia

API pozostaje `/api/ranking?action=session|start|result|history`, z tymi samymi
metodami i odpowiedziami. Nie ma przekazywania replay do Netlify z Cloudflare.

Pozostają: losowa sesja z tokenem przechowywanym jako hash, cookie HttpOnly /
SameSite=Strict / Secure na HTTPS, CSRF, kontrola Origin i Sec-Fetch-Site,
limity IP/sesji w PG, zamknięty schemat akcji, ograniczenia rozmiaru i czasu,
serwerowe liczenie punktów, hash reguł, własność partii, transakcje,
`FOR UPDATE`, idempotencja i konflikt przy innej treści ponowienia.

Router nadpisuje podszyty nagłówek `X-FarmWars-Client-IP` wartością
`CF-Connecting-IP` dostarczaną przez Cloudflare. Nazwa DO to hash, nie token
cookie. Routing nie jest mechanizmem autoryzacji — wszystkie uprawnienia
sprawdza backend w PG. Błąd DO/PG daje bezpieczne 503 bez sekretów.

Restart DO nie wymaga przywracania stanu z RAM: start oraz zatwierdzony wynik
są w PG, a klient zachowuje replay do retry. Wynik jest potwierdzany dopiero
po zatwierdzeniu transakcji. Nie ma stale uruchomionej pętli ani płatnej kolejki.

Nie zmieniono źródeł mechanik, reguł, grafiki, animacji, stylów ani HTML.
Dotychczasowy zakres historii pozostaje prywatny dla sesji. Cookie nie przenosi
się automatycznie między domenami Netlify i Cloudflare; wspólne tabele nie
stanowią automatycznie systemu kont między domenami.

## Uruchamianie od początku lokalnie

Wymagany Node.js >=22.12. W katalogu projektu:

```powershell
npm ci
npm run build
npm run dev
```

Netlify i lokalna baza: `http://localhost:8888`. Skrypt stosuje schemat tylko
do lokalnej bazy CLI. W drugim terminalu:

```powershell
$env:FARMWARS_LOCAL_DATABASE_URL = (Get-Content .netlify/state.json | ConvertFrom-Json).dbConnectionString
npm run dev:cloudflare:prototype
```

Prototyp online: `http://localhost:8788` — bez `?mode=local`.
Skrypt odrzuca nielokalny adres PostgreSQL i używa lokalnego override Hyperdrive.
Nie czyta produkcyjnych sekretów Netlify. Przy emulatorze PGlite wykonuj zapisy
przez jeden lokalny serwer naraz; ma on jedną sesję SQL. Do rzeczywistego
jednoczesnego ruchu obu serwerów można użyć lokalnego standardowego PostgreSQL.

Samodzielny test bez Netlify CLI i kont chmurowych:

```powershell
npm run test:durable:http
```

Tworzy własny PostgreSQL/PGlite w pamięci z portem TCP, uruchamia Miniflare/workerd,
SQLite-backed DO i lokalny Hyperdrive. Nie przyjmuje URL produkcyjnej bazy.
Po teście zamyka wszystkie zasoby. Na systemie z ograniczeniami sandboxa trzeba
zezwolić procesowi na otwieranie i użycie portów localhost.

## Wyniki i polecenia testowe

| Sprawdzenie | Wynik lokalny |
| --- | --- |
| `npm test` | 76/76 regresji gry |
| `npm run test:netlify` | 5/5, backend i replay |
| `npm run test:hosting` | 4/4, zgodność dotychczasowych adapterów |
| `npm run test:free` | 4/4, zachowany dotychczasowy wariant Free |
| `npm run test:balance` | 2/2 |
| `npm run test:durable` | 3/3, routing, bezpieczeństwo, restart i konfiguracja |
| `npm run test:durable:http` | 1/1 rozbudowany test rzeczywistego workerd/DO/PG |
| `npm run test:migration` | 1/1, audyt tylko do odczytu |
| `npm run test:durable:performance` | 8 pomiarów Node i 1/1 test DO z 5 scenariuszami |
| `npm run check:cloudflare:prototype` | Build i dry-run poprawne, bez publikacji |
| HTTP istniejącego Netlify `:8888` | 1/1, rzeczywisty czas partii |
| HTTP prototypu przez Wrangler `:8788` | 1/1, rzeczywisty czas partii |
| `npm run test:prototype:remote` | Pominięty: brak skonfigurowanego konta/URL QA |

Sprawdzono też stronę i skrypty prototypu przez Wrangler: HTTP 200, bez
przekierowania do `?mode=local`, z pełnym API. `git diff --check` bez błędów.

Test DO obejmuje: legalną wygraną 10 fal i porażkę, identyczne punkty,
fałszywe podsumowanie, nielegalne akcje, zbyt szybki upływ czasu, nieaktualne
reguły, sesje i izolację graczy, CSRF i Origin, rozmiary body, metody HTTP,
limity, równoległy start/zapis, konflikt treści, restart runtime, retry po
utracie potwierdzenia, odczyt przez Netlify, brak bazy i bezpieczne błędy.
Sprawdzono również rzeczywisty rejestr klienta po pauzie, zmianie prędkości
oraz wznowieniu po przeładowaniu.

Test jednostkowy wstrzykuje błąd po UPDATE, przed COMMIT: wynik jest wycofywany,
a ponowienie zapisuje go raz. Restart workerd testowany jest między zakończonymi
operacjami. Twarde zabicie procesu dokładnie w trakcie transakcji na prawdziwym
zewnętrznym PostgreSQL wymaga jeszcze testu staging; emulator PGlite nie dowodzi
pełnej zgodności wielosesyjnych blokad i przerwania połączenia PostgreSQL.

Test pełnej wygranej HTTP ustawia seed i wiek rekordu WYŁĄCZNIE w własnej
bazie w pamięci, aby nie czekać 27 minut. Nie ma takiego endpointu ani obejścia
zegara w kodzie prototypu. Test zdalny i dotychczasowy HTTP Netlify czekają
na rzeczywisty czas legalnej porażki.

### Wydajność

Raporty: `reports/free-performance.json` (CPU lokalnego Node) oraz
`reports/durable-local-performance.json` (czas ścienny roundtrip w lokalnym DO).

| Scenariusz w lokalnym DO | Roundtrip ścienny |
| --- | ---: |
| Legalna wygrana 10 fal | 265 ms |
| 50 budynków, 77 przeciwników, pociski i zgodność checkpointu | 25 ms |
| Historia 20 000 zmian prędkości i checkpoint ~1,24 MB | 80 ms |
| Syntetyczna spokojna symulacja 1 h przy 3× | 314 ms |
| Syntetyczna spokojna symulacja 24 h przy 3× | 8244 ms |

Czas ścienny nie jest CPU Cloudflare. Nie porównujemy go bezpośrednio z limitem
10 ms Workera ani nie traktujemy lokalnego sukcesu jako certyfikacji Free.
Syntetyczne 1/24 h wyłączają inwazję tylko w module testowym; scena stresowa ma
sztucznie wysokie HP. To testy obciążenia, nie legalne wyniki do rankingu.
Moduł `tests/durable-benchmark-worker.mjs` nigdy nie jest wdrażany.

Ograniczenia prototypu: nadal weryfikuje pełny replay w jednym wywołaniu DO
i trzyma blokadę wiersza partii do zakończenia transakcji. Nie jest to jeszcze
etapowy system zadań. Przy bardzo ciężkich partiach konkurencyjne żądanie może
otrzymać timeout blokady i wymagać retry. W Free pozostają limity dobowe:
Workers i DO po 100 000 żądań, DO 13 000 GB-s czasu działania oraz Hyperdrive
100 000 poleceń bazy. Nie ma gwarancji nieograniczonej pojemności; liczy się
również czas oczekiwania DO na bazę i narzut SQL transakcji oraz limitów.

## Czy obecna baza przetrwa wyczerpanie kredytów Netlify?

**Nie potwierdzono takiej gwarancji.** Dokumentacja mówi, że compute i transfer
Netlify Database zużywają kredyty, a po wyczerpaniu salda projekty są wstrzymywane.
Nie znaleziono publicznej gwarancji dalszego bezpośredniego dostępu PostgreSQL
z Cloudflare po takim wstrzymaniu. Aktualnie działające połączenie nie dowodzi
zachowania po wyczerpaniu kredytów.

Nie wyczerpywano celowo kredytów, nie wstrzymywano projektu/bazy i nie wykonywano
SQL w produkcji. Nie można bezpiecznie uznać dostępności po pauzie za sprawdzoną.

W panelu Netlify: Usage & billing → Credit balance oraz projekt → Database.
Sprawdź typ bazy: natywna Netlify Database czy starsza baza faktycznie przejęta
na niezależne konto Neon. To nie są równoważne modele rozliczeń. Jeżeli jest
natywna, potrzebne jest pisemne potwierdzenie Netlify Support. Pytanie do wysłania
samodzielnie, bez haseł i URL połączenia:

> Czy dla mojego projektu na Netlify Free natywna Netlify Database nadal
> przyjmuje bezpośrednie połączenia PostgreSQL z Cloudflare Hyperdrive, gdy
> saldo zespołu spadnie do zera i projekt zostanie wstrzymany? Czy dostęp
> zużywa te same kredyty, czy istnieje osobny limit blokujący bazę i czy
> gwarantujecie brak zależności tego połączenia od wznowienia Netlify?

Do czasu odpowiedzi architektura niezależna powinna zakładać PostgreSQL poza
Netlify. Rekomendacja: Neon Free, jedna docelowa produkcyjna baza dla obu usług.
Plan Free ma obecnie 100 CU-hours/miesiąc/projekt i 1 GB PostgreSQL; może usypiać
lub zatrzymać compute po wyczerpaniu puli. To 0 zł w limitach, nie SLA bez limitów.

[Netlify Database](https://docs.netlify.com/build/data-and-storage/netlify-database/billing-and-usage/),
[kredyty i pauza Netlify](https://docs.netlify.com/manage/accounts-and-billing/billing/billing-for-credit-based-plans/how-credits-work/),
[Neon Free](https://neon.com/pricing).

## Co kliknąć: rzeczywisty test Cloudflare Free

Poniższe czynności wymagają właściciela kont. **Nie podłączaj prototypu do
produkcyjnej bazy.** Celem jest osobna testowa instancja z syntetycznymi danymi.

### 1. Darmowa baza QA w Neon

1. Otwórz `https://console.neon.tech`, zaloguj się lub utwórz konto.
2. Wybierz Free. Nie wybieraj Launch/Scale, nie aktywuj płatnych dodatków.
3. New Project → nazwa `farmwars-do-qa`, region np. Frankfurt → Create Project.
   To wyłącznie QA, nie druga aktywna baza produkcyjna.
4. Otwórz SQL Editor. U góry sprawdź projekt `farmwars-do-qa` i jego testowy branch.
5. W nowej pustej bazie wykonaj kolejno zawartość
   `netlify/database/migrations/0001_initial.sql` i `0002_map_sizes.sql`.
   Nie uruchamiaj ponownie 0001 w obecnej bazie. Jeśli QA ma już 0001,
   zastosuj tylko 0002. Nie wykonuj tych czynności w produkcji podczas testu.
6. Dla runtime użyj roli z CONNECT, USAGE schematu oraz SELECT/INSERT/UPDATE/DELETE
   na trzech tabelach. Role administracyjne zachowaj do inicjalizacji/migracji.
7. Kliknij Connect, wybierz tę bazę i rolę. Wyłącz Connection pooling dla adresu
   origin Hyperdrive, zachowaj TLS. Skopiuj connection string wyłącznie do panelu
   Hyperdrive; nie do repozytorium ani czatu.

### 2. Cloudflare Free i Hyperdrive

1. Otwórz `https://dash.cloudflare.com`, zaloguj się i wybierz konto.
2. Workers & Pages → ustawienia/plany konta: potwierdź Workers Free ($0).
   Nie klikaj Upgrade ani aktywacji Workers Paid.
3. Z menu przejdź do Hyperdrive (może być w Storage & databases). Kliknij
   Create Hyperdrive configuration / Create configuration.
4. Nazwa: `farmwars-do-qa`. Typ PostgreSQL. Wklej adres nowej bazy QA z Neon.
5. Wyłącz query caching; zachowaj szyfrowane połączenie i weryfikację TLS.
6. Create. Otwórz konfigurację i skopiuj jej ID (32 znaki hex). Jeszcze raz
   porównaj host i nazwę bazy z projektem QA w Neon. Nie wybieraj origin produkcji.
7. Nie musisz ręcznie tworzyć klasy ani namespace DO. Wrangler utworzy
   SQLite-backed namespace z migracji `prototype-v1` przy testowym deployu.

Etykiety sekcji panelu mogą się różnić zależnie od języka interfejsu.
[Oficjalny przewodnik Hyperdrive](https://developers.cloudflare.com/hyperdrive/get-started/).

### 3. Kontrolowane opublikowanie osobnego prototypu

Dopiero po wykonaniu lokalnych testów i skonfigurowaniu odizolowanej bazy QA:

```powershell
npx wrangler login
$env:CLOUDFLARE_PROTOTYPE_HYPERDRIVE_ID = 'ID_KONFIGURACJI_QA'
node scripts/prepare-prototype-config.mjs
npm run check:cloudflare:prototype
npx wrangler deploy --config wrangler.prototype.deploy.jsonc
```

Przy `wrangler login` otworzy się przeglądarka. Wybierz właściwe konto,
zaakceptuj dostęp CLI i wróć do terminala. Jeżeli masz kilka kont, wybierz
konto Free zawierające Hyperdrive QA. Polecenie deploy powyżej jest instrukcją
do samodzielnego testu — nie zostało wykonane w tej sesji.

Przed potwierdzeniem sprawdź w terminalu nazwę `farmwars-do-prototype`, binding
`ReplayVerifier` i Hyperdrive QA. Nie używaj `npm run deploy:cloudflare`, nie
zmieniaj `wrangler.jsonc`, nie dodawaj trasy własnej domeny produkcyjnej.
Skrypt przygotowania konfiguracji dopuszcza tylko nazwę prototypu bez routes.
ID nie dowodzi izolacji bazy — poprawność origin musisz sprawdzić w panelu.

### 4. Sprawdzenie pełnego zapisu online

1. Workers & Pages → `farmwars-do-prototype` → Visit / adres `workers.dev`.
2. Otwórz grę bez `?mode=local`. Uruchom, zbierz zasób, użyj pauzy Escape,
   wznowienia po reload oraz zmiany szybkości. Po zakończeniu zapisz wynik.
3. Sprawdź historię i ranking tej sesji; nie oczekuj przeniesienia cookie z
   innej domeny. Nie porównuj gry lokalnej z rankingiem online.
4. Automatyczny test QA (zapisuje tylko nowe dane testowe w wskazanej bazie QA):

```powershell
$env:FARMWARS_PROTOTYPE_URL = 'https://farmwars-do-prototype.TWOJE-KONTO.workers.dev'
npm run test:prototype:remote
```

Test dopuszcza tylko tę nazwę prototypu i HTTPS, sprawdza health przed zapisem,
czeka na rzeczywisty czas partii i sprawdza retry oraz punkty. Nie potrafi
rozpoznać błędnie podłączonej produkcyjnej bazy — dlatego kontrola origin
Hyperdrive w poprzednich krokach jest obowiązkowa. Bez zmiennej test jest
jawnie pomijany, nigdy raportowany jako wykonany w chmurze.

### 5. Pomiar limitów Free — warunek dalszego wdrożenia

1. Workers & Pages → prototyp → Observability / Logs: włącz podgląd wywołań
   (konfiguracja ma `observability.enabled=true`).
2. Metrics → sprawdź CPU i błędy zwykłego Workera podczas sesji, startu i zapisu.
   Sprawdź osobno zimne i ciepłe wywołania oraz duży replay; brak 1102 jest
   konieczny, ale nie zastępuje pomiaru CPU z zapasem do 10 ms.
3. Durable Objects → namespace prototypu / `ReplayVerifier` → Metrics & analytics:
   sprawdź żądania, błędy i czas działania. W Observability wybieraj wywołania
   Durable Object, nie tylko zewnętrznego Workera.
4. Gdy dostępny jest profiler CPU w panelu, zbierz profil osobno dla Workera
   i DO podczas legalnej rozgrywki. Nie aktywuj płatnego dodatku, jeśli panel
   go wymaga; zamiast tego przekaż dostępne metryki i ograniczenie pomiaru.
5. Usage → sprawdź zużycie Workers, DO i Hyperdrive. Nie pozostawiaj interwałów
   utrzymujących obiekty aktywne; limit czasu działania DO jest dobową pulą.

Do akceptacji potrzebne są: zgodne punkty, brak osłabienia walidacji,
Worker mieszczący się w budżecie, DO z zapasem do limitu, poprawny retry po
restarcie/błędzie, brak podwójnych wyników oraz koszt mieszczący się w pulach Free.
Nie wykonano zdalnego pomiaru CPU ani testu limitu konta w tej sesji.

[Metryki DO](https://developers.cloudflare.com/durable-objects/observability/metrics-and-analytics/),
[profilowanie](https://developers.cloudflare.com/workers/observability/profiling-in-production/).

## Bezpieczna migracja istniejących danych do jednej Neon Free

To procedura do osobnego wykonania po akceptacji testów, **nie przeprowadzona
migracja produkcji**. Nie uruchamiaj jej jako części testu prototypu.

1. Sprawdź rozmiar obecnej bazy, wersję PostgreSQL, rozszerzenia i limity Free.
   Jeśli dane nie mieszczą się w Free, nie usuwaj wyników, aby je zmieścić.
2. Przygotuj docelową produkcyjną Neon Free i próbne odtworzenie z backupu.
   Nie używaj projektu QA z danymi syntetycznymi jako gotowej produkcji.
3. Przygotuj `pg_dump`/`pg_restore` zgodne z wersją źródła. Sekrety przechowuj
   w prywatnych profilach libpq poza repozytorium, np. `farmwars_source` i
   `farmwars_target`, z TLS. Nie podawaj haseł jako argumentów CLI.
4. Najpierw wykonaj próbny dump tylko do odczytu i restore do pustego celu:

```powershell
pg_dump --dbname='service=farmwars_source' --format=custom --no-owner --no-privileges --file=private-backups/farmwars-migration.dump
pg_restore --dbname='service=farmwars_target' --no-owner --no-privileges --exit-on-error --single-transaction private-backups/farmwars-migration.dump
```

`private-backups/` i pliki dump są ignorowane przez Git. Backup zawiera dane
wrażliwe (w tym hashe sesji i tokeny CSRF): ogranicz dostęp, przechowuj zaszyfrowaną
kopię poza publicznym hostingiem. Nie używaj `--clean`, DROP ani TRUNCATE.
Restore dotyczy wyłącznie nowej pustej bazy docelowej.

5. Przed ostatecznym eksportem wprowadź krótkie okno bez zapisów na WSZYSTKICH
   aktywnych API, również przez bezpośrednie adresy usług. Samo zatrzymanie UI
   nie wystarcza. Zatrzymaj także odczyt historii przez API, bo ratelimiter
   modyfikuje tabelę liczników. Zachowaj dane aktywnych partii i sesji, nie tylko tabelę wyników.
6. Wykonaj finalny dump/restore, a podczas blokady zapisów porównaj wszystkie
   rekordy trzech tabel. Repozytorium ma narzędzie wyłącznie odczytujące:

```powershell
$env:FARMWARS_MIGRATION_SOURCE_URL = Read-Host 'URL źródła' -MaskInput
$env:FARMWARS_MIGRATION_TARGET_URL = Read-Host 'URL celu' -MaskInput
npm run database:compare
Remove-Item Env:FARMWARS_MIGRATION_SOURCE_URL
Remove-Item Env:FARMWARS_MIGRATION_TARGET_URL
```

PowerShell 7: `-MaskInput` ukrywa wpisywanie. Nie zapisuj wartości w historii
poleceń. Narzędzie używa transakcji READ ONLY, porównuje liczby i SHA-256
kanonicznej zawartości każdej tabeli, po 1000 rekordów. Nie wypisuje rekordów
ani URL. Przy różnicach kończy z błędem. Nie porównuje rozszerzeń, ról i innych
schematów — te trzeba sprawdzić osobno.

7. Zweryfikuj ograniczenia, indeksy, istniejące wyniki, aktywne partie i sesje.
   Użyj tego samego commitu/reguł na obu hostingach. Nie resetuj cookies przy
   przełączaniu samej bazy na tej samej domenie.
8. Ustaw sekret Functions Netlify `FARMWARS_DATABASE_URL` na docelową bazę.
   Zaktualizuj origin produkcyjnej konfiguracji Hyperdrive do TEJ SAMEJ bazy,
   bez cache. Obie aplikacje mają używać jednej produkcji, nie różnych branchy.
9. Po weryfikacji obu ścieżek odblokuj zapisy. Nie kasuj starej bazy ani backupu.
   Rollback przed nowymi zapisami może przywrócić stare połączenia. Po nowych
   zapisach wymaga uzgodnienia danych — samo cofnięcie URL zgubi nowe wyniki.

Konfiguracja Netlify pozostaje: Free, repo GitHub, production branch `master`,
build `npm run build`, publish `dist`, Node 22, automatyczny deploy. Sekret bazy
ma zakres Functions i nie trafia do frontendu. Nie zmieniaj migracji ani nie
uruchamiaj `database init` na istniejącym schemacie.

## Co pozostaje do wykonania przez właściciela

- Konto Cloudflare Free, odizolowany PostgreSQL QA i Hyperdrive QA.
- Kontrolowany deploy OSOBNEGO prototypu, test zdalny i metryki CPU/limitów.
- Potwierdzenie Netlify dotyczące bazy po wyczerpaniu kredytów lub akceptacja
  niezależnej Neon Free oraz osobnego okna bezpiecznej migracji.
- Dopiero po wynikach: decyzja o zastąpieniu dotychczasowego Cloudflare
  pełnym adapterem DO. Nie zostało to zautomatyzowane ani wykonane na produkcji.

Render Free pozostaje wyłącznie alternatywą awaryjną; nie dodano jego konfiguracji.
WASM nie jest wymagany i nie rozpoczęto portowania. 0 zł oznacza darmowe plany
w ich limitach; ich wyczerpanie może zatrzymać usługę zamiast wygenerować dopłatę.

## Pliki tej iteracji

Repozytorium miało wcześniejsze niezacommitowane zmiany. Ta iteracja obejmuje:

- `cloudflare/durable-router.mjs`, `durable-object.mjs`, `durable-worker.mjs`,
  `verifier-service.mjs` — prototyp.
- `wrangler.prototype.jsonc` — osobna konfiguracja QA.
- `scripts/dev-cloudflare.mjs`, `prepare-prototype-config.mjs`,
  `compare-databases.mjs` — lokalny start, konfiguracja i audyt migracji.
- `tests/durable.test.mjs`, `durable-http.test.mjs`, `durable-performance.test.mjs`,
  `durable-benchmark-worker.mjs`, `migration-audit.test.mjs`,
  `prototype-remote.test.mjs` — nowe testy i diagnostyka.
- `reports/durable-local-performance.json`, `reports/free-performance.json` — pomiary.
- `package.json`, `package-lock.json` — polecenia i bezpośrednie zależności testowe
  Miniflare/esbuild (te same wersje, których używa zainstalowany Wrangler).
- `.github/workflows/cloudflare.yml` — testy prototypu, bez jego publikacji.
- `.gitignore`, `.env.example`, `README.md`, `HOSTING_SETUP.md` — konfiguracja i instrukcje.

Kod silnika, wspólny backend Netlify, SQL migracji i konfiguracja produkcji
nie zostały zmienione w ramach tej iteracji.
