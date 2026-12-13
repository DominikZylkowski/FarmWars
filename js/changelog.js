// Jeden wpis na dzień. Kolejne zmiany z tej samej daty dopisujemy do jego listy.
const GAME_CHANGELOG = [
    {
        date: '2026-12-13',
        title: 'Nowe grafiki, kontakt i historia zmian',
        changes: [
            'Nowe grafiki budynków, zasobów i przeciwników w formacie WebP.',
            'Rozmiary grafik dopasowane do poprzednich tekstur, także na kolejnych poziomach ulepszeń.',
            'Formularz kontaktowy w menu oraz po wygranej i przegranej: opinie, błędy i propozycje zmian.',
            'Możliwość wysłania wiadomości bez adresu e-mail lub podania go, jeśli gracz chce otrzymać odpowiedź.',
            'Zabezpieczenia formularza przed spamem i obraźliwymi wiadomościami.',
            'Odświeżone menu, suwak trudności oraz ekrany zakończenia gry, także na mniejszych ekranach.',
            'Historia zmian z datami i jednym wspólnym wpisem na każdy dzień.'
        ]
    },
    {
        date: '2026-11-30',
        title: 'Balans walki i rozwój farmy',
        changes: [
            'Kret kupowany i ulepszany za nasiona.',
            'Nowe efekty przeciwników oraz poprawiony balans większych map.',
            'Przebudowany balans produkcji, kosztów i walki.',
            'Poprawiona zgodność zapisanych partii po zmianach zasad gry.',
            'Dopracowany wspólny ranking, czytelniejsze menu i opis pierwszych kroków.'
        ]
    },
    {
        date: '2026-11-28',
        title: 'Kret, naprawy i wygodniejsza rozgrywka',
        changes: [
            'Kret zastępuje kosiarkę. Dodane grafiki pięciu poziomów oraz animacje wynurzania i zabierania zasobów.',
            'Jeż przeciwpancerny z pięcioma poziomami ulepszeń i możliwością naprawy.',
            'Naprawa armat i kamieniołomów za kamień.',
            'Poprawione klikanie i dotykanie dużych przeciwników.',
            'Poprawiona pauza pod Escape i obsługa wychodzenia z pełnego ekranu.',
            'Jednorazowe stawianie wybranego obiektu oraz powrót do ustawień przy rozpoczynaniu nowej gry.',
            'Poprawiony zapis wielogodzinnych partii, odzyskiwanie sesji i sprawdzanie wyników.',
            'Wspólny ranking serwerowy i powrót do menu po zakończeniu gry.',
            'Czytelniejsze ekrany wyników na telefonach i komputerach oraz komunikaty o zebranych nasionach.',
            'Dodany sekret w domku i bonus punktowy za zapasy.'
        ]
    },
    {
        date: '2026-11-27',
        title: 'Większe mapy i tryb bez końca',
        changes: [
            'Wybór wielkości mapy i poprawiona płynność gry.',
            'Tryb bez końca na wszystkich mapach, z coraz trudniejszymi falami.',
            'Przeciwnicy stopniowo przyspieszają od szóstej rundy.',
            'Uruchomiony zapis wyników online na serwerze Cloudflare.',
            'Poprawione filtry rankingu oraz dopasowanie menu do różnych ekranów.',
            'Czytelniejsze kolory przycisków w menu.'
        ]
    },
    {
        date: '2026-11-24',
        title: 'Czytelniejsza plansza i ulepszenia',
        changes: [
            'Mniej trawy na planszy.',
            'Wskaźniki informujące, które obiekty można ulepszyć.',
            'Dopracowany pikselowy wygląd wskaźnika ulepszeń.'
        ]
    },
    {
        date: '2026-11-20',
        title: 'Ukryty bonus',
        changes: [
            'Dodany easter egg z nagrodą 2500 punktów.'
        ]
    },
    {
        date: '2026-11-19',
        title: 'Wygodniejsza gra na telefonie',
        changes: [
            'Poprawiony układ gry w poziomie, rozmiar planszy i obsługa dotyku.',
            'Poprawione menu mobilne i ekran wejścia do gry.',
            'Obsługa pełnego ekranu po obróceniu telefonu.',
            'Dopracowany balans rozgrywki, ulepszenia i prędkość przeciwników.',
            'Samouczek wyświetlany na początku każdej nowej gry.',
            'Usunięte problemy z nakładką hostingu zasłaniającą interfejs.'
        ]
    },
    {
        date: '2026-11-18',
        title: 'Kamieniołomy, ulepszenia i Boss Master',
        changes: [
            'Dodany kamieniołom oraz rozwój budynków przez ulepszenia.',
            'Możliwość zapisania rozgrywki.',
            'Paski życia obiektów i przeciwników.',
            'Blokada wyboru budowy przy braku potrzebnych materiałów.',
            'Rozbiórka obiektów i odświeżona oprawa gry.',
            'Nowy przeciwnik: Boss Master.'
        ]
    },
    {
        date: '2026-11-17',
        title: 'Skróty budowy i podświetlenia',
        changes: [
            'Skróty klawiaturowe do wyboru obiektów ze sklepu.',
            'Podświetlenie pól podczas budowania.',
            'Powiększone grafiki na planszy na telefonach.'
        ]
    },
    {
        date: '2026-11-13',
        title: 'Tempo gry i poprawki działania',
        changes: [
            'Wybór tempa rozgrywki od 0,75× do 3× i zapamiętywanie ustawienia.',
            'Poprawione działanie rozgrywki, naliczanie punktów i obsługa rankingu.',
            'Przygotowana wersja gry do publikacji na hostingu Netlify.'
        ]
    },
    {
        date: '2026-11-03',
        title: 'Punkty i ranking',
        changes: [
            'Dodane naliczanie punktów i podsumowanie wyniku.',
            'Możliwość zapisania wyniku pod nazwą gracza.',
            'Ranking dostępny z menu i po zakończeniu gry.'
        ]
    },
    {
        date: '2026-11-02',
        title: 'Dopasowanie planszy i poprawki pauzy',
        changes: [
            'Plansza lepiej dopasowuje się do dostępnego miejsca na ekranie.',
            'Poprawiona obsługa pauzy i zakończenia gry.',
            'Gra działa również wtedy, gdy przeglądarka blokuje pamięć lokalną.'
        ]
    }
];

(() => {
    const button = document.getElementById('changelogButton');
    const dialog = document.getElementById('changelogDialog');
    const entries = document.getElementById('changelogEntries');
    if (!button || !dialog || !entries) return;

    const dateFormat = new Intl.DateTimeFormat('pl-PL', {
        day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC'
    });
    const grouped = new Map();
    for (const entry of GAME_CHANGELOG) {
        const existing = grouped.get(entry.date);
        if (existing) existing.changes.push(...entry.changes);
        else grouped.set(entry.date, { ...entry, changes: [...entry.changes] });
    }
    const ordered = [...grouped.values()].sort((a, b) => b.date.localeCompare(a.date));
    for (const [index, entry] of ordered.entries()) {
        const article = document.createElement('article');
        article.className = 'changelog__entry';
        const date = document.createElement('time');
        date.dateTime = entry.date;
        date.textContent = dateFormat.format(new Date(entry.date + 'T12:00:00Z'));
        article.appendChild(date);
        if (index === 0) {
            const badge = document.createElement('span');
            badge.className = 'changelog__latest';
            badge.textContent = 'NAJNOWSZE';
            article.appendChild(badge);
        }
        const heading = document.createElement('h3');
        heading.textContent = entry.title;
        const list = document.createElement('ul');
        for (const change of new Set(entry.changes)) {
            const item = document.createElement('li');
            item.textContent = change;
            list.appendChild(item);
        }
        article.append(heading, list);
        entries.appendChild(article);
    }

    button.addEventListener('click', () => {
        if (dialog.open) return;
        entries.scrollTop = 0;
        dialog.showModal();
    });
    // Escape zamyka okno, nie przełącza przy okazji pauzy ani trybu pełnoekranowego.
    dialog.addEventListener('keydown', event => event.stopPropagation());
})();
