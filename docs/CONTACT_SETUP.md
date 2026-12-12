# Formularz kontaktowy

Przycisk „Napisz do nas” jest dostępny w menu/pauzie oraz po wygranej i przegranej. Kategorie to zgłoszenie błędu, ocena/opinia pisemna i propozycja zmiany, bez gwiazdek. E-mail gracza jest opcjonalny. Wiadomości nie są publikowane w grze ani rankingu. Odbiorca jest ustawiony wyłącznie na serwerze: farmwars.support@gmail.com.

## Konfiguracja hostingu

Produkcja została skonfigurowana i sprawdzona wiadomością wysłaną z formularza gry do skrzynki supportu. Publiczny klucz Turnstile i `CONTACT_FROM` są w `wrangler.jsonc`; `RESEND_API_KEY` i `TURNSTILE_SECRET_KEY` pozostają wyłącznie sekretami Cloudflare. Nie zastępuj ich kluczami testowymi.

Obecny nadawca to `FarmWars <onboarding@resend.dev>`, a konto Resend należy do `farmwars.support@gmail.com`. Nadawca startowy Resend pozwala wysyłać na adres właściciela konta, co odpowiada stałemu odbiorcy tego formularza. Zmiana odbiorcy będzie wymagać sprawdzenia ograniczeń Resend albo zweryfikowania własnej domeny nadawczej.

W środowisku Cloudflare Worker (również Durable Object) albo Netlify Functions ustaw:

- `RESEND_API_KEY`: tajny klucz Resend z uprawnieniami do wysyłania.
- `CONTACT_FROM`: adres nadawcy w domenie zweryfikowanej w Resend, np. `FarmWars <kontakt@twoja-domena.pl>`. Adres gracza trafia tylko do `reply_to`.
- `TURNSTILE_SITE_KEY`: publiczny klucz widgetu Turnstile.
- `TURNSTILE_SECRET_KEY`: tajny klucz tego samego widgetu.

W panelu Turnstile dodaj właściwą domenę gry. Serwer sprawdza hostname oraz action `contact`. Klucze tajne zapisuj jako sekrety hostingu, nigdy w JS ani w repozytorium. Publiczny site key pobierany jest przez API; nie wymaga przebudowy HTML. Po ustawieniu zmiennych wdroż backend zgodnie z dotychczasową procedurą projektu.

Bez pełnej konfiguracji formularz pokazuje niedostępność i niczego nie wysyła. Sam plik HTML bez backendu oraz wariant `free-worker.mjs` bez API nie obsługują wysyłki. Obecny D1 Worker, adapter PostgreSQL i Netlify korzystają ze wspólnej obsługi API.

## Ochrona

Serwer wymaga sesji i CSRF, odrzuca obce originy, ogranicza JSON do 4096 bajtów, treść do 10–2000 znaków i e-mail do 254 znaków. Limity w bazie wynoszą jedną próbę na minutę na IP i sesję oraz pięć prób na minutę łącznie. Limity obejmują też nieudane próby. Są współdzielone między instancjami; nie opierają się na pamięci przeglądarki. Dodatkowo formularz ma pułapkę na boty, a Turnstile jest weryfikowane na serwerze. Awaria zabezpieczenia blokuje wysyłkę.

Filtr polskich i angielskich wulgaryzmów normalizuje diakrytykę, popularne zamienniki, rozdzielone i powtarzane litery. Lista jest w `server/contact.mjs`. Filtr słownikowy może mieć fałszywe trafienia i nie wykrywa wszystkich obelg; nie jest pełną moderacją języka. Listę można rozszerzać na podstawie zgłoszeń.

Treść wysyłana jest jako zwykły tekst. Nie zapisujemy wiadomości ani e-maili w bazie gry i nie logujemy treści. Resend przetwarza korespondencję, a Cloudflare dane do zabezpieczenia antyspamowego. Brak podanego e-maila oznacza anonimowość wobec obsługi w treści zgłoszenia, nie brak technicznego przetwarzania IP przez hosting i Turnstile.

## Sprawdzenie po konfiguracji

Sprawdź na wdrożeniu menu i oba zakończenia, wszystkie trzy typy wiadomości, wysyłkę bez e-maila oraz odpowiedź z opcjonalnym adresem. Sprawdź odbiór w skrzynce i folder spam. Zweryfikuj odrzucenie wulgaryzmów, pustego/zużytego tokenu, wypełnionej pułapki, obcego originu i drugiej próby w tej samej minucie. Nie używaj produkcyjnej skrzynki w testach automatycznych.

Dokumentacja integracji: [Resend](https://resend.com/docs/api-reference/emails/send-email), [Turnstile](https://developers.cloudflare.com/turnstile/get-started/server-side-validation/).
