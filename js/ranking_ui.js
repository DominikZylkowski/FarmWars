// ------------------------- Interfejs zapisu i rankingu -------------------------
function createRankingButton(text, handler) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'ranking__button';
    button.textContent = text;
    button.onclick = handler;
    return button;
}

function mountScoreSaveForm(container) {
    const summary = getScoreSummary();
    const form = document.createElement('form');
    form.className = 'score-save';
    const label = document.createElement('label');
    label.htmlFor = 'playerNickname';
    label.textContent = 'Nazwa gracza (3–20 znaków)';
    const input = document.createElement('input');
    input.id = 'playerNickname';
    input.name = 'nickname';
    input.required = true;
    input.autocomplete = 'nickname';
    input.className = 'score-save__input';
    const message = document.createElement('p');
    message.className = 'score-save__message';
    message.setAttribute('role', 'status');
    const saveButton = createRankingButton('ZAPISZ WYNIK');
    saveButton.type = 'submit';
    const openButton = createRankingButton('OTWÓRZ RANKING', showRanking);
    form.append(label, input, saveButton, message, openButton);
    container.appendChild(form);
    let saving = false;
    let saved = false;
    rankingRepository.getLastNickname().then(nickname => {
        if (!input.value) input.value = nickname;
    }).catch(error => { message.textContent = error.message; });
    form.onsubmit = async event => {
        event.preventDefault();
        if (saving || saved) return;
        saving = true;
        saveButton.disabled = true;
        try {
            await rankingRepository.saveResult(input.value, summary, percent => {
                message.textContent = `Sprawdzanie wyniku… ${percent}%`;
            });
            saved = true;
            if (typeof clearCompletedGameSave === 'function') clearCompletedGameSave(summary.runId);
            input.disabled = true;
            message.textContent = 'Wynik zapisany! Możesz teraz otworzyć ranking.';
            saveButton.textContent = 'WYNIK ZAPISANY';
        } catch (error) {
            message.textContent = error.message;
        } finally {
            saving = false;
            saveButton.disabled = saved;
        }
    };
}

async function showRanking() {
    if (document.getElementById('rankingDialog')) return;
    const dialog = document.createElement('dialog');
    dialog.id = 'rankingDialog';
    dialog.className = 'ranking';
    dialog.setAttribute('aria-labelledby', 'rankingTitle');
    const title = document.createElement('h2');
    title.id = 'rankingTitle';
    title.textContent = 'Ranking';
    const description = document.createElement('p');
    description.textContent = onlineRanking
        ? 'Wspólny ranking wszystkich graczy. Punkty zweryfikowane przez serwer gry.'
        : 'Najlepszy wynik każdego lokalnego profilu. Wygrane i przegrane razem.';
    const content = document.createElement('div');
    content.className = 'ranking__content';
    content.setAttribute('tabindex', '0');
    content.setAttribute('role', 'region');
    content.setAttribute('aria-label', 'Ranking graczy.');
    content.textContent = 'Wczytywanie…';
    const close = createRankingButton('ZAMKNIJ', () => dialog.close());
    const mapFilter = document.createElement('select');
    mapFilter.id = 'rankingMapFilter';
    mapFilter.setAttribute('aria-label', 'Wielkość mapy w rankingu');
    for (const map of Object.values(MAP_SIZES)) {
        const option = document.createElement('option');
        option.value = map.id;
        option.textContent = map.name + ' · ' + map.rows + ' × ' + map.columns;
        mapFilter.appendChild(option);
    }
    mapFilter.value = activeMapId;
    const mapLabel = document.createElement('label');
    mapLabel.htmlFor = mapFilter.id;
    mapLabel.textContent = 'Wielkość mapy';
    const modeFilter = document.createElement('select');
    modeFilter.id = 'rankingModeFilter';
    for (const [value, text] of [['standard', 'Klasyczny · 10 rund'], ['endless', 'Bez końca']]) {
        const option = document.createElement('option');
        option.value = value;
        option.textContent = text;
        modeFilter.appendChild(option);
    }
    modeFilter.value = gameState.gameMode;
    const modeLabel = document.createElement('label');
    modeLabel.htmlFor = modeFilter.id;
    modeLabel.textContent = 'Tryb gry';
    const balanceFilter = document.createElement('select');
    balanceFilter.id = 'rankingBalanceFilter';
    for (const [value, text] of [['current', 'Obecny balans'], ['legacy', 'Archiwum'], ['all', 'Wszystkie wersje']]) {
        const option = document.createElement('option');
        option.value = value;
        option.textContent = text;
        balanceFilter.appendChild(option);
    }
    balanceFilter.value = gameState.balanceVersion >= 3 ? 'current' : 'legacy';
    const balanceLabel = document.createElement('label');
    balanceLabel.htmlFor = balanceFilter.id;
    balanceLabel.textContent = 'Zasady punktacji';
    const filters = document.createElement('div');
    filters.className = 'ranking__filters';
    for (const [label, control] of [[modeLabel, modeFilter], [mapLabel, mapFilter], [balanceLabel, balanceFilter]]) {
        const field = document.createElement('div');
        field.className = 'ranking__filter';
        field.append(label, control);
        filters.appendChild(field);
    }
    dialog.append(title, description, filters, content, close);
    dialog.addEventListener('close', () => dialog.remove());
    dialog.addEventListener('keydown', event => event.stopPropagation());
    document.body.appendChild(dialog);
    dialog.showModal();
    let requestVersion = 0;
    async function refreshRanking() {
        const version = ++requestVersion;
        description.textContent = balanceFilter.value === 'current'
            ? 'Ranking obecnych zasad punktacji. Starsze wyniki znajdziesz w archiwum.'
            : balanceFilter.value === 'legacy' ? 'Archiwum wyników poprzednich zasad punktacji.'
                : 'Wyniki wszystkich wersji razem. Starsze zasady dawały inne premie.';
        try {
            const results = await rankingRepository.getLeaderboard(mapFilter.value, modeFilter.value, balanceFilter.value);
            if (version !== requestVersion) return;
            content.replaceChildren();
            if (!results.length) {
                content.textContent = 'Brak zapisanych wyników. Zapisz wynik po zakończeniu gry.';
                return;
            }
            const table = document.createElement('table');
            const header = document.createElement('tr');
            for (const text of ['Miejsce', 'Gracz', 'Punkty', 'Wynik gry', 'Data']) {
                const cell = document.createElement('th');
                cell.scope = 'col';
                cell.textContent = text;
                header.appendChild(cell);
            }
            const head = document.createElement('thead');
            head.appendChild(header);
            const body = document.createElement('tbody');
            let previousScore = null;
            let place = 0;
            results.forEach((result, index) => {
                if (result.totalScore !== previousScore) place = index + 1;
                previousScore = result.totalScore;
                const row = document.createElement('tr');
                row.dataset.place = String(place);
                for (const value of [place, result.nickname, `${formatScore(result.totalScore)} pkt`,
                    result.gameMode === 'endless' ? `Przetrwane rundy: ${Math.max(0, (result.reachedLevel ?? 1) - 1)}` : result.status === 'won' ? 'Wygrana' : 'Przegrana', new Date(result.finishedAt).toLocaleString('pl-PL')]) {
                    const cell = document.createElement('td');
                    cell.dataset.label = ['Miejsce', 'Gracz', 'Punkty', 'Wynik gry', 'Data'][row.children.length];
                    cell.textContent = value;
                    if (row.children.length === 0) {
                        const badge = document.createElement('span');
                        badge.className = 'ranking__place';
                        badge.textContent = value;
                        cell.textContent = '';
                        cell.appendChild(badge);
                    } else if (row.children.length === 3) {
                        const badge = document.createElement('span');
                        badge.className = `ranking__status${result.status === 'won' ? ' ranking__status--won' : ''}`;
                        badge.textContent = value;
                        cell.textContent = '';
                        cell.appendChild(badge);
                    }
                    row.appendChild(cell);
                }
                body.appendChild(row);
            });
            table.append(head, body);
            content.appendChild(table);
        } catch (error) {
            if (version === requestVersion) content.textContent = error.message;
        }
    }
    mapFilter.onchange = refreshRanking;
    modeFilter.onchange = refreshRanking;
    balanceFilter.onchange = refreshRanking;
    await refreshRanking();
}
