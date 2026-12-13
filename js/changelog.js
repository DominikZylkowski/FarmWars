// Jeden wpis na dzień. Kolejne zmiany z tej samej daty dopisujemy do jego listy.
const GAME_CHANGELOG = [
    {
        date: '2026-12-13',
        title: 'Nowe grafiki i historia zmian',
        changes: [
            'Nowe grafiki budynków, zasobów i przeciwników w formacie WebP.',
            'Rozmiary grafik dopasowane do poprzednich tekstur, także na kolejnych poziomach ulepszeń.',
            'Historia zmian dostępna w menu gry.'
        ]
    },
    {
        date: '2026-11-30',
        title: 'Ranking i poprawki rozgrywki',
        changes: [
            'Wspólny ranking graczy z wynikami sprawdzanymi przez serwer.',
            'Czytelniejsze menu i opis pierwszych kroków w grze.',
            'Poprawiony balans rozgrywki i zgodność zapisanych partii.'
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
