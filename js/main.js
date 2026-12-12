// ------------------------- Skalowanie całej gry -------------------------
function updateAppScale() {
    syncDeviceLayout();
    fitBoardToViewport();
    renderGameState();
    positionBuildingUpgrade();
}

function isMobileInterface() {
    const device = typeof navigator === 'undefined' ? {} : navigator;
    return /Android|iPhone|iPad|iPod|Mobile|Tablet/i.test(device.userAgent || '') ||
        (/Macintosh/i.test(device.userAgent || '') && device.maxTouchPoints > 1) ||
        (window.matchMedia?.('(any-pointer: coarse)').matches ?? false);
}

function isMapMobileDevice() {
    const device = typeof navigator === 'undefined' ? {} : navigator;
    return device.userAgentData?.mobile === true || /Android|iPhone|iPad|iPod|Mobile|Tablet/i.test(device.userAgent || '') ||
        (/Macintosh/i.test(device.userAgent || '') && device.maxTouchPoints > 1) ||
        ((window.matchMedia?.('(any-pointer: coarse)').matches ?? false) &&
            !(window.matchMedia?.('(any-pointer: fine)').matches ?? false));
}
let mapPreparationPending = false;
function getPreferredMapId() {
    const stored = safeGetStoredValue('farmwarsMapId');
    return !isMapMobileDevice() && Object.hasOwn(MAP_SIZES, stored) ? stored : 'normal';
}

function selectMapSize(id) {
    if (gameState.gameStarted || mapPreparationPending || (isMapMobileDevice() && id !== 'normal')) return false;
    getMapDefinition(id);
    replaySession.clearPrepared();
    safeSetStoredValue('farmwarsMapId', id);
    initializeGameModel(Math.floor(Math.random() * 4294967296), Date.now() - performance.now(), {
        mapId: id, gameSpeed: gameState.gameSpeed, gameMode: gameState.gameMode
    });
    renderBoard();
    fitBoardToViewport();
    renderGameState();
    syncMapChoiceUI();
    return true;
}

function syncMapChoiceUI() {
    const mode = document.getElementById('gameModeChoice');
    if (mode) {
        mode.value = gameState.gameMode;
        const standard = mode.querySelector('option[value="standard"]');
        if (standard) standard.textContent = `Klasyczny · ${gameState.standardRounds ?? 10} rund`;
        mode.disabled = gameState.gameStarted || mapPreparationPending;
    }
    const choices = document.getElementById('mapChoices');
    if (!choices) return;
    choices.classList.toggle('map-choices--mobile', isMapMobileDevice());
    for (const button of choices.children) {
        button.disabled = gameState.gameStarted || mapPreparationPending || (isMapMobileDevice() && button.dataset.mapId !== 'normal');
        button.setAttribute('aria-pressed', String(button.dataset.mapId === activeMapId));
    }
    const notice = document.getElementById('mapMobileNotice');
    if (notice) notice.hidden = !isMapMobileDevice();
}

function mountMapChoices() {
    const choices = document.getElementById('mapChoices');
    if (!choices) return;
    choices.replaceChildren();
    for (const map of Object.values(MAP_SIZES)) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'map-choice';
        button.dataset.mapId = map.id;
        const preview = document.createElement('span');
        preview.className = 'map-choice__preview';
        preview.style.setProperty('--map-columns', map.columns);
        preview.style.setProperty('--map-rows', map.rows);
        preview.setAttribute('aria-hidden', 'true');
        const label = document.createElement('span');
        label.textContent = `${map.name} · ${map.rows} × ${map.columns} · ${map.rows * map.columns} pól`;
        button.append(preview, label);
        button.onclick = () => selectMapSize(map.id);
        choices.appendChild(button);
    }
    syncMapChoiceUI();
}

function syncFullscreenButton() {
    const button = document.getElementById('fullscreenButton');
    if (!button) return;
    button.hidden = !document.documentElement?.requestFullscreen || document.fullscreenEnabled === false;
    const active = Boolean(document.fullscreenElement);
    button.textContent = active ? 'WYJDŹ Z PEŁNEGO EKRANU' : 'PEŁNY EKRAN';
    button.setAttribute('aria-pressed', String(active));
    if (active) {
        const prompt = document.getElementById('fullscreenPrompt');
        if (prompt) prompt.hidden = true;
    }
}

async function enterFullscreenAfterRotation() {
    if (!isMobileInterface() || isPortraitBlocked() || document.fullscreenElement ||
        !document.documentElement?.requestFullscreen || document.fullscreenEnabled === false) return;
    try {
        await document.documentElement.requestFullscreen();
        try { await window.screen?.orientation?.lock?.('landscape'); } catch { /* Obrót ręczny. */ }
        syncFullscreenButton();
        syncDeviceLayout();
    } catch {
        const status = document.getElementById('mobileLaunchStatus');
        if (status) status.textContent = 'Dotknij przycisku ponownie, aby włączyć pełny ekran.';
    }
    scheduleAppScaleUpdate();
}

async function toggleFullscreen() {
    const status = document.getElementById('fullscreenStatus');
    if (status) status.textContent = '';
    try {
        if (document.fullscreenElement) {
            await document.exitFullscreen();
        } else {
            await document.documentElement.requestFullscreen();
            if (isMobileInterface()) {
                try { await window.screen?.orientation?.lock?.('landscape'); } catch { /* Obrót ręczny pozostaje dostępny. */ }
            }
        }
    } catch {
        if (status) status.textContent = 'Nie udało się włączyć pełnego ekranu. Spróbuj ponownie.';
    }
    syncFullscreenButton();
    scheduleAppScaleUpdate();
}

function isPortraitBlocked() {
    return isMobileInterface() && window.innerHeight > window.innerWidth;
}

function syncDeviceLayout() {
    if (isMapMobileDevice() && !gameState.gameStarted && !mapPreparationPending && activeMapId !== 'normal') selectMapSize('normal');
    syncMapChoiceUI();
    const viewport = window.visualViewport;
    const viewportStyle = document.documentElement?.style;
    viewportStyle?.setProperty('--viewport-height', `${viewport?.height ?? window.innerHeight}px`);
    viewportStyle?.setProperty('--viewport-width', `${viewport?.width ?? window.innerWidth}px`);
    viewportStyle?.setProperty('--viewport-top', `${viewport?.offsetTop ?? 0}px`);
    viewportStyle?.setProperty('--viewport-left', `${viewport?.offsetLeft ?? 0}px`);
    const mobile = isMobileInterface();
    const blocked = isPortraitBlocked() && !gameState.gameEnded;
    const needsFullscreen = mobile && !blocked && !gameState.gameEnded && !document.fullscreenElement &&
        Boolean(document.documentElement?.requestFullscreen) && document.fullscreenEnabled !== false;
    document.body.classList.toggle('fullscreen-entry', needsFullscreen);
    const launch = document.getElementById('mobileLaunch');
    if (launch) launch.hidden = !needsFullscreen;
    const prompt = document.getElementById('fullscreenPrompt');
    if (prompt) prompt.hidden = !needsFullscreen;
    document.body.classList.toggle('mobile-interface', mobile);
    document.body.classList.toggle('orientation-blocked', blocked);
    const guard = document.getElementById('rotationGuard');
    if (guard) guard.hidden = !blocked;
    const app = document.getElementById('appScale');
    if (app) app.inert = blocked || needsFullscreen;
    if (blocked || needsFullscreen) {
        closeBuildingUpgrade();
        document.getElementById('rankingDialog')?.close();
        if (gameState.gameStarted && !gameState.gamePaused && !gameState.gameEnded) setGamePaused(true);
    }
}

function fitBoardToViewport() {
    const grid = document.getElementById('gameGrid');
    const board = document.getElementById('gameBoard');
    if (!grid || !board) return;

    const house = board.querySelector('.game-board__house-slot');
    if (!house) return;
    const gap = parseFloat(getComputedStyle(board).columnGap) || 0;
    const availableWidth = Math.max(0, board.clientWidth - house.offsetWidth - gap);
    const core = document.querySelector('.game-core');
    const stage = document.querySelector('.game-core__stage');
    const stageStyle = stage ? getComputedStyle(stage) : null;
    const verticalPadding = (parseFloat(stageStyle?.paddingTop) || 0) + (parseFloat(stageStyle?.paddingBottom) || 0);
    const availableHeight = Math.max(0, Math.min(board.clientHeight, core ? core.clientHeight - verticalPadding : board.clientHeight));
    const width = Math.min(availableWidth, availableHeight * GAME_CONFIG.columns / GAME_CONFIG.rows);
    grid.style.width = Math.max(0, width) + 'px';
}

let appScaleResizeFrame = 0;
let selectedItemToPlace = null;
let removingBuilding = false;
let draggedItem = null;
let selectedBuilding = null;
const SHOP_SHORTCUTS = ['cannon', 'seedling', 'woodFence', 'stoneWall', 'quarry'];
const LOCAL_GAME_SAVE_KEY = 'farmwarsGameV2';
let nextLocalSaveAt = 0;
let savedResultRunId = null;

function saveLocalGame() {
    if (!gameState.gameStarted) return;
    if (gameState.gameEnded && savedResultRunId === scoreState.runId) return;
    const snapshot = exportGameState();
    snapshot.verification = replaySession.export();
    safeSetStoredValue(LOCAL_GAME_SAVE_KEY, JSON.stringify(snapshot));
    nextLocalSaveAt = performance.now() + 5000;
}

function clearCompletedGameSave(runId) {
    if (gameState.gameEnded && scoreState.runId === runId) savedResultRunId = runId;
    try {
        const saved = JSON.parse(safeGetStoredValue(LOCAL_GAME_SAVE_KEY) || 'null');
        if (saved?.state?.gameEnded && saved.score?.runId === runId) safeSetStoredValue(LOCAL_GAME_SAVE_KEY, '');
    } catch { /* Uszkodzony lub inny zapis pozostaje bez zmian. */ }
}

function showSavedGameChoice(onContinue, onRestart) {
    const menu = document.getElementById('gameMenu');
    const choice = document.getElementById('savedGameChoice');
    const resume = document.getElementById('continueSavedGameButton');
    const restart = document.getElementById('restartSavedGameButton');
    if (!menu || !choice || !resume || !restart) return false;
    function choose(action) {
        choice.hidden = true;
        menu.classList.remove('menu--saved-game');
        action();
    }
    menu.classList.add('menu--saved-game');
    choice.hidden = false;
    resume.onclick = () => choose(onContinue);
    restart.onclick = () => choose(onRestart);
    return true;
}

function offerLocalGameResume() {
    const saved = safeGetStoredValue(LOCAL_GAME_SAVE_KEY);
    if (!saved) return;
    try {
        const completed = JSON.parse(saved).state?.gameEnded;
        const button = document.getElementById('continueSavedGameButton');
        if (button) button.textContent = completed ? 'Wróć do zapisu wyniku' : 'Kontynuuj grę';
    } catch { /* Walidacja zapisu odbywa się po wybraniu kontynuacji. */ }
    const returnToSelection = () => {
        safeSetStoredValue(LOCAL_GAME_SAVE_KEY, '');
        selectMapSize(getPreferredMapId());
    };
    showSavedGameChoice(() => {
        try {
            const snapshot = JSON.parse(saved);
            if (isMapMobileDevice() && (snapshot.state?.mapId ?? 'normal') !== 'normal') {
                const status = document.getElementById('fullscreenStatus');
                if (status) status.textContent = 'Ten zapis większej mapy można wznowić na komputerze. Zapis został zachowany.';
                offerLocalGameResume();
                return;
            }
            if (!snapshot.state.gameStarted) throw new TypeError();
            snapshot.state.gamePaused = true;
            replaySession.restore(snapshot.verification);
            restoreGameView(snapshot);
        } catch {
            returnToSelection();
            return;
        }
        if (!gameState.tutorialVisible) setGamePaused(false);
    }, returnToSelection);
}

function scheduleAppScaleUpdate() {
    if (appScaleResizeFrame) cancelAnimationFrame(appScaleResizeFrame);
    appScaleResizeFrame = requestAnimationFrame(() => {
        appScaleResizeFrame = 0;
        updateAppScale();
    });
}

function setGamePaused(shouldPause, options = {}) {
    if (!shouldPause && (isPortraitBlocked() || document.body?.classList?.contains('fullscreen-entry'))) return;
    if (gameState.gameEnded) return;
    if (!shouldPause && (!gameState.gameStarted || gameState.tutorialVisible || document.hidden)) return;
    if (gameState.gamePaused === shouldPause) return;
    setSimulationPaused(shouldPause, performance.now());
    if (gameState.gamePaused) stopGameFrame();
    else scheduleGameFrame();
    renderGameState();
    if (!gameState.gameEnded) syncPauseView(shouldPause, options.showMenu ?? true);
    if (shouldPause) saveLocalGame();
}

function syncPauseView(shouldPause, showMenu) {
    const menu = document.getElementById('gameMenu');
    const app = document.getElementById('appScale');
    app?.classList[shouldPause ? 'add' : 'remove']('app-scale--paused');
    updateScoreUI();

    if (shouldPause) {
        if (menu && showMenu) {
            menu.classList.remove('is-hidden');
            menu.style.zIndex = '10000000';

            const startBtn = document.getElementById('startGameButton');
            if (startBtn) startBtn.textContent = 'WZNÓW GRĘ';

            const controls = menu.querySelectorAll('button, input, select');
            controls.forEach(c => c.style.zIndex = '10000001');
        }

        selectedItemToPlace = null;
        return;
    }

    if (menu) {
        menu.classList.add('is-hidden');
        menu.style.zIndex = '';

        const startBtn = document.getElementById('startGameButton');
        if (startBtn) startBtn.textContent = 'ZAGRAJ';

        const controls = menu.querySelectorAll('button, input, select');
        controls.forEach(c => c.style.zIndex = '');
    }
}

function togglePause() {
    if (!gameState.gameStarted || gameState.gameEnded || gameState.tutorialVisible) return;
    setGamePaused(!gameState.gamePaused);
}

window.addEventListener('resize', scheduleAppScaleUpdate);
window.addEventListener('orientationchange', scheduleAppScaleUpdate);
let fullscreenEscapeGuardUntil = 0;
let fullscreenEscapeCaptured = false;
async function handleFullscreenChange() {
    if (!document.fullscreenElement) {
        // Escape może dotrzeć przed fullscreenchange albo już po nim.
        fullscreenEscapeGuardUntil = performance.now() + 300;
        if (gameState.gameStarted && !gameState.gameEnded) setGamePaused(true);
    }
    syncFullscreenButton();
    scheduleAppScaleUpdate();
    fullscreenEscapeCaptured = false;
    if (document.fullscreenElement && navigator.keyboard?.lock) {
        try {
            await navigator.keyboard.lock(['Escape']);
            fullscreenEscapeCaptured = Boolean(document.fullscreenElement);
        } catch { /* Bez zgody przeglądarki wyjście nadal otwiera pauzę. */ }
    } else {
        navigator.keyboard?.unlock?.();
    }
}
document.addEventListener('fullscreenchange', handleFullscreenChange);
window.matchMedia?.('(any-pointer: coarse)').addEventListener?.('change', scheduleAppScaleUpdate);
window.addEventListener('scroll', positionBuildingUpgrade, { capture: true, passive: true });
window.visualViewport?.addEventListener('resize', scheduleAppScaleUpdate);
window.visualViewport?.addEventListener('scroll', positionBuildingUpgrade);
document.addEventListener('visibilitychange', () => {
    if (document.hidden && gameState.gameStarted && !gameState.gamePaused) setGamePaused(true);
    if (document.hidden) saveLocalGame();
});
window.addEventListener('pagehide', () => {
    if (gameState.gameStarted && !gameState.gamePaused) setGamePaused(true);
    saveLocalGame();
});

// ------------------------- System Przeciągania (Drag & Drop) -------------------------
function handleDragStart(e) {
    const button = e.currentTarget || e.target.closest('button');
    const itemId = button?.id?.replace('Button', '');

    if (!itemId || !canAfford(itemId) || gameState.gamePaused) {
        e.preventDefault();
        return;
    }

    draggedItem = itemId;
    removingBuilding = false;
    e.dataTransfer.setData('text/plain', itemId);
    e.dataTransfer.effectAllowed = 'move';
    updateVisualHighlights();
}

function handleDragOver(e) {
    e.preventDefault(); 
}

function handleDrop(e) {
    e.preventDefault();
    const tile = e.target.closest('.game-tile');
    if (tile && draggedItem) {
        handlePlayerAction({ type: 'place', tileId: tileIds.get(tile), item: draggedItem });
    }
    draggedItem = null;
    updateVisualHighlights();
}

function updateVisualHighlights() {
    const playing = gameState.gameStarted && !gameState.gamePaused &&
        !gameState.gameEnded && !gameState.tutorialVisible;
    if (!playing) removingBuilding = false;
    const removeButton = document.getElementById('removeBuildingButton');
    if (removeButton) {
        removeButton.disabled = !playing;
        if (removeButton.getAttribute('aria-pressed') !== String(removingBuilding)) {
            removeButton.setAttribute('aria-pressed', String(removingBuilding));
        }
        const hint = document.getElementById('demolitionHint');
        const text = removingBuilding ? 'Wybierz obiekt' : `Zwrot ${GAME_CONFIG.removalRefundRate * 100}%`;
        if (hint && hint.textContent !== text) hint.textContent = text;
    }
    if (!playing || (selectedItemToPlace && !canAfford(selectedItemToPlace))) {
        selectedItemToPlace = null;
    }
    const item = draggedItem || selectedItemToPlace;
    const canPlace = playing && item && canAfford(item);
    for (const id of SHOP_SHORTCUTS) {
        const button = document.getElementById(`${id}Button`);
        const pressed = Boolean(canPlace && item === id);
        if (button && button.getAttribute('aria-pressed') !== String(pressed)) {
            button.setAttribute('aria-pressed', String(pressed));
        }
    }
    for (const tile of gameState.tiles) {
        tileViews[tile.id]?.element.classList.toggle('game-tile--can-place',
            Boolean(canPlace && !isTileOccupied(tile)));
        tileViews[tile.id]?.element.classList.toggle('game-tile--can-remove',
            removingBuilding && canRemoveBuilding(tile.object));
    }
}

const RESOURCE_LABELS = {
    wood: 'Drewno',
    stone: 'Kamień',
    seeds: 'Nasiona'
};

const RESOURCE_ICONS = {
    wood: 'assets/images/log.webp',
    stone: 'assets/images/stone.webp',
    seeds: 'assets/images/seeds.webp'
};

function renderShopCosts() {
    Object.keys(shopItems).forEach(item => {
        const container = document.getElementById(`${item}Costs`);
        if (!container) return;

        container.innerHTML = '';
        const cost = getShopCost(item);
        if (!cost) {
            const entry = container.closest('.shop-item');
            if (entry) entry.hidden = true;
            return;
        }
        if (Object.keys(cost).length === 0) {
            const label = document.createElement('div');
            label.className = 'shop-item__cost';
            label.textContent = 'Za darmo';
            container.appendChild(label);
            return;
        }

        Object.entries(cost).forEach(([resource, amount]) => {
            const row = document.createElement('div');
            row.className = 'shop-item__cost';
            row.dataset.resource = resource;

            const icon = document.createElement('img');
            icon.className = 'shop-item__cost-icon';
            icon.alt = RESOURCE_LABELS[resource] || resource;
            icon.src = RESOURCE_ICONS[resource] || '';

            const value = document.createElement('span');
            value.className = 'shop-item__cost-value';
            value.textContent = `x${amount}`;

            row.append(icon, value);
            container.appendChild(row);
        });
    });
}

const TUTORIAL_STORAGE_KEY = 'farmwarsTutorialCompletedV2';
const TUTORIAL_STEPS = [
    {
        title: 'Zbieraj surowce',
        text: 'Klikaj trawę po nasiona i złoża po kamień. Zapas na start pozwala od razu posadzić drzewo, postawić kamieniołom i pierwszą armatę. Najpierw zabezpiecz kilka linii, potem rozwijaj produkcję.'
    },
    {
        title: 'Buduj z topbaru',
        text: `Dotknij lub kliknij przedmiot w sklepie, a następnie podświetlone wolne pole. Ponowne wybranie przedmiotu anuluje budowę. Na komputerze możesz też przeciągać lub używać klawiszy 1–5. Ceny są pod przyciskami; wybór wymaga odpowiednich surowców.`
    },
    {
        title: 'Posadź drzewo',
        text: `${GAME_CONFIG.freeLocalPurchases ? 'Sadzonka jest darmowa.' : `Sadzonka kosztuje ${shopItems.seedling.seeds} nasion.`} Wyrasta po ${GAME_CONFIG.treeGrowthTime / 1000} sekundach czasu gry. Dojrzałe drzewo samo dodaje ${balanceValue('treeWoodPerLevel')[0]} drewna co ${balanceValue('treeProductionInterval') / 1000} sekund. Kliknij drzewo, aby je ulepszyć. Ulepszenia wymagają drewna i nasion.`
    }, {
        title: 'Postaw kamieniołom',
        text: `${GAME_CONFIG.freeLocalPurchases ? 'Kamieniołom jest darmowy.' : `Kamieniołom kosztuje ${shopItems.quarry.stone} kamienia i ${shopItems.quarry.wood} drewna.`} Na poziomie 1 daje ${balanceValue('quarryStonePerLevel')[0]} kamienia co ${balanceValue('quarryProductionInterval') / 1000} sekund. Kliknij kamieniołom lub dojrzałe drzewo, aby je ulepszyć.`
    },
    {
        title: 'Armaty strzelają same',
        text: `Armata strzela do robaków w swoim rzędzie. Kliknij armatę, aby ulepszyć ją za kamień do poziomu 5. Płoty i jeże przeciwpancerne zatrzymują robaki. Jeże można ulepszać do poziomu 5 i naprawiać za kamień, a po pierwszym trafieniu potwora zobaczysz pasek życia zaatakowanego obiektu.`
    },
    {
        title: 'Przygotuj się na falę',
        text: 'W menu sprawdzisz zapowiedź fali. Klikaj lub przytrzymaj potwora, aby atakować: 3 obrażenia, maksymalnie raz na 0,2 s czasu gry. Po rundach 4 i 8 masz czas na odbudowę. Farma ma 3 punkty ochrony. Lód zatrzymuje strzelanie, ogień mocniej niszczy drewno, a kret od rundy 4 zabiera małe potwory. W walce produkcja wynosi 75%.'
    },
    {
        title: 'Wstrzymaj grę',
        text: 'Menu i Esc wstrzymują grę. Jeśli masz wybrany przedmiot, Esc najpierw anuluje wybór.'
    }
];

function renderTutorialStep() {
    const title = document.getElementById('tutorialStepTitle');
    const text = document.getElementById('tutorialStepText');
    const progress = document.getElementById('tutorialStepProgress');
    const nextBtn = document.getElementById('tutorialNextButton');

    const total = TUTORIAL_STEPS.length;
    const step = Math.min(gameState.tutorialStep, total - 1);
    const current = TUTORIAL_STEPS[step];

    if (title) title.textContent = current.title;
    if (text) text.textContent = current.text;
    if (progress) progress.textContent = `${step + 1}/${total}`;
    if (nextBtn) nextBtn.textContent = step >= total - 1 ? 'Zakończ' : 'Dalej';
}

function showTutorial() {
    const overlay = document.getElementById('tutorialOverlay');
    if (!overlay) return;

    gameState.tutorialVisible = true;
    gameState.gameStarted = true;
    gameState.tutorialStep = 0;
    setGamePaused(true, { showMenu: false });
    renderTutorialStep();
    overlay.classList.remove('is-hidden');
}

function finishTutorial() {
    const overlay = document.getElementById('tutorialOverlay');
    if (overlay) overlay.classList.add('is-hidden');

    gameState.tutorialVisible = false;
    gameState.tutorialCompleted = true;
    safeSetStoredValue(TUTORIAL_STORAGE_KEY, '1');
    gameState.tutorialStep = 0;
    setGamePaused(false, { showMenu: false });
    saveLocalGame();
}

function advanceTutorial() {
    if (!gameState.tutorialVisible) return;

    if (gameState.tutorialStep >= TUTORIAL_STEPS.length - 1) {
        finishTutorial();
        return;
    }

    gameState.tutorialStep += 1;
    renderTutorialStep();
    saveLocalGame();
}

function skipTutorial() {
    if (!gameState.tutorialVisible) return;
    finishTutorial();
}

function handleStartButton() {
    if (!gameState.gameStarted && isMapMobileDevice() && activeMapId !== 'normal') selectMapSize('normal');
    if (isPortraitBlocked()) return;
    if (!gameState.gameStarted && onlineRanking && !replaySession.ready) {
        mapPreparationPending = true;
        syncMapChoiceUI();
        const button = document.getElementById('startGameButton');
        if (button) button.disabled = true;
        return replaySession.prepare().then(() => {
            mapPreparationPending = false;
            syncMapChoiceUI();
            return handleStartButton();
        }).catch(error => {
            const status = document.getElementById('fullscreenStatus');
            if (status) status.textContent = error.message;
        }).finally(() => { mapPreparationPending = false; syncMapChoiceUI(); if (button) button.disabled = false; });
    }
    if (!gameState.gameStarted) {
        if (gameState.gameEnded || document.hidden) return;
        captureBoardGeometry();
        startScore(replaySession.clientRunId);
        gameState.gameStarted = true;
        syncMapChoiceUI();
        updateScoreUI();
        const menu = document.getElementById('gameMenu');
        if (menu) menu.classList.add('is-hidden');
        showTutorial();
        saveLocalGame();
        return;
    }

    togglePause();
}

function updateTimerUI() {
    const statusBox = document.getElementById('statusContainer');
    if (!statusBox) return;
    const speed = `<span class="topBar__speed" id="gameSpeedStatus">${formatGameSpeed(gameState.gameSpeed)}</span>`;
    const wave = `<span class="topBar__level">Fala <strong id="levelDisplay">${gameState.level}</strong>${gameState.balanceVersion >= 3 ? `<small class="farm-protection">Ochrona ${gameState.farmHealth}/3</small>` : ''}</span>`;
    const forecast = gameState.balanceVersion >= 3 ? getWaveDefinition() : null;
    statusBox.title = forecast ? `${forecast.name}. Małe: ${Math.round(forecast.normal * getWaveEnemyMultiplier())}, bossowie: ${Math.round(forecast.boss * getWaveEnemyMultiplier())}, Master: ${Math.round(forecast.master * getWaveEnemyMultiplier())}. Produkcja podczas walki: 75%.` : '';

    if (gameState.isInvasionActive) {
        statusBox.innerHTML = `${wave}
            <span class="topBar__combat-count">
                <span>${gameState.balanceVersion >= 3 ? 'Postęp' : 'Pokonano'}</span>
                <span class="topBar__combat-value"><strong id="defeatedCount">${gameState.enemiesDefeated}</strong><span> / ${gameState.totalEnemiesInWave}</span></span>
            </span>
            ${speed}
            <progress class="topBar__countdown topBar__countdown--combat" value="${gameState.enemiesDefeated}" max="${Math.max(1, gameState.totalEnemiesInWave)}" aria-label="Postęp fali"></progress>`;
    } else {
        const min = Math.floor(gameState.prepTime / 60);
        const sec = gameState.prepTime % 60;
        statusBox.innerHTML = `
            ${wave}
            <span class="topBar__timer-label">Atak za <strong id="prepTimer">${min}:${String(sec).padStart(2, '0')}</strong></span>
            ${speed}
            <progress class="topBar__countdown" value="${gameState.prepTime}" max="${getPreparationSeconds()}" aria-label="Czas do ataku"></progress>
        `;
    }
}

function formatGameSpeed(speed) {
    return speed.toFixed(2).replace('.', ',') + '×';
}

function updateGameSpeedUI() {
    const value = formatGameSpeed(gameState.gameSpeed);
    const difficulty = getGameDifficulty();
    const difficultyLabel = { Easy: 'Łatwy', Normal: 'Normalny', Hard: 'Trudny', 'Very Hard': 'Bardzo trudny' }[difficulty];
    const slider = document.getElementById('volumeRange');
    if (slider) {
        slider.value = String(gameState.gameSpeed);
        slider.setAttribute('aria-valuetext', `${value} — ${difficultyLabel}`);
        const progress = (gameState.gameSpeed - 0.75) / (3 - 0.75) * 100;
        slider.style.setProperty('--speed-progress', `${progress}%`);
        slider.style.setProperty('--speed-color', { Easy: '#63853c', Normal: '#b78430', Hard: '#bd622d', 'Very Hard': '#a34232' }[difficulty]);
    }
    const output = document.getElementById('gameSpeedValue');
    if (output) output.textContent = value;
    const level = document.getElementById('gameDifficultyValue');
    if (level) level.textContent = difficultyLabel;
    const app = document.getElementById('appScale');
    app?.style.setProperty('--game-speed', String(getEffectiveGameSpeed()));
    updateTimerUI();
}

function positionBuildingUpgrade() {
    if (!selectedBuilding) return;
    const panel = document.getElementById('buildingUpgrade');
    const tile = tileViews[selectedBuilding.tileId]?.element;
    if (!panel || panel.hidden || !tile) return;

    const bottomPanel = isMobileInterface() ||
        (window.matchMedia?.('(max-width: 768px), (hover: none) and (pointer: coarse)').matches ?? window.innerWidth <= 768);
    if (bottomPanel) {
        panel.style.left = '';
        panel.style.top = '';
        return;
    }

    const anchor = tile.getBoundingClientRect();
    const { width, height } = panel.getBoundingClientRect();
    const gap = 8;
    const viewport = window.visualViewport;
    const leftEdge = viewport?.offsetLeft ?? 0;
    const topEdge = viewport?.offsetTop ?? 0;
    const rightEdge = leftEdge + (viewport?.width ?? window.innerWidth);
    const bottomEdge = topEdge + (viewport?.height ?? window.innerHeight);
    let left = anchor.right;
    let top = anchor.top;

    if (left + width > rightEdge - gap) {
        left = anchor.left - width;
        if (left < leftEdge + gap) {
            left = anchor.left + (anchor.width - width) / 2;
            top = anchor.bottom;
            if (top + height > bottomEdge - gap) top = anchor.top - height;
        }
    }

    panel.style.left = `${Math.max(leftEdge + gap, Math.min(left, rightEdge - width - gap))}px`;
    panel.style.top = `${Math.max(topEdge + gap, Math.min(top, bottomEdge - height - gap))}px`;
}

function updateBuildingUpgrade() {
    const panel = document.getElementById('buildingUpgrade');
    if (!panel || (panel.hidden && !selectedBuilding)) return;
    const object = gameState.tiles[selectedBuilding?.tileId]?.object;
    const selected = object && object.id === selectedBuilding.objectId ? object : null;
    const repair = selected?.type === 'woodFence' ? getFenceRepair(selected) : null;
    const machineRepair = selected && ['cannon', 'quarry', 'stoneWall'].includes(selected.type) ? getBuildingRepair(selected) : null;
    const info = repair || getProducerUpgrade(selected);
    if (!info || gameState.gamePaused || gameState.gameEnded) {
        closeBuildingUpgrade();
        return;
    }
    const unit = info.resource === 'wood' ? 'drewna' : 'kamienia';
    const names = { tree: 'Drzewo', quarry: 'Kamieniołom', cannon: 'Armata', woodFence: 'Płot', stoneWall: 'Jeż przeciwpancerny' };
    const name = names[object.type];
    const button = document.getElementById('upgradeBuildingButton');
    const title = document.getElementById('buildingUpgradeTitle');
    const level = document.getElementById('buildingUpgradeLevel');
    const icon = document.getElementById('buildingUpgradeIcon');
    const production = document.getElementById('buildingUpgradeProduction');
    const costText = info.cost === 0 ? 'za darmo' : `${info.cost} ${unit}${info.seedCost ? ` + ${info.seedCost} nasion` : ''}`;
    const fullHealth = repair && object.hp >= repair.maxHp;
    const levelText = repair ? '' : `Poziom ${info.level}/${GAME_CONFIG.producerUpgradeCosts.length + 1}`;
    let productionText;
    let buttonText;
    if (repair) {
        const health = fullHealth ? object.hp : `${object.hp} → ${repair.repairedHp}`;
        productionText = `Życie: ${health} / ${repair.maxHp}`;
        buttonText = fullHealth ? 'Pełne życie' : `Napraw · ${costText}`;
    } else if (object.type === 'stoneWall') {
        const health = info.nextMaxHp === undefined ? info.maxHp : `${info.maxHp} → ${info.nextMaxHp}`;
        productionText = `Życie: ${Math.ceil(object.hp)} / ${info.maxHp} · Maksymalne HP: ${health}`;
        buttonText = info.cost === undefined ? 'Maksymalny poziom' : `Ulepsz na poziom ${info.level + 1} · ${costText}`;
    } else if (object.type === 'cannon') {
        const damage = info.nextDamage === undefined ? info.damage : `${info.damage} → ${info.nextDamage}`;
        productionText = `Obrażenia: ${damage} · strzał co 1 s`;
        buttonText = info.cost === undefined ? 'Maksymalny poziom' : `Ulepsz na poziom ${info.level + 1} · ${costText}`;
    } else {
        const amount = info.nextProduction === undefined ? info.production : `${info.production} → ${info.nextProduction}`;
        productionText = `Produkcja: ${amount} ${unit} co ${info.interval / 1000} s`;
        buttonText = info.cost === undefined ? 'Maksymalny poziom' : `Ulepsz na poziom ${info.level + 1} · ${costText}`;
    }
    if (title.textContent !== name) title.textContent = name;
    const iconPath = getBuildingImage(object.type, object.level);
    if (icon && icon.getAttribute('src') !== iconPath) icon.setAttribute('src', iconPath);
    const repairButton = document.getElementById('repairBuildingButton');
    const repairText = machineRepair ? (object.hp >= machineRepair.maxHp ? 'Pełne życie' :
        `Napraw · ${machineRepair.cost} kamienia · HP: ${Math.ceil(object.hp)} → ${Math.ceil(machineRepair.repairedHp)} / ${machineRepair.maxHp}`) : '';
    const repairChanged = repairButton && (repairButton.hidden !== !machineRepair || repairButton.textContent !== repairText);
    if (repairButton) {
        repairButton.hidden = !machineRepair;
        repairButton.textContent = repairText;
        repairButton.disabled = !machineRepair || object.hp >= machineRepair.maxHp || gameState.stoneCount < machineRepair.cost;
    }
    const reposition = panel.hidden || level.textContent !== levelText || button.textContent !== buttonText || repairChanged;
    if (level.textContent !== levelText) level.textContent = levelText;
    level.hidden = Boolean(repair);
    if (production.textContent !== productionText) production.textContent = productionText;
    if (button.textContent !== buttonText) button.textContent = buttonText;
    button.disabled = Boolean(fullHealth) || info.cost === undefined ||
        gameState[RESOURCE_BALANCES[info.resource]] < info.cost || gameState.seedCount < (info.seedCost ?? 0);
    panel.hidden = false;
    if (reposition) positionBuildingUpgrade();
}

function closeBuildingUpgrade() {
    tileViews[selectedBuilding?.tileId]?.element.classList.remove('game-tile--inspected');
    selectedBuilding = null;
    const panel = document.getElementById('buildingUpgrade');
    if (panel) panel.hidden = true;
}

function inspectBuilding(tileId) {
    if (gameState.gamePaused || gameState.gameEnded) return false;
    const object = gameState.tiles[tileId]?.object;
    if (!getProducerUpgrade(object) && !getFenceRepair(object)) return false;
    if (selectedBuilding?.tileId === tileId && selectedBuilding.objectId === object.id) return true;
    closeBuildingUpgrade();
    const molePanel = document.getElementById('lawnmowerPanel');
    if (molePanel) molePanel.hidden = true;
    selectedBuilding = { tileId, objectId: object.id };
    tileViews[tileId].element.classList.add('game-tile--inspected');
    updateBuildingUpgrade();
    return true;
}

function handleGridClick(event) {
    if (isPortraitBlocked() || gameState.gamePaused || gameState.gameEnded) return;
    const tile = event.target.closest('.game-tile');
    if (!tile) return;
    const tileId = tileIds.get(tile);
    if (removingBuilding) {
        if (handlePlayerAction({ type: 'remove', tileId })) {
            removingBuilding = false;
            updateVisualHighlights();
            saveLocalGame();
        }
        return;
    }
    if (selectedItemToPlace) {
        if (tile.classList.contains('game-tile--can-place') &&
            handlePlayerAction({ type: 'place', tileId, item: selectedItemToPlace })) {
            selectedItemToPlace = null;
            updateVisualHighlights();
            saveLocalGame();
        }
        return;
    }
    if (inspectBuilding(tileId)) return;
    closeBuildingUpgrade();
    handlePlayerAction({ type: 'collect', tileId });
}

function selectShopItem(item) {
    if (!gameState.gameStarted || gameState.gamePaused || gameState.gameEnded || gameState.tutorialVisible ||
        isPortraitBlocked() || draggedItem || !Object.hasOwn(shopItems, item) || !canAfford(item)) return false;
    removingBuilding = false;
    selectedItemToPlace = selectedItemToPlace === item ? null : item;
    closeBuildingUpgrade();
    updateVisualHighlights();
    return true;
}

function setGameSpeed(speed) {
    if (!changeGameSpeed(speed, performance.now())) return false;
    if (!gameState.gameEnded) replaySession.record({ type: 'speed', speed });
    safeSetStoredValue('gameSpeed', speed);
    updateGameSpeedUI();
    renderGameState();
    return true;
}

function updateShopButtons() {
    Object.keys(shopItems).forEach(id => {
        const btn = document.getElementById(`${id}Button`);
        if (btn) {
            const affordable = canAfford(id);
            btn.disabled = !affordable;
            btn.setAttribute('draggable', affordable && !isMobileInterface());
            const costs = document.getElementById(`${id}Costs`);
            const price = getShopCost(id);
            for (const row of costs?.children ?? []) {
                const resource = row.dataset.resource;
                if (resource && price) {
                    row.classList.toggle('shop-item__cost--missing', gameState[RESOURCE_BALANCES[resource]] < price[resource]);
                }
            }
        }
    });
    updateMaxCraftUI();
    updateCostPanel();
}

function updateLawnmowerUI() {
    const button = document.getElementById('lawnmowerButton');
    if (!button) return;
    const level = gameState.lawnmowerLevel;
    const active = level > 0 && gameState.lawnmowerEnabled;
    const available = gameState.lawnmowerEnabled && gameState.level >= 4;
    const newRules = gameState.balanceVersion >= 2;
    const disabled = !available || !gameState.gameStarted || gameState.gamePaused || gameState.gameEnded;
    button.disabled = disabled;
    const label = active ? 'Poz. ' + level + ' · ' + getMoleInterval(level) / 1000 + ' s'
        : available ? 'Kup · ' + GAME_CONFIG.molePurchaseCost + ' nasion' : 'Po 3. rundzie';
    const text = document.getElementById('lawnmowerLabel');
    if (text.textContent !== label) text.textContent = label;
    button.setAttribute('aria-label', active ? 'Kret, poziom ' + level + '. Kliknij, aby ulepszyć.' : label);
    const image = document.getElementById('lawnmowerImage');
    const src = 'assets/images/mole_lvl' + Math.max(1, level) + '.webp';
    if (image.dataset.level !== String(Math.max(1, level))) {
        image.dataset.level = String(Math.max(1, level));
        image.onerror = () => { image.onerror = null; image.setAttribute('src', 'assets/images/mole_lvl1.webp'); };
        image.setAttribute('src', src);
    }
    const panel = document.getElementById('lawnmowerPanel');
    if (disabled) panel.hidden = true;
    if (panel.hidden) return;
    const panelImage = document.getElementById('lawnmowerPanelImage');
    if (panelImage && panelImage.getAttribute('src') !== src) panelImage.setAttribute('src', src);
    const panelLevel = document.getElementById('lawnmowerPanelLevel');
    if (panelLevel) panelLevel.textContent = level ? `Poziom ${level}/5` : 'Do kupienia';
    const description = document.getElementById('lawnmowerDescription');
    const detail = level === 0 ? 'Kup kreta za ' + GAME_CONFIG.molePurchaseCost + ' nasion. W walce zabiera małe potwory pod ziemię. Dostępny po ukończeniu 3. rundy.'
        : newRules ? 'Co ' + getMoleInterval(level) / 1000 + ' s walki ma '
        + Math.round(getMoleAttackChance(level) * 100)
        + '% szans na zabranie jednego małego potwora pod ziemię. Bossowie i Master są odporni. Nie zbiera surowców.'
        : 'Zbiera losową trawę albo kamień co ' + getMoleInterval(level) / 1000 + ' s (poprzednie zasady partii).';
    if (description.textContent !== detail) description.textContent = detail;
    const upgrade = document.getElementById('upgradeLawnmowerButton');
    const cost = GAME_CONFIG.freeLocalPurchases ? 0 : level === 0 ? GAME_CONFIG.molePurchaseCost
        : (newRules ? GAME_CONFIG.moleUpgradeSeedCosts : GAME_CONFIG.lawnmowerUpgradeCosts)[level - 1];
    const unit = newRules ? ' nasion' : ' kamienia';
    const title = level === 0 ? 'Kup · ' + cost + unit : level >= 5 ? 'Maksymalny poziom' : 'Ulepsz · ' + cost + unit + ' → ' + getMoleInterval(level + 1) / 1000 + ' s';
    if (upgrade.textContent !== title) upgrade.textContent = title;
    upgrade.disabled = level >= 5 || gameState[newRules ? 'seedCount' : 'stoneCount'] < cost;
    positionLawnmowerPanel();
}

function positionLawnmowerPanel() {
    const panel = document.getElementById('lawnmowerPanel');
    const button = document.getElementById('lawnmowerButton');
    if (!panel || panel.hidden || !button) return;
    const anchor = button.getBoundingClientRect();
    const { width, height } = panel.getBoundingClientRect();
    const viewport = window.visualViewport;
    const gap = 10;
    const leftEdge = (viewport?.offsetLeft ?? 0) + gap;
    const topEdge = (viewport?.offsetTop ?? 0) + gap;
    const rightEdge = (viewport?.offsetLeft ?? 0) + (viewport?.width ?? window.innerWidth) - gap;
    const bottomEdge = (viewport?.offsetTop ?? 0) + (viewport?.height ?? window.innerHeight) - gap;
    let left = anchor.right + gap;
    let top = anchor.top + (anchor.height - height) / 2;
    if (left + width > rightEdge) {
        left = anchor.left - width - gap;
        if (left < leftEdge) {
            left = anchor.left;
            top = anchor.bottom + gap;
            if (top + height > bottomEdge) top = anchor.top - height - gap;
        }
    }
    panel.style.left = `${Math.max(leftEdge, Math.min(left, rightEdge - width))}px`;
    panel.style.top = `${Math.max(topEdge, Math.min(top, bottomEdge - height))}px`;
}

function updateResourcesUI() {
    const sC = document.querySelector('.topBar__resource-seeds-count');
    const stC = document.querySelector('.topBar__resource-stone-count');
    const wC = document.querySelector('.topBar__resource-wood-count');
    if(sC) sC.textContent = gameState.seedCount;
    if(stC) stC.textContent = gameState.stoneCount;
    if(wC) wC.textContent = gameState.woodCount;
    for (const [resource, counter] of [['seeds', sC], ['wood', wC], ['stone', stC]]) {
        const amount = pendingProduction[resource];
        pendingProduction[resource] = 0;
        if (!amount || !counter?.parentElement) continue;
        const parent = counter.parentElement;
        parent.querySelector('.topBar__resource-gain')?.remove();
        const gain = document.createElement('span');
        gain.className = 'topBar__resource-gain';
        gain.textContent = `+${amount}`;
        gain.setAttribute('aria-hidden', 'true');
        gain.addEventListener('animationend', () => gain.remove(), { once: true });
        parent.appendChild(gain);
    }
    updateShopButtons();
}

function updateCostPanel() {
    const panel = document.getElementById('costDetails');
    if (panel) panel.innerHTML = ""; 
}

function updateMaxCraftUI() {
    Object.keys(shopItems).forEach(item => {
        const display = document.getElementById(`${item}Max`);
        if (display) display.textContent = `max: ${calculateMaxCraft(item)}`;
    });
}

function calculateMaxCraft(item) {
    const p = getShopCost(item);
    if (!p) return 0;
    let limits = [];
    if (p.wood) limits.push(Math.floor(gameState.woodCount / p.wood));
    if (p.stone) limits.push(Math.floor(gameState.stoneCount / p.stone));
    if (p.seeds) limits.push(Math.floor(gameState.seedCount / p.seeds));
    return limits.length > 0 ? Math.min(...limits) : gameState.tiles.filter(tile => !isTileOccupied(tile)).length;
}

function showEndScreen(title, text, color, btnText) {
    document.getElementById('endScreen')?.remove();
    const overlay = document.createElement('div');
    overlay.id = 'endScreen';
    overlay.className = 'end-screen';
    overlay.style.setProperty('--end-color', color);
    const panel = document.createElement('section');
    panel.className = 'end-screen__panel';
    const heading = document.createElement('h1');
    heading.textContent = title;
    heading.className = 'end-screen__title';
    const message = document.createElement('p');
    message.textContent = text;
    message.className = 'end-screen__message';
    const creator = document.createElement('p');
    creator.textContent = 'Twórca: Dominik Żyłkowski';
    creator.className = 'end-screen__creator';
    const restartBtn = document.createElement('button');
    restartBtn.id = 'restartBtn';
    restartBtn.textContent = 'MENU GŁÓWNE';
    restartBtn.className = 'end-screen__menu';
    const score = document.createElement('p');
    score.className = 'end-screen__score';
    score.textContent = `Score: ${formatScore(scoreState.totalScore)} pkt`;
    panel.append(heading, message, score);
    mountScoreSaveForm(panel);
    const contactButton = document.createElement('button');
    contactButton.type = 'button';
    contactButton.className = 'end-screen__menu end-screen__contact';
    contactButton.textContent = 'NAPISZ DO NAS';
    contactButton.onclick = openContactForm;
    const actions = document.createElement('div');
    actions.className = 'end-screen__actions';
    actions.append(contactButton, restartBtn);
    panel.append(creator, actions);
    overlay.appendChild(panel);
    document.body.appendChild(overlay);
    restartBtn.onclick = returnToMainMenu;
}

function returnToMainMenu() {
    stopGameFrame();
    replaySession.restore(null);
    safeSetStoredValue(LOCAL_GAME_SAVE_KEY, '');
    const preferences = {
        mapId: activeMapId,
        gameSpeed: gameState.gameSpeed,
        gameMode: gameState.gameMode,
        tutorialCompleted: gameState.tutorialCompleted
    };
    initializeGameModel(Math.floor(Math.random() * 4294967296), Date.now() - performance.now(), preferences);
    restoreGameView(exportGameState());
    draggedItem = null;
    document.getElementById('appScale')?.classList.remove('app-scale--paused');
    const menu = document.getElementById('gameMenu');
    menu?.classList.remove('is-hidden', 'menu--saved-game');
    if (menu) menu.style.zIndex = '';
    const choice = document.getElementById('savedGameChoice');
    if (choice) choice.hidden = true;
    syncMapChoiceUI();
    updateVisualHighlights();
    scheduleAppScaleUpdate();
}

// ------------------------- Inicjalizacja i Eventy -------------------------
function formatScore(value) {
    return value.toLocaleString('pl-PL');
}

function updateScoreUI() {
    const display = document.getElementById('scoreDisplay');
    if (display) {
        const score = formatScore(scoreState.totalScore);
        if (display.textContent !== score) display.textContent = score;
    }
}

function setupFarmSecret() {
    const house = document.getElementById('playerHouseButton');
    if (!house) return;
    let clicks = 0;
    let lastClick = 0;
    let active = false;
    const reveal = () => {
        if (active) return;
        const now = performance.now();
        clicks = now - lastClick > 1200 ? 1 : clicks + 1;
        lastClick = now;
        if (clicks < 7) return;
        clicks = 0;
        if (!awardFarmSecretBonus()) return;
        replaySession.record({ type: 'secret' });
        updateScoreUI();
        saveLocalGame();
        active = true;
        const secret = document.createElement('div');
        secret.className = 'farm-secret';
        const message = document.createElement('div');
        message.className = 'farm-secret__message';
        message.setAttribute('role', 'status');
        message.textContent = 'Sekret odkryty! +2500 pkt do wyniku!';
        secret.append(message);
        document.body.appendChild(secret);
        window.setTimeout(() => {
            secret.remove();
            active = false;
        }, 6500);
    };
    house.onclick = reveal;
}

function setupInteraction() {
    setupFarmSecret();
    const removeButton = document.getElementById('removeBuildingButton');
    if (removeButton) {
        removeButton.hidden = false;
        const demolitionControl = document.getElementById('demolitionControl');
        if (demolitionControl) demolitionControl.hidden = false;
        removeButton.onclick = () => {
            if (removeButton.disabled || draggedItem) return;
            removingBuilding = !removingBuilding;
            selectedItemToPlace = null;
            closeBuildingUpgrade();
            updateVisualHighlights();
        };
    }
    const upgrade = document.getElementById('upgradeBuildingButton');
    const repairButton = document.getElementById('repairBuildingButton');
    if (repairButton) repairButton.onclick = () => {
        if (selectedBuilding && handlePlayerAction({ type: 'repair', ...selectedBuilding })) saveLocalGame();
    };
    const closeUpgrade = document.getElementById('closeBuildingUpgradeButton');
    const upgradePanel = document.getElementById('buildingUpgrade');
    if (upgrade) upgrade.onclick = () => {
        if (!selectedBuilding) return;
        const object = gameState.tiles[selectedBuilding.tileId]?.object;
        const type = object?.type === 'woodFence' ? 'repair' : 'upgrade';
        if (handlePlayerAction({ type, ...selectedBuilding })) saveLocalGame();
    };
    if (closeUpgrade) closeUpgrade.onclick = closeBuildingUpgrade;
    upgradePanel?.addEventListener('pointerleave', event => {
        if (isMobileInterface() || event.pointerType !== 'mouse' || !selectedBuilding) return;
        const tile = tileViews[selectedBuilding.tileId]?.element;
        if (event.relatedTarget?.closest?.('.game-tile') !== tile) closeBuildingUpgrade();
    });
    const lawnmower = document.getElementById('lawnmowerButton');
    const molePanel = document.getElementById('lawnmowerPanel');
    const openMolePanel = () => {
        if (lawnmower.disabled) return;
        closeBuildingUpgrade();
        molePanel.hidden = false;
        updateLawnmowerUI();
    };
    if (lawnmower) {
        lawnmower.onclick = openMolePanel;
        lawnmower.addEventListener('pointerenter', event => {
            if (!isMobileInterface() && event.pointerType === 'mouse' && !draggedItem && !selectedItemToPlace && !removingBuilding) openMolePanel();
        });
        // Mały margines pozycjonowania jest przejściem kursora do panelu.
        let closeTimer;
        const cancelClose = () => { if (closeTimer) clearTimeout(closeTimer); };
        const leaveMole = event => {
            if (isMobileInterface() || event.pointerType !== 'mouse') return;
            const target = event.relatedTarget;
            if (target?.closest?.('#lawnmowerPanel') === molePanel || target?.closest?.('#lawnmowerButton') === lawnmower) return;
            cancelClose();
            closeTimer = setTimeout(() => { molePanel.hidden = true; }, 120);
        };
        lawnmower.addEventListener('pointerenter', cancelClose);
        lawnmower.addEventListener('pointerleave', leaveMole);
        molePanel?.addEventListener('pointerenter', cancelClose);
        molePanel?.addEventListener('pointerleave', leaveMole);
    }
    const lawnmowerUpgrade = document.getElementById('upgradeLawnmowerButton');
    if (lawnmowerUpgrade) lawnmowerUpgrade.onclick = () => {
        if (handlePlayerAction({ type: 'upgradeLawnmower' })) saveLocalGame();
    };
    const lawnmowerClose = document.getElementById('closeLawnmowerButton');
    if (lawnmowerClose) lawnmowerClose.onclick = () => { document.getElementById('lawnmowerPanel').hidden = true; };
    const rankingButton = document.getElementById('rankingButton');
    if (rankingButton) rankingButton.onclick = showRanking;
    const grid = document.getElementById('gameGrid');
    if (grid) {
        grid.onclick = handleGridClick;
        grid.addEventListener('pointerover', event => {
            if (isMobileInterface() || event.pointerType !== 'mouse' || draggedItem || selectedItemToPlace || removingBuilding) return;
            inspectBuilding(tileIds.get(event.target.closest('.game-tile')));
        });
        grid.addEventListener('pointerout', event => {
            if (isMobileInterface() || event.pointerType !== 'mouse' || !selectedBuilding) return;
            const tile = tileViews[selectedBuilding.tileId]?.element;
            if (event.target.closest('.game-tile') !== tile) return;
            if (event.relatedTarget?.closest?.('.game-tile') === tile ||
                event.relatedTarget?.closest?.('#buildingUpgrade') === upgradePanel) return;
            closeBuildingUpgrade();
        });
        grid.ondragover = handleDragOver;
        grid.ondrop = handleDrop;
    }

    SHOP_SHORTCUTS.forEach((item, index) => {
        const btn = document.getElementById(`${item}Button`);
        if (btn) {
            const img = document.createElement('img');
            img.src = itemImages[item];
            img.alt = item;
            img.className = 'shop-item__product-icon';
            btn.prepend(img);
            const shortcut = document.createElement('kbd');
            shortcut.className = 'shop-item__shortcut';
            shortcut.textContent = String(index + 1);
            shortcut.setAttribute('aria-hidden', 'true');
            btn.appendChild(shortcut);
            btn.setAttribute('aria-keyshortcuts', String(index + 1));

            btn.onclick = () => selectShopItem(item);
            btn.setAttribute('draggable', String(!isMobileInterface()));
            btn.ondragstart = handleDragStart;
            btn.ondragend = () => {
                draggedItem = null;
                updateVisualHighlights();
            };
        }
    });

    renderShopCosts();

    const menuBtn = document.getElementById('menuGameButton');
    if (menuBtn) menuBtn.onclick = togglePause;

    const startBtn = document.getElementById('startGameButton');
    if (startBtn) startBtn.onclick = handleStartButton;

    const tutorialNext = document.getElementById('tutorialNextButton');
    if (tutorialNext) tutorialNext.onclick = advanceTutorial;

    const tutorialSkip = document.getElementById('tutorialSkipButton');
    if (tutorialSkip) tutorialSkip.onclick = skipTutorial;

    // Obsługa klawisza ESC
    window.onkeydown = (e) => {
        if (e.repeat) return;
        if (e.key === 'Escape' && !gameState.tutorialVisible) {
            if (performance.now() < fullscreenEscapeGuardUntil) return;
            if (document.fullscreenElement && gameState.gameStarted && !gameState.gameEnded) {
                setGamePaused(fullscreenEscapeCaptured ? !gameState.gamePaused : true);
                return;
            }
            if (removingBuilding) {
                removingBuilding = false;
                updateVisualHighlights();
            } else if (selectedBuilding) {
                closeBuildingUpgrade();
            } else if (selectedItemToPlace) {
                selectedItemToPlace = null;
                updateVisualHighlights();
            } else {
                togglePause();
            }
            return;
        }
        if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey ||
            e.target?.closest?.('input, textarea, select, [contenteditable]')) return;
        const index = ['1', '2', '3', '4', '5'].indexOf(e.key);
        if (index === -1 || !gameState.gameStarted || gameState.gamePaused ||
            gameState.gameEnded || gameState.tutorialVisible || draggedItem) return;
        e.preventDefault();
        const item = SHOP_SHORTCUTS[index];
        if (!canAfford(item)) return;
        selectShopItem(item);
    };

    const speedSlider = document.getElementById('volumeRange');
    if (speedSlider) {
        const onSpeedChange = event => setGameSpeed(Number(event.target.value));
        speedSlider.oninput = onSpeedChange;
        speedSlider.onchange = onSpeedChange;
    }
    updateGameSpeedUI();
}

document.addEventListener('DOMContentLoaded', () => {
    initializeGameModel(Math.floor(Math.random() * 4294967296), Date.now() - performance.now(), {
        gameSpeed: getStoredGameSpeed(),
        mapId: getPreferredMapId(),
        tutorialCompleted: false
    });
    renderBoard();
    fitBoardToViewport();
    setupInteraction();
    mountMapChoices();
    const modeChoice = document.getElementById('gameModeChoice');
    if (modeChoice) modeChoice.onchange = () => {
        if (gameState.gameStarted || mapPreparationPending) return syncMapChoiceUI();
        gameState.gameMode = modeChoice.value === 'endless' ? 'endless' : 'standard';
        selectMapSize(activeMapId);
    };
    const fullscreenButton = document.getElementById('fullscreenButton');
    if (fullscreenButton) fullscreenButton.onclick = toggleFullscreen;
    const fullscreenPrompt = document.getElementById('fullscreenPrompt');
    if (fullscreenPrompt) fullscreenPrompt.onclick = enterFullscreenAfterRotation;
    syncFullscreenButton();
    syncDeviceLayout();
    offerLocalGameResume();
    renderGameState();
    scheduleAppScaleUpdate();
    document.fonts?.ready.then(scheduleAppScaleUpdate);
    if (typeof ResizeObserver !== 'undefined') {
        const boardResizeObserver = new ResizeObserver(scheduleAppScaleUpdate);
        boardResizeObserver.observe(document.getElementById('gameBoard'));
    }
});
