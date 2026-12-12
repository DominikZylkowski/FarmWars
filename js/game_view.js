let gameFrameId = null;
let renderedEnd = null;
let renderedHud = '';
const tileViews = [];
const tileIds = new WeakMap();
const enemyViews = new Map();
const enemyDepths = new WeakMap();
let enemyLayer = null;
let heldEnemyId = null;
const projectileViews = new Map();
const projectileOrigins = new Map();
let entitySyncGeneration = 0;
const healthValues = new WeakMap();
const projectileViewPool = [];
let projectileLayoutKey = '';
const destructibleItems = new Set(['woodFence', 'stoneWall', 'tree', 'cannon', 'quarry']);
const pendingMoleCollections = [];
const moleCollectionViews = [];
// Efekt należy wyłącznie do widoku. Serwer nadal wykonuje niezmieniony zbiór.
const collectMoleResourceModel = collectWithLawnmower;
collectWithLawnmower = function () {
    const enemies = [...gameState.activeEnemies];
    const deposits = gameState.tiles.filter(tile => ['grass', 'stone'].includes(tile.object?.type))
        .map(tile => ({ tileId: tile.id, object: tile.object }));
    collectMoleResourceModel();
    const captured = enemies.find(enemy => !gameState.activeEnemies.includes(enemy));
    if (captured) {
        const column = Math.max(0, Math.min(GAME_CONFIG.columns - 1,
            Math.round(GAME_CONFIG.columns - 1 - captured.offsetX / gameState.geometry.tileWidth)));
        pendingMoleCollections.push({ tileId: captured.row * GAME_CONFIG.columns + column,
            type: 'enemy', image: getEnemyImage(captured), level: gameState.lawnmowerLevel, at: getGameTime() });
    }
    const collected = deposits.find(entry => gameState.tiles[entry.tileId].object !== entry.object);
    if (collected) pendingMoleCollections.push({ tileId: collected.tileId, type: collected.object.type,
        size: collected.object.size, level: gameState.lawnmowerLevel, at: getGameTime() });
};

function clearMoleCollections() {
    pendingMoleCollections.length = 0;
    for (const view of moleCollectionViews) view.element.remove();
    moleCollectionViews.length = 0;
}

function renderMoleCollections() {
    if (gameState.gameEnded || !gameState.gameStarted) return clearMoleCollections();
    const now = getGameTime();
    for (const event of pendingMoleCollections.splice(0)) {
        // Wciąganie pozostaje czytelne także przy 3×, ale nadal pauzuje z grą.
        const duration = event.type === 'enemy' ? 1500 * getEffectiveGameSpeed()
            : Math.min(1100, getMoleInterval(event.level) * 0.9);
        if (now - event.at >= duration || (event.type !== 'enemy' && gameState.tiles[event.tileId].object)) continue;
        const element = document.createElement('div');
        element.className = 'mole-collection';
        element.setAttribute('aria-hidden', 'true');
        const hole = document.createElement('div');
        hole.className = 'mole-collection__hole';
        const dirt = document.createElement('div');
        dirt.className = 'mole-collection__dirt';
        const burrow = document.createElement('div');
        burrow.className = 'mole-collection__burrow';
        const mole = document.createElement('img');
        mole.className = 'mole-collection__mole';
        mole.src = `assets/images/mole_lvl${event.level}.webp`;
        mole.alt = '';
        burrow.appendChild(mole);
        const resource = document.createElement('div');
        resource.className = `game-tile__${event.type} game-tile__${event.type}--size-${event.size} mole-collection__resource`;
        if (event.type === 'enemy') resource.style.backgroundImage = `url('${event.image}')`;
        const prey = document.createElement('div');
        prey.className = 'mole-collection__prey';
        if (event.type === 'enemy') prey.appendChild(resource);
        element.append(hole, dirt, burrow, event.type === 'enemy' ? prey : resource);
        tileViews[event.tileId].element.appendChild(element);
        moleCollectionViews.push({ ...event, duration, element, hole, dirt, mole, resource });
    }
    for (let i = moleCollectionViews.length - 1; i >= 0; i--) {
        const view = moleCollectionViews[i];
        const t = Math.max(0, (now - view.at) / view.duration);
        if (t >= 1 || (view.type !== 'enemy' && gameState.tiles[view.tileId].object)) {
            view.element.remove();
            moleCollectionViews.splice(i, 1);
            continue;
        }
        const rise = Math.min(1, Math.max(0, (t - 0.08) / 0.3));
        const sink = Math.min(1, Math.max(0, (t - 0.58) / 0.35));
        const height = (1 - (1 - rise) ** 3) * (1 - sink ** 2);
        const pickup = Math.min(1, Math.max(0, (t - 0.35) / 0.35));
        const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
        view.mole.style.transform = reduced ? 'none' : `translateY(${(1 - height) * 105}%) rotate(${Math.sin(t * Math.PI * 4) * 3 * height}deg)`;
        view.mole.style.opacity = reduced ? String(1 - sink) : '1';
        view.hole.style.transform = `scale(${Math.min(1, t * 7) * (1 - Math.max(0, (t - 0.85) / 0.15))})`;
        view.dirt.style.opacity = String(Math.max(0, 1 - t / 0.45));
        view.dirt.style.transform = reduced ? 'none' : `translateY(${-Math.sin(t * Math.PI * 3) * 12}%) scale(${0.7 + t * 1.5})`;
        if (view.type === 'enemy') {
            const pull = Math.min(1, Math.max(0, (t - 0.4) / 0.5));
            view.resource.style.transform = reduced ? 'none' : `translateY(${pull * 115}%) scale(${1 - pull * 0.25}) rotate(${-pull * 12}deg)`;
            view.resource.style.opacity = reduced ? String(1 - pull) : String(1 - Math.max(0, (pull - 0.85) / 0.15));
        } else {
            view.resource.style.transform = reduced ? 'none' : `translate(${pickup * 14}%, ${pickup * 30}%) scale(${1 - pickup * 0.75}) rotate(${-pickup * 18}deg)`;
            view.resource.style.opacity = String(1 - pickup);
        }
    }
}

function scheduleGameFrame() {
    if (gameFrameId !== null || gameState.gamePaused || gameState.gameEnded || document.hidden) return;
    gameFrameId = requestAnimationFrame(() => {
        gameFrameId = null;
        if (gameState.gamePaused || gameState.gameEnded || document.hidden) return;
        advanceGameTo(performance.now());
        let heldAttackRendered = false;
        if (heldEnemyId !== null) {
            if (!findEnemyById(heldEnemyId)) heldEnemyId = null;
            else if (getGameTime() >= gameState.nextPlayerHitAt) heldAttackRendered = handlePlayerAction({type:'hit',enemyId:heldEnemyId});
        }
        if (!heldAttackRendered) renderGameState();
        if (!gameState.gameEnded && performance.now() >= nextLocalSaveAt) saveLocalGame();
        scheduleGameFrame();
    });
}

function stopGameFrame() {
    heldEnemyId = null;
    if (gameFrameId !== null) cancelAnimationFrame(gameFrameId);
    gameFrameId = null;
}

function captureBoardGeometry() {
    // Kolizje i usuwanie pocisków muszą używać tej samej planszy co replay.
    // Piksele okna służą wyłącznie do rysowania; nie przedłużają życia pocisku.
    const tileWidth = 100;
    gameState.geometry = {
        tileWidth, columnPitch: tileWidth,
        projectileLimit: GAME_CONFIG.columns * tileWidth
    };
}

function renderBoard() {
    heldEnemyId = null;
    clearMoleCollections();
    // Wznowiona partia może używać starszego cennika niż nowa gra.
    renderShopCosts();
    const grid = document.getElementById('gameGrid');
    if (!grid) return;
    grid.replaceChildren();
    enemyLayer = null;
    enemyViews.clear();
    projectileOrigins.clear();
    projectileLayoutKey = '';
    grid.style.gridTemplateColumns = `repeat(${GAME_CONFIG.columns}, minmax(0, 1fr))`;
    syncMapChoiceUI();
    tileViews.length = 0;
    for (const tile of gameState.tiles) {
        const element = document.createElement('div');
        element.className = `game-tile ${GAME_CONFIG.tileClassNames[(tile.row + tile.column) % 2]}`;
        tileIds.set(element, tile.id);
        grid.appendChild(element);
        tileViews.push({ element, object: null, healthBar: null, growthBar: null, levelBadge: null, id: null, type: null, lastShot: null });
    }
}

function renderTile(tile) {
    const view = tileViews[tile.id];
    const object = tile.object;
    const id = object?.id ?? null;
    const type = object?.type ?? null;
    const damaged = object?.lastDamagedAt + 100 > simulatedUntil;
    const disabledEffect = object?.disabledUntil > getGameTime() ? object.disabledEffect : '';
    view.element.classList.toggle('game-tile--frozen', disabledEffect === 'ice');
    view.element.classList.toggle('game-tile--electrified', disabledEffect === 'electric');
    const hitEffect = object?.lastDamagedAt + 600 > getGameTime() ? object.lastEnemyEffect : '';
    view.element.classList.toggle('game-tile--burning', hitEffect === 'fire');
    view.element.classList.toggle('game-tile--corroded', hitEffect === 'poison');
    // Zmiany modelu sprawdzamy bez tworzenia podpisów i bez dotykania DOM.
    if (type !== 'seedling' && view.model === object && view.modelHp === object?.hp &&
        view.modelLevel === object?.level && view.modelShot === object?.lastShot && view.damaged === damaged &&
        view.seeds === gameState.seedCount && view.stones === gameState.stoneCount && view.wood === gameState.woodCount) return;
    view.model = object;
    view.modelHp = object?.hp;
    view.modelLevel = object?.level;
    view.modelShot = object?.lastShot;
    view.damaged = damaged;
    view.seeds = gameState.seedCount;
    view.stones = gameState.stoneCount;
    view.wood = gameState.woodCount;
    if (view.id !== id || view.type !== type) {
        view.object?.remove();
        view.object = null;
        view.upgradeHint?.remove();
        view.upgradeHint = null;
        view.levelBadge = null;
        view.healthBar?.remove();
        view.healthBar = null;
        view.growthBar?.remove();
        view.growthBar = null;
        view.id = id;
        view.type = type;
        view.lastShot = object?.lastShot;
        if (object) {
            const element = document.createElement('div');
            if (type === 'grass' || type === 'stone') {
                element.className = `game-tile__${type} game-tile__${type}--size-${object.size}`;
            } else {
                element.className = `game-tile__placed-item game-tile__item--${type}`;
                element.style.backgroundImage = `url('${getBuildingImage(type, object.level)}')`;
                if (type === 'cannon') element.addEventListener('animationend', () => element.classList.remove('is-shooting'));
                if ((type === 'tree' || type === 'quarry' || type === 'cannon' || type === 'stoneWall')) {
                    const badge = document.createElement('span');
                    badge.className = 'game-tile__level';
                    element.appendChild(badge);
                    view.levelBadge = badge;
                }
            }
            view.element.appendChild(element);
            view.object = element;
        }
    }
    if (type === 'tree') {
        view.object.classList.toggle('game-tile__item--tree-level-1', (object.level ?? 1) === 1);
    }
    if (type === 'seedling') {
        if (!view.growthBar) {
            const bar = document.createElement('div');
            bar.className = 'game-tile__growth';
            bar.setAttribute('role', 'progressbar');
            bar.setAttribute('aria-label', 'Postęp wzrostu sadzonki');
            bar.setAttribute('aria-valuemin', '0');
            bar.setAttribute('aria-valuemax', '100');
            bar.appendChild(document.createElement('div'));
            bar.appendChild(document.createElement('span'));
            view.element.appendChild(bar);
            view.growthBar = bar;
        }
        const now = getGameTime();
        const remaining = Math.max(0, object.growthAt - now);
        const percent = Math.max(0, Math.min(100, (1 - remaining / GAME_CONFIG.treeGrowthTime) * 100));
        const seconds = `${Math.ceil(remaining / 1000)} s`;
        view.growthBar.firstChild.style.width = `${percent}%`;
        view.growthBar.setAttribute('aria-valuenow', String(Math.round(percent)));
        view.growthBar.setAttribute('aria-valuetext', `Do wyrośnięcia: ${seconds}`);
        if (view.growthBar.children[1].textContent !== seconds) view.growthBar.children[1].textContent = seconds;
    }
    if (view.levelBadge) {
        const label = `Poz. ${object.level ?? 1}`;
        if (view.levelBadge.textContent !== label) {
            view.levelBadge.textContent = label;
            view.object.style.backgroundImage = `url('${getBuildingImage(type, object.level)}')`;
        }
    }
    const upgrade = getProducerUpgrade(object);
    const canUpgrade = upgrade?.cost !== undefined
        && gameState[RESOURCE_BALANCES[upgrade.resource]] >= upgrade.cost
        && gameState.seedCount >= (upgrade.seedCost ?? 0);
    if (canUpgrade && !view.upgradeHint) {
        const hint = document.createElement('span');
        hint.className = 'game-tile__upgrade-hint';
        hint.setAttribute('role', 'img');
        hint.setAttribute('aria-label', 'Możesz ulepszyć ten obiekt — kliknij go');
        view.element.appendChild(hint);
        view.upgradeHint = hint;
    } else if (!canUpgrade && view.upgradeHint) {
        view.upgradeHint.remove();
        view.upgradeHint = null;
    }
    const hp = String(object?.hp ?? 0);
    const hpChanged = view.element.dataset.hp !== hp;
    if (hpChanged) view.element.dataset.hp = hp;
    if (destructibleItems.has(type) && object.hp < getBuildingMaxHp(object)) {
        if (!view.healthBar) {
            const bar = document.createElement('div');
            bar.className = 'game-tile__health';
            bar.appendChild(document.createElement('div'));
            view.element.appendChild(bar);
            view.healthBar = bar;
            renderHealthFill(bar.firstChild, object.hp, getBuildingMaxHp(object));
        } else if (hpChanged) {
            renderHealthFill(view.healthBar.firstChild, object.hp, getBuildingMaxHp(object));
        }
    } else if (view.healthBar) {
        view.healthBar.remove();
        view.healthBar = null;
    }
    const opacity = damaged ? '0.7' : '';
    if (view.element.style.opacity !== opacity) view.element.style.opacity = opacity;
    if (type === 'cannon' && view.lastShot !== object.lastShot) {
        view.lastShot = object.lastShot;
        view.object.classList.add('is-shooting');
    }
}

function renderHealthFill(fill, hp, maxHp) {
    const previous = healthValues.get(fill);
    if (previous && previous.hp === hp && previous.maxHp === maxHp) return;
    if (previous) { previous.hp = hp; previous.maxHp = maxHp; }
    else healthValues.set(fill, { hp, maxHp });
    const percent = Math.max(0, hp / maxHp * 100);
    const colors = GAME_CONFIG.hpColors;
    fill.style.width = `${percent}%`;
    fill.style.background = percent > 60 ? colors.high : percent > 30 ? colors.medium : colors.low;
}

function syncEntities(views, entities, create, update) {
    const generation = ++entitySyncGeneration;
    for (const entity of entities) {
        let element = views.get(entity.id);
        if (!element) { element = create(entity); views.set(entity.id, element); }
        element.farmwarsGeneration = generation;
        update(element, entity);
    }
    for (const [id, element] of views) {
        if (element.farmwarsGeneration !== generation) {
            element.remove();
            views.delete(id);
            if (views === projectileViews && projectileViewPool.length < 128) projectileViewPool.push(element);
        }
    }
}

function createEnemyView(enemy) {
    if (!enemyLayer) {
        enemyLayer = document.createElement('div');
        enemyLayer.className = 'enemy-layer';
        document.getElementById('gameGrid').appendChild(enemyLayer);
    }
    const element = document.createElement('div');
    element.className = `enemy-worm${enemy.type === 'normal' ? '' : ' enemy-worm--boss'}`;
    element.style.backgroundImage = `url('${getEnemyImage(enemy)}')`;
    const hp = document.createElement('div');
    hp.className = 'enemy-worm__hp';
    const fill = document.createElement('div');
    fill.className = 'enemy-worm__hp-fill';
    const label = document.createElement('span');
    label.className = 'enemy-worm__hp-label';
    hp.append(fill, label);
    element.appendChild(hp);
    element.dataset.enemyId = String(enemy.id);
    element.style.left = `${(GAME_CONFIG.columns - 0.5) / GAME_CONFIG.columns * 100}%`;
    element.style.top = `${(enemy.row + 0.5) / GAME_CONFIG.rows * 100}%`;
    enemyLayer.appendChild(element);
    element.addEventListener('pointerdown', event => {
        event.stopPropagation();
        if (event.button !== 0 || event.isPrimary === false) return;
        event.preventDefault();
        element.classList.add('used_boardCursor');
        if (gameState.balanceVersion >= 3 && !gameState.gamePaused && !gameState.gameEnded) {
            heldEnemyId = enemy.id;
            if (event.isTrusted) element.setPointerCapture?.(event.pointerId);
        }
        handlePlayerAction({ type: 'hit', enemyId: enemy.id });
    });
    element.addEventListener('pointerup', event => {
        event.stopPropagation();
        element.classList.remove('used_boardCursor');
        heldEnemyId = null;
    });
    element.addEventListener('pointerleave', () => { element.classList.remove('used_boardCursor'); heldEnemyId = null; });
    element.addEventListener('pointercancel', () => { element.classList.remove('used_boardCursor'); heldEnemyId = null; });
    element.addEventListener('click', event => {
        event.stopPropagation();
        // Kliknięcie klawiaturą lub przez technologię asystującą. Mysz i dotyk
        // zadały obrażenia już w pointerdown, więc nie naliczamy ich ponownie.
        if (event.detail === 0) handlePlayerAction({ type: 'hit', enemyId: enemy.id });
    });
    return element;
}

function createProjectileView() {
    const element = projectileViewPool.pop() || document.createElement('div');
    element.style.width = '';
    element.style.height = '';
    element.className = 'cannonball';
    element.style.backgroundImage = `url('${itemImages.cannonball}')`;
    (document.getElementById('appScale') || document.body).appendChild(element);
    return element;
}

function renderGameState() {
    if (tileViews.length !== gameState.tiles.length || !tileViews.length) return;
    const firstTileRect = tileViews[0].element.getBoundingClientRect();
    const tileWidth = firstTileRect.width;
    const scale = tileWidth / gameState.geometry.tileWidth;
    let root, visualScale;
    if (projectileViews.size || gameState.activeProjectiles.length) {
        root = (document.getElementById('appScale') || document.body).getBoundingClientRect();
        visualScale = parseFloat(getComputedStyle(tileViews[0].element).getPropertyValue?.('--cannon-visual-scale')) || 1;
        const key = [root.left, root.top, firstTileRect.left, firstTileRect.top, tileWidth, firstTileRect.height,
            GAME_CONFIG.rows, GAME_CONFIG.columns, visualScale].join(',');
        if (key !== projectileLayoutKey) {
            projectileLayoutKey = key;
            projectileOrigins.clear();
        }
        for (const projectile of gameState.activeProjectiles) {
            const index = projectile.row * GAME_CONFIG.columns + projectile.column;
            if (!projectileOrigins.has(index)) projectileOrigins.set(index, {
                rect: tileViews[index].element.getBoundingClientRect(), visualScale
            });
        }
    }
    // Cała geometria jest odczytana przed pierwszym zapisem stylów tej klatki.
    for (const tile of gameState.tiles) renderTile(tile);
    syncEntities(enemyViews, gameState.activeEnemies, createEnemyView, (element, enemy) => {
        // W zwartej grupie przedni wróg pozostaje dostępny pod myszą/dotykiem.
        const depth = Math.floor(enemy.offsetX / 10);
        if (enemyDepths.get(element) !== depth) {
            enemyDepths.set(element, depth);
            element.style.zIndex = String(1000 + depth);
        }
        const size = `${COLLISION_GEOMETRY[enemy.type] * scale}px`;
        const effect = ENEMY_EFFECT_LABELS[getEnemyElement(enemy)];
        if (element.title !== effect) element.title = effect;
        if (element.style.width !== size) element.style.width = size;
        if (element.style.height !== size) element.style.height = size;
        const transform = `translate(-50%, -50%) translateX(-${enemy.offsetX * scale}px)`;
        if (element.style.transform !== transform) element.style.transform = transform;
        const hp = element.firstChild;
        const laneHeight = `${tileWidth}px`;
        if (hp.dataset.laneHeight !== laneHeight) {
            hp.dataset.laneHeight = laneHeight;
            hp.style.setProperty('--lane-height', laneHeight);
        }
        renderHealthFill(hp.firstChild, enemy.hp, enemy.maxHp);
        const label = hp.children[1];
        const value = `${Math.ceil(enemy.hp)} / ${Math.ceil(enemy.maxHp)} HP`;
        if (label.textContent !== value) label.textContent = value;
    });
    if (projectileViews.size || gameState.activeProjectiles.length) {
        const origins = projectileOrigins;
        // Wszystkie odczyty geometrii poprzedzają zapisy stylów pocisków.
        // Unikamy wymuszania layoutu dla każdego pocisku osobno.
        syncEntities(projectileViews, gameState.activeProjectiles, createProjectileView, (element, projectile) => {
            const index = projectile.row * GAME_CONFIG.columns + projectile.column;
            const { rect, visualScale } = origins.get(index);
            const originX = 0.5 + ((projectile.originX ?? 0.5) - 0.5) * visualScale;
            const originY = 0.5 + ((projectile.originY ?? 0.5) - 0.5) * visualScale;
            const left = `${rect.left - root.left + rect.width * originX + (activeMapId === 'normal' ? projectile.xOffset * scale : 0)}px`;
            const top = `${rect.top - root.top + rect.height * originY}px`;
            if (element.style.left !== left) element.style.left = left;
            if (element.style.top !== top) element.style.top = top;
            if (projectile.diameter !== undefined) {
                // The solid ball occupies about 34% of cannonball.webp's canvas.
                const size = `${rect.width * projectile.diameter * visualScale / 0.34}px`;
                if (element.style.width !== size) element.style.width = size;
                if (element.style.height !== size) element.style.height = size;
            }
            element.style.transform = `translate(-50%, -50%) ${activeMapId === 'normal' ? '' : `translateX(${projectile.xOffset * scale}px) `}rotate(${projectile.xOffset * 2}deg)`;
        });
    }
    const hud = [gameState.level, gameState.prepTime, gameState.isInvasionActive, gameState.enemiesDefeated, gameState.farmHealth,
        gameState.totalEnemiesInWave, gameState.seedCount, gameState.stoneCount, gameState.woodCount,
        gameState.gameSpeed, scoreState.totalScore].join(',');
    if (hud !== renderedHud) {
        renderedHud = hud;
        document.querySelector('.topBar')?.classList[gameState.isInvasionActive ? 'add' : 'remove']('is-invasion');
        updateTimerUI();
        updateResourcesUI();
        updateScoreUI();
    }
    renderMoleCollections();
    updateLawnmowerUI();
    updateVisualHighlights();
    updateBuildingUpgrade();
    renderEndScreenIfNeeded();
}

function renderEndScreenIfNeeded() {
    if (gameState.gameEnded && renderedEnd !== scoreState.runId) {
        renderedEnd = scoreState.runId;
        saveLocalGame();
        stopGameFrame();
        syncDeviceLayout();
        document.getElementById('appScale')?.classList.add('app-scale--paused');
        if (gameState.gameMode === 'endless') {
            const rounds = Math.max(0, gameState.level - 1);
            const unit = rounds === 1 ? 'rundę' : rounds % 10 >= 2 && rounds % 10 <= 4 && (rounds % 100 < 12 || rounds % 100 > 14) ? 'rundy' : 'rund';
            showEndScreen('KONIEC WYPRAWY!', `Przetrwałeś ${rounds} ${unit}!`, '#f1c40f', 'ZAGRAJ JESZCZE RAZ');
        } else if (scoreState.status === 'won') {
            showEndScreen('ZWYCIĘSTWO!', 'Obroniłeś ogród przed inwazją!', '#2ecc71', 'ZAGRAJ JESZCZE RAZ');
        } else {
            showEndScreen('KONIEC GRY!', 'Robaki dostały się do Twojego domu!', '#ff4444', 'SPRÓBUJ PONOWNIE');
        }
    }
}

function handlePlayerAction(action) {
    if (isPortraitBlocked()) return false;
    advanceGameTo(performance.now());
    const applied = applyGameAction(action);
    if (applied) replaySession.record(action);
    renderGameState();
    return applied;
}

function restoreGameView(snapshot) {
    const now = performance.now();
    restoreGameState(snapshot, now);
    if (!gameState.gameEnded) captureBoardGeometry();
    if (document.hidden) setSimulationPaused(true, now);
    stopGameFrame();
    selectedItemToPlace = null;
    removingBuilding = false;
    closeBuildingUpgrade();
    document.getElementById('endScreen')?.remove();
    for (const element of [...enemyViews.values(), ...projectileViews.values()]) element.remove();
    enemyViews.clear();
    projectileViews.clear();
    renderedEnd = null;
    renderedHud = '';
    renderBoard();
    syncPauseView(gameState.gamePaused, !gameState.tutorialVisible && !gameState.gameEnded);
    const tutorial = document.getElementById('tutorialOverlay');
    tutorial?.classList[gameState.tutorialVisible ? 'remove' : 'add']('is-hidden');
    const menu = document.getElementById('gameMenu');
    if (gameState.tutorialVisible || gameState.gameEnded) menu?.classList.add('is-hidden');
    if (!gameState.gameStarted) {
        const button = document.getElementById('startGameButton');
        if (button) button.textContent = 'ZAGRAJ';
    }
    if (gameState.tutorialVisible) renderTutorialStep();
    updateGameSpeedUI();
    renderGameState();
    scheduleGameFrame();
}
