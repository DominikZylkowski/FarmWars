// Adapter przechowywania. Interfejs korzysta tylko z asynchronicznego rankingRepository.
const RANKING_STORAGE_KEY = 'farmwarsRankingV1';
let rankingWriteQueue = Promise.resolve();

function isRecord(value) {
    return value !== null && typeof value === 'object' && Object.prototype.toString.call(value) === '[object Object]';
}

function isRankingId(value) {
    return typeof value === 'string' && /^[a-zA-Z0-9_-]{1,80}$/.test(value);
}

function isStoredNickname(value) {
    // Zachowujemy również stare nazwy, które były dopuszczone przed audytem.
    return typeof value === 'string' && value === value.trim() &&
        Array.from(value).length >= 3 && Array.from(value).length <= 20;
}

function createPlayerId() {
    return createLocalId('player');
}

function validateNickname(value) {
    if (typeof value !== 'string') throw new Error('Podaj nazwę gracza.');
    const nickname = value.trim();
    const length = Array.from(nickname).length;
    if (length < 3 || length > 20) throw new Error('Nazwa gracza musi mieć od 3 do 20 znaków.');
    if (/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/u.test(nickname)) {
        throw new Error('Nazwa zawiera niedozwolone znaki sterujące.');
    }
    return nickname;
}

function validateSpeedStatistics(summary) {
    const history = summary.speedHistory;
    const isTime = value => Number.isFinite(value) && value >= 0;
    const near = (a, b) => Math.abs(a - b) <= 0.000001 * Math.max(1, Math.abs(a), Math.abs(b));
    const speeds = [...GAME_CONFIG.gameSpeeds, ...GAME_CONFIG.gameSpeeds.map(speed => getEffectiveGameSpeed(speed))];
    if (!speeds.includes(summary.initialGameSpeed) ||
        !speeds.includes(summary.gameSpeed) || !isTime(summary.simulationTimeSeconds) ||
        !Array.isArray(history) || history.length === 0) throw new Error('Nieprawidłowa historia szybkości.');
    let previous = null;
    for (const entry of history) {
        if (!isRecord(entry) || Object.keys(entry).length !== 3 ||
            !['gameSpeed', 'atActiveSeconds', 'atSimulationSeconds'].every(key => Object.hasOwn(entry, key)) ||
            !speeds.includes(entry.gameSpeed) || !isTime(entry.atActiveSeconds) ||
            !isTime(entry.atSimulationSeconds) || entry.atActiveSeconds > summary.activeTimeSeconds) {
            throw new Error('Nieprawidłowa historia szybkości.');
        }
        if (!previous) {
            if (entry.atActiveSeconds !== 0 || entry.atSimulationSeconds !== 0 || entry.gameSpeed !== summary.initialGameSpeed) {
                throw new Error('Nieprawidłowy początek historii szybkości.');
            }
        } else if (entry.atActiveSeconds < previous.atActiveSeconds || entry.gameSpeed === previous.gameSpeed ||
            !near(entry.atSimulationSeconds, previous.atSimulationSeconds +
                (entry.atActiveSeconds - previous.atActiveSeconds) * previous.gameSpeed)) {
            throw new Error('Niespójna historia szybkości.');
        }
        previous = entry;
    }
    if (previous.gameSpeed !== summary.gameSpeed || !near(summary.simulationTimeSeconds,
        previous.atSimulationSeconds + (summary.activeTimeSeconds - previous.atActiveSeconds) * previous.gameSpeed)) {
        throw new Error('Czas symulacji nie zgadza się z historią szybkości.');
    }
    return {
        initialGameSpeed: summary.initialGameSpeed, gameSpeed: summary.gameSpeed,
        simulationTimeSeconds: summary.simulationTimeSeconds,
        speedHistory: history.map(entry => ({ ...entry }))
    };
}

function validateScoreSummary(summary) {
    if (summary?.gameMode !== undefined && !['standard', 'endless'].includes(summary.gameMode)) throw new Error('Nieznany tryb gry.');
    const map = getMapDefinition(summary?.mapId ?? 'normal');
    if ((summary.mapRows !== undefined && summary.mapRows !== map.rows) ||
        (summary.mapColumns !== undefined && summary.mapColumns !== map.columns)) throw new Error('Nieprawidłowe wymiary mapy.');
    if (!isRecord(summary) || !['won', 'lost'].includes(summary.status) || !isRankingId(summary.runId) ||
        typeof summary.finishedAt !== 'string' || !Number.isFinite(Date.parse(summary.finishedAt)) ||
        new Date(summary.finishedAt).toISOString() !== summary.finishedAt) {
        throw new Error('Można zapisać tylko wynik zakończonej rozgrywki.');
    }
    const isCount = value => Number.isSafeInteger(value) && value >= 0;
    const rules = GAME_CONFIG.scoring;
    const countMaps = { items: summary.itemsByType, enemies: summary.enemiesByType, resources: summary.resourcesByType };
    const expected = { time: 0, items: 0, enemies: 0, resources: 0 };
    if (![1, 2, 3, 4, 5].includes(summary.schemaVersion) || summary.rulesetId !== GAME_CONFIG.rulesetId ||
        !Number.isFinite(summary.activeTimeSeconds) || summary.activeTimeSeconds < 0 ||
        summary.activeTimeSeconds > Number.MAX_SAFE_INTEGER / 1000 || !isRecord(summary.points)) {
        throw new Error('Nieprawidłowe statystyki wyniku.');
    }
    const speedStatistics = summary.schemaVersion >= 2 ? validateSpeedStatistics(summary) : {};
    const scoringTime = summary.schemaVersion >= 3 ? speedStatistics.simulationTimeSeconds : summary.activeTimeSeconds;
    expected.time = Math.floor(summary.schemaVersion >= 5 ? Math.min(scoringTime, GAME_CONFIG.flowBalance.idleScoreAllowance + summary.enemiesDefeated * GAME_CONFIG.flowBalance.timeCreditPerKill) : scoringTime) * rules.pointsPerSecond;
    for (const [category, counts] of Object.entries(countMaps)) {
        if (!isRecord(counts)) throw new Error('Nieprawidłowe statystyki wyniku.');
        for (const [type, count] of Object.entries(counts)) {
            if (!Object.hasOwn(rules[category], type) || !isCount(count)) throw new Error('Nieprawidłowe statystyki wyniku.');
            expected[category] += count * rules[category][type];
        }
        const totalField = { items: 'itemsCrafted', enemies: 'enemiesDefeated', resources: 'resourcesCollected' }[category];
        if (!isCount(summary[totalField]) || summary[totalField] !== Object.values(counts).reduce((sum, count) => sum + count, 0)) {
            throw new Error('Niespójne liczniki wyniku.');
        }
    }
    if (summary.schemaVersion === 4 || (summary.schemaVersion >= 5 && summary.remainingResources !== undefined)) {
        if (!isRecord(summary.remainingResources) || Object.keys(summary.remainingResources).length !== 3 ||
            !['seeds', 'wood', 'stone'].every(type => Object.hasOwn(summary.remainingResources, type) && isCount(summary.remainingResources[type]))) {
            throw new Error('Nieprawidłowy bonus za pozostałe surowce.');
        }
        expected.remaining = calculateRemainingResourceBonus(summary.remainingResources,
            summary.schemaVersion >= 5 ? map.rows * map.columns * GAME_CONFIG.flowBalance.reserveCreditPerTile + summary.enemiesDefeated * GAME_CONFIG.flowBalance.reserveCreditPerKill : Infinity);
    }
    if (Object.hasOwn(summary.points, 'secret')) {
        const secret = summary.schemaVersion >= 5 ? GAME_CONFIG.flowBalance.secretBonus : 2500;
        if (summary.points.secret !== secret) throw new Error('Nieprawidłowy bonus za sekret.');
        expected.secret = secret;
    }
    if (Object.keys(summary.points).length !== Object.keys(expected).length || Object.entries(expected).some(([category, points]) =>
        !Object.hasOwn(summary.points, category) || !isCount(points) || summary.points[category] !== points) || !isCount(summary.totalScore) ||
        summary.totalScore !== Object.values(expected).reduce((sum, points) => sum + points, 0)) {
        throw new Error('Score nie zgadza się ze statystykami.');
    }
    // Zamknięta lista pól; nie kopiujemy dowolnych właściwości przekazanych przez wywołującego.
    return JSON.parse(JSON.stringify({
        schemaVersion: summary.schemaVersion, rulesetId: summary.rulesetId,
        mapId: map.id, mapRows: map.rows, mapColumns: map.columns,
        gameMode: summary.gameMode ?? 'standard',
        ...(isCount(summary.reachedLevel) ? { reachedLevel: summary.reachedLevel } : {}),
        ...((summary.schemaVersion === 4 || summary.remainingResources) ? { remainingResources: { ...summary.remainingResources } } : {}),
        runId: summary.runId, finishedAt: summary.finishedAt, totalScore: summary.totalScore,
        activeTimeSeconds: summary.activeTimeSeconds, itemsCrafted: summary.itemsCrafted,
        enemiesDefeated: summary.enemiesDefeated, resourcesCollected: summary.resourcesCollected,
        itemsByType: summary.itemsByType, enemiesByType: summary.enemiesByType,
        resourcesByType: summary.resourcesByType, points: summary.points, status: summary.status,
        ...speedStatistics
    }));
}

function readRankingData() {
    try {
        const raw = window.localStorage.getItem(RANKING_STORAGE_KEY);
        if (raw === null) return { version: 1, players: [], results: [], lastPlayerId: null };
        const data = JSON.parse(raw);
        if (!isRecord(data) || data.version !== 1 || !Array.isArray(data.players) || !Array.isArray(data.results)) {
            throw new Error();
        }
        const playerIds = new Set();
        for (const player of data.players) {
            if (!isRecord(player) || !isRankingId(player.playerId) || playerIds.has(player.playerId) ||
                !isStoredNickname(player.nickname)) throw new Error();
            playerIds.add(player.playerId);
        }
        const runIds = new Set();
        for (const result of data.results) {
            // Stare wyniki nie muszą zawierać nowych pól ani podlegać aktualnym stawkom.
            if (!isRecord(result) || !isRankingId(result.runId) || runIds.has(result.runId) ||
                !playerIds.has(result.playerId) || !isStoredNickname(result.nickname) ||
                !Number.isSafeInteger(result.totalScore) || result.totalScore < 0 ||
                !['won', 'lost'].includes(result.status) || typeof result.finishedAt !== 'string' ||
                !Number.isFinite(Date.parse(result.finishedAt))) throw new Error();
            runIds.add(result.runId);
            if (Object.hasOwn(result, 'points') && (!isRecord(result.points) ||
                Object.entries(result.points).some(([category, value]) => !['time', 'items', 'enemies', 'resources', 'secret', 'remaining'].includes(category) ||
                    !Number.isSafeInteger(value) || value < 0) ||
                Object.values(result.points).reduce((sum, value) => sum + value, 0) !== result.totalScore)) throw new Error();
        }
        return data;
    } catch (error) {
        throw new Error('Nie można odczytać rankingu. Sprawdź dostęp do pamięci przeglądarki.');
    }
}

const rankingRepository = {
    startRun(clientRunId, gameSpeed = 1, mapId = 'normal', gameMode = 'standard') {
        return onlineRanking?.register(clientRunId, gameSpeed, mapId, gameMode);
    },
    async getLastNickname() {
        if (onlineRanking) return onlineRanking.getLastNickname();
        const data = readRankingData();
        return data.players.find(player => player.playerId === data.lastPlayerId)?.nickname || '';
    },

    async saveResult(nickname, summary, onProgress = () => {}) {
        nickname = validateNickname(nickname);
        summary = validateScoreSummary(summary);
        if (onlineRanking) return onlineRanking.saveResult(nickname, summary, onProgress);
        const save = () => saveLocalResult(nickname, summary);
        // Web Locks serializuje zapis również między kartami tej samej witryny.
        const write = async () => {
            if (typeof navigator === 'undefined' || !navigator.locks?.request) return save();
            try {
                return await navigator.locks.request(RANKING_STORAGE_KEY, save);
            } catch (error) {
                // Niektóre konteksty file:// udostępniają API, ale odmawiają blokady.
                if (error.name === 'SecurityError' || error.name === 'NotSupportedError') return save();
                throw error;
            }
        };
        const pending = rankingWriteQueue.then(write);
        rankingWriteQueue = pending.catch(() => {});
        return pending;
    },

    async getHistory() {
        if (onlineRanking) return onlineRanking.getHistory();
        return readRankingData().results.map(result => {
            const map = getMapDefinition(result.mapId ?? 'normal');
            return { ...result, mapId: map.id, mapRows: map.rows, mapColumns: map.columns };
        });
    },

    async getLeaderboard(mapId = activeMapId, gameMode = gameState.gameMode) {
        if (mapId !== 'all') getMapDefinition(mapId);
        const best = new Map();
        for (const result of await (onlineRanking ? onlineRanking.getLeaderboard(mapId === 'all' ? undefined : mapId) : this.getHistory())) {
            if (mapId !== 'all' && (result.mapId ?? 'normal') !== mapId) continue;
            if (gameMode !== 'all' && (result.gameMode ?? 'standard') !== gameMode) continue;
            // W widoku zbiorczym zachowujemy najlepszy wynik każdej kategorii.
            const key = JSON.stringify([result.playerId, result.mapId ?? 'normal', result.gameMode ?? 'standard']);
            const previous = best.get(key);
            if (!previous || result.totalScore > previous.totalScore) best.set(key, result);
        }
        return Array.from(best.values()).sort((a, b) => b.totalScore - a.totalScore);
    }
};

function saveLocalResult(nickname, summary) {
    const data = readRankingData();
    if (data.results.some(result => result.runId === summary.runId)) {
        throw new Error('Wynik tej rozgrywki został już zapisany.');
    }
    // Lokalne profile mają osobne identyfikatory. Nick nie jest kluczem wyniku ani identyfikatorem globalnym.
    let player = data.players.find(profile => profile.nickname === nickname);
    if (!player) {
        player = { playerId: createPlayerId(), nickname };
        data.players.push(player);
    }
    const result = JSON.parse(JSON.stringify({ ...summary, playerId: player.playerId, nickname, savedAt: new Date().toISOString() }));
    data.results.push(result);
    data.lastPlayerId = player.playerId;
    try {
        window.localStorage.setItem(RANKING_STORAGE_KEY, JSON.stringify(data));
    } catch (error) {
        throw new Error('Nie udało się zapisać wyniku. Sprawdź dostępne miejsce i ustawienia pamięci przeglądarki.');
    }
    return result;
}

const onlineRanking = (() => {
    const location = window.location;
    if (!location || !['http:', 'https:'].includes(location.protocol) ||
        window.document?.head?.querySelector('meta[name="farmwars-visual-test"]')) return null;

    let session;
    const historyCache = new Map();
    const runs = new Map();

    async function requestOnce(action, { body, csrf, offset, mapId } = {}) {
        const url = new URL('./api/ranking', location.href);
        url.searchParams.set('action', action);
        if (offset !== undefined) url.searchParams.set('offset', offset);
        if (mapId !== undefined) url.searchParams.set('mapId', mapId);
        const headers = { Accept: 'application/json' };
        if (body !== undefined) headers['Content-Type'] = 'application/json';
        if (csrf) headers['X-CSRF-Token'] = csrf;
        let response;
        let data;
        try {
            response = await fetch(url, {
                method: body === undefined ? 'GET' : 'POST',
                credentials: 'same-origin',
                headers,
                body: body === undefined ? undefined : JSON.stringify(body),
                signal: AbortSignal.timeout(10000)
            });
            try { data = await response.json(); }
            catch (error) { if (response.ok) throw error; data = {}; }
        } catch {
            throw Object.assign(new Error('Zapis online jest niedostępny. Sprawdź połączenie z internetem i spróbuj ponownie'),
                { code: 'NETWORK_UNAVAILABLE', status: 0 });
        }
        if (!response.ok) {
            const retryAfter = response.headers?.get('Retry-After');
            const retryAfterMs = retryAfter === null || retryAfter === undefined ? 0
                : /^\d+$/.test(retryAfter) ? Number(retryAfter) * 1000 : Math.max(0, Date.parse(retryAfter) - Date.now());
            const requestId = typeof data.requestId === 'string' && /^[a-f0-9]{32}$/.test(data.requestId) ? data.requestId : undefined;
            const message = (data.error || 'Nie udało się wykonać operacji online.') + (requestId ? ` Kod zgłoszenia: ${requestId}.` : '');
            throw Object.assign(new Error(message), { code: data.code, status: response.status, requestId, retryAfterMs });
        }
        return data;
    }

    async function request(action, options) {
        // Każda próba przesyła te same identyfikatory i dane. Serwer zatwierdza wynik
        // atomowo, więc utrata odpowiedzi po zapisie nie tworzy duplikatu.
        for (let attempt = 0; ; attempt++) {
            try { return await requestOnce(action, options); }
            catch (error) {
                const temporary = error.status === 0 || [408, 429, 500, 502, 503, 504].includes(error.status);
                if (!temporary || attempt >= 3 || error.retryAfterMs > 60000) throw error;
                const delay = Math.max(error.retryAfterMs || 0, 500 * 2 ** attempt + Math.floor(Math.random() * 250));
                await new Promise(resolve => setTimeout(resolve, delay));
            }
        }
    }

    function getSession() {
        if (!session) {
            session = request('session', { body: {} }).catch(error => {
                session = null;
                throw error;
            });
        }
        return session;
    }

    async function requestWithSession(action, options) {
        const { csrf } = await getSession();
        try {
            return await request(action, { ...options, csrf });
        } catch (error) {
            if (!['UNAUTHENTICATED', 'INVALID_CSRF'].includes(error.code)) throw error;
            session = null;
            historyCache.clear();
            const renewed = await getSession();
            return request(action, { ...options, csrf: renewed.csrf });
        }
    }

    function mutate(action, body) {
        return requestWithSession(action, { body });
    }

    function register(clientRunId, gameSpeed = 1, mapId = 'normal', gameMode = 'standard') {
        if (!runs.has(clientRunId)) {
            runs.set(clientRunId, mutate('start', { clientRunId, gameSpeed, ...(mapId === 'normal' ? {} : { mapId }), ...(gameMode === 'standard' ? {} : { gameMode }) }).catch(error => {
                runs.delete(clientRunId);
                throw error;
            }));
        }
        return runs.get(clientRunId);
    }

    async function getHistory(mapId, action = 'history') {
        const key = `${action}:${mapId ?? 'all'}`;
        const cached = historyCache.get(key);
        if (cached && action === 'history' && Date.now() - cached.at < 30000) return cached.results;
        await getSession();
        const results = [];
        let offset = 0;
        do {
            const page = await requestWithSession(action, { offset, mapId });
            results.push(...page.results);
            offset = page.nextOffset;
        } while (offset !== null);
        historyCache.set(key, { results, at: Date.now() });
        return results;
    }

    return {
        register,
        getHistory,
        getLeaderboard(mapId) { return getHistory(mapId, 'leaderboard'); },
        async getLastNickname() {
            const results = await getHistory();
            return results[0]?.nickname || '';
        },
        async saveResult(nickname, summary, onProgress = () => {}) {
            const payload = replaySession.payload();
            let recovered = false;
            async function submit(body) {
                try {
                    return await mutate('result', body);
                } catch (error) {
                    if (error.code !== 'RUN_NOT_FOUND' || recovered || !replaySession.clientRunId) throw error;
                    recovered = true;
                    await mutate('recover', { runId: payload.runId, clientRunId: replaySession.clientRunId });
                    return mutate('result', body);
                }
            }
            let saved = await submit({ ...payload, nickname });
            let restarted = false;
            while (saved.pending) {
                onProgress(Math.min(99, Math.floor(saved.verifiedMs / saved.endMs * 100)));
                try { saved = await submit({ runId: saved.runId, verificationId: saved.verificationId }); }
                catch (error) {
                    if (error.code !== 'VERIFICATION_NOT_FOUND' || restarted) throw error;
                    restarted = true;
                    saved = await submit({ ...payload, nickname });
                }
            }
            historyCache.clear();
            return saved;
        }
    };
})();
