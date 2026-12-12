const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function createGame(storedValues = {}, browser = {}) {
    let now = 0;
    let id = 0;
    const frames = new Map();
    const listeners = new Map();
    const storage = new Map(Object.entries(storedValues));
    let selectorCalls = 0;

    class Element {
        constructor(tag = 'div') {
            this.tagName = tag;
            this.children = [];
            this.dataset = {};
            this.style = { setProperty(name, value) { this[name] = value; } };
            this.className = '';
            this.value = '';
            this.textContent = '';
            this.classList = {
                add: (...names) => { this.className = [...new Set([...this.className.split(' '), ...names])].join(' ').trim(); },
                remove: (...names) => { this.className = this.className.split(' ').filter(name => !names.includes(name)).join(' '); },
                toggle: (name, enabled) => this.classList[enabled ? 'add' : 'remove'](name),
                contains: name => this.className.split(' ').includes(name)
            };
        }
        get parentElement() { return this.parent; }
        get firstChild() { return this.children[0] || null; }
        get offsetWidth() {
            return this.classList.contains('game-tile') ? browser.tileWidth ?? 100 :
                this.id === 'gameBoard' ? 1250 : 220;
        }
        get clientWidth() { return this.offsetWidth; }
        get clientHeight() { return 500; }
        get innerHTML() { return this.html || ''; }
        set innerHTML(value) { this.html = value; this.replaceChildren(); }
        append(...nodes) { nodes.forEach(node => this.appendChild(node)); }
        appendChild(node) { node.parent = this; this.children.push(node); return node; }
        prepend(node) { node.parent = this; this.children.unshift(node); }
        replaceChildren(...nodes) { this.children.forEach(node => { node.parent = null; }); this.children = []; this.append(...nodes); }
        remove() {
            if (this.parent) this.parent.children = this.parent.children.filter(node => node !== this);
            this.parent = null;
        }
        setAttribute(name, value) { this[name] = String(value); }
        getAttribute(name) { return this[name] ?? null; }
        addEventListener(name, handler) { this[`on${name}`] = handler; }
        querySelectorAll(selector) {
            selectorCalls++;
            const matches = node => selector.split(',').some(part => {
                part = part.trim();
                if (part.startsWith('.')) return node.classList.contains(part.slice(1));
                if (part.startsWith('#')) return node.id === part.slice(1);
                const attribute = part.match(/^\[data-([\w-]+)="([^"]+)"\]$/);
                if (attribute) return node.dataset[attribute[1].replace(/-([a-z])/g, (_, letter) => letter.toUpperCase())] === attribute[2];
                if (part === '[data-speed-level]') return node.dataset.speedLevel !== undefined;
                return node.tagName === part;
            });
            const found = [];
            const visit = node => node.children.forEach(child => { if (matches(child)) found.push(child); visit(child); });
            visit(this);
            return found;
        }
        querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
        getBoundingClientRect() {
            let left = 0;
            let top = 0;
            let width = 100;
            let height = 100;
            if (this.classList.contains('game-tile')) {
                const index = this.parent.children.indexOf(this);
                width = height = this.offsetWidth;
                const columns = Number(this.parent.style.gridTemplateColumns?.match(/repeat\((\d+),/)?.[1]) || 10;
                left = 220 + (index % columns) * width;
                top = 180 + Math.floor(index / columns) * height;
            } else if (this.classList.contains('enemy-worm')) {
                const tile = this.parent.getBoundingClientRect();
                const offset = Number(this.style.transform?.match(/translateX\(-([\d.]+)px\)/)?.[1]) || 0;
                width = height = this.classList.contains('enemy-worm--boss') ? 160 : 120;
                left = tile.left + tile.width / 2 - offset - width / 2;
                top = tile.top + tile.height / 2 - height / 2;
            } else if (this.classList.contains('cannonball')) {
                width = height = 45;
                left = parseFloat(this.style.left) - width / 2;
                top = parseFloat(this.style.top) - height / 2;
            }
            return { left, top, width, height, right: left + width, bottom: top + height };
        }
    }

    const body = new Element('body');
    function add(tag, elementId, parent = body, className = '') {
        const element = new Element(tag);
        element.id = elementId;
        element.className = className;
        parent.appendChild(element);
        return element;
    }
    const root = add('div', 'appScale');
    add('section', 'rotationGuard');
    const board = add('div', 'gameBoard', root);
    const houseSlot = add('button', 'playerHouseButton', board, 'game-board__house-slot');
    add('img', 'playerHouse', houseSlot);
    const mower = add('button', 'lawnmowerButton', board);
    add('img', 'lawnmowerImage', mower);
    add('span', 'lawnmowerLabel', mower);
    const mowerPanel = add('section', 'lawnmowerPanel', root);
    mowerPanel.hidden = true;
    add('p', 'lawnmowerDescription', mowerPanel);
    add('button', 'upgradeLawnmowerButton', mowerPanel);
    add('button', 'closeLawnmowerButton', mowerPanel);
    add('div', 'gameGrid', board);
    const menu = add('div', 'gameMenu', root);
    add('button', 'startGameButton', menu);
    add('button', 'fullscreenButton', menu);
    add('button', 'fullscreenPrompt', root).hidden = true;
    add('section', 'mobileLaunch', body).hidden = true;
    add('p', 'mobileLaunchStatus', body);
    add('small', 'fullscreenStatus', menu);
    add('div', 'mapChoices', menu);
    add('select', 'gameModeChoice', menu);
    add('p', 'mapMobileNotice', menu);
    const savedGameChoice = add('section', 'savedGameChoice', menu);
    savedGameChoice.hidden = true;
    add('button', 'continueSavedGameButton', savedGameChoice);
    add('button', 'restartSavedGameButton', savedGameChoice);
    const buildingUpgrade = add('section', 'buildingUpgrade', root);
    buildingUpgrade.hidden = true;
    add('img', 'buildingUpgradeIcon', buildingUpgrade);
    add('h2', 'buildingUpgradeTitle', buildingUpgrade);
    add('span', 'buildingUpgradeLevel', buildingUpgrade);
    add('p', 'buildingUpgradeProduction', buildingUpgrade);
    add('button', 'upgradeBuildingButton', buildingUpgrade);
    add('button', 'repairBuildingButton', buildingUpgrade);
    add('button', 'closeBuildingUpgradeButton', buildingUpgrade);
    add('input', 'volumeRange', menu);
    add('output', 'gameSpeedValue', menu);
    add('strong', 'gameDifficultyValue', menu);
    for (const level of ['Easy', 'Normal', 'Hard', 'Very Hard']) {
        const band = add('div', '', menu, 'speed-bands__band');
        band.dataset.speedLevel = level;
    }
    add('button', 'rankingButton', menu);
    const tutorial = add('div', 'tutorialOverlay', root);
    add('span', 'tutorialStepProgress', tutorial);
    add('p', 'tutorialStepText', tutorial);
    add('div', 'scoreDisplay', root);
    add('div', 'statusContainer', root);
    const topBar = add('div', 'mainTopBar', root, 'topBar');
    add('button', 'removeBuildingButton', topBar);
    for (const item of ['cannon', 'seedling', 'woodFence', 'stoneWall', 'quarry']) add('button', `${item}Button`, root);
    const document = {
        body, hidden: false,
        createElement: tag => new Element(tag),
        getElementById: elementId => body.querySelector(`#${elementId}`),
        querySelector: selector => body.querySelector(selector),
        querySelectorAll: selector => body.querySelectorAll(selector),
        addEventListener: (name, handler) => listeners.set(name, handler)
    };
    const context = vm.createContext({
        navigator: { userAgent: browser.userAgent || '', maxTouchPoints: browser.maxTouchPoints || 0 },
        document,
        window: {
            location: browser.location,
            innerWidth: browser.innerWidth ?? 2000,
            innerHeight: browser.innerHeight ?? 900,
            matchMedia: browser.matchMedia,
            addEventListener: (name, handler) => listeners.set(`window:${name}`, handler),
            localStorage: { getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, String(value)) }
        },
        fetch: browser.fetch,
        URL,
        URLSearchParams,
        AbortSignal,
        setInterval: browser.setInterval || (() => 1),
        setTimeout: browser.setTimeout || setTimeout,
        clearTimeout,
        performance: { now: () => now },
        crypto: { randomUUID: () => `test-${++id}` },
        requestAnimationFrame: callback => { const frameId = ++id; frames.set(frameId, callback); return frameId; },
        cancelAnimationFrame: frameId => frames.delete(frameId),
        getComputedStyle: () => ({ columnGap: '16' }),
        location: { reload() {} },
        console
    });
    const run = code => vm.runInContext(code, context);
    for (const file of ['config.js', 'replay_codec.js', 'runtime.js', 'score.js', 'ranking.js', 'ranking_ui.js', 'game_model.js', 'war_logic.js', 'game_view.js', 'replay_client.js', 'contact.js', 'main.js']) {
        run(fs.readFileSync(path.join(__dirname, '../js', file), 'utf8'));
        // Stare regresje pozostają kontraktem zapisów v2. Testy przebudowy
        // jawnie wybierają balanceVersion: 3, przeglądarka używa domyślnej v3.
        if (file === 'game_model.js') run(`const initializeHarnessModel = initializeGameModel;
            initializeGameModel = (seed, epoch, preferences = {}) => initializeHarnessModel(seed, epoch,
                { balanceVersion: ${browser.balanceVersion ?? 2}, ...preferences });`);
        // Mechanics tests use a neutral clock; tempo tests opt into the production multiplier.
        if (file === 'config.js') run(`GAME_CONFIG.baseGameSpeed = ${browser.baseGameSpeed ?? 1}`);
    }
    listeners.get('DOMContentLoaded')();
    // Jednorazowa klatka pomiaru planszy, nie jest to pętla rozgrywki.
    for (const [frameId, callback] of Array.from(frames)) { frames.delete(frameId); callback(now); }
    return {
        run, document, storage, frames, Element,
        start() { run('handleStartButton(); if (gameState.tutorialVisible) finishTutorial();'); },
        summary() { return JSON.parse(run('JSON.stringify(getScoreSummary())')); },
        elapseWithoutFrame(ms) { now += ms; },
        advance(ms, fps = 60) {
            const end = now + ms;
            while (now < end) {
                now = Math.min(end, now + 1000 / fps);
                const pending = Array.from(frames);
                pending.forEach(([frameId]) => frames.delete(frameId));
                pending.forEach(([, callback]) => callback(now));
            }
        },
        hide() { document.hidden = true; listeners.get('visibilitychange')(); },
        show() { document.hidden = false; listeners.get('visibilitychange')(); },
        selectorCalls: () => selectorCalls
    };
}

module.exports = { createGame };
