// Rejestr akcji pozostaje lokalny. Sieć jest używana przy starcie i zapisie wyniku,
// a nie w pętli animacji, podczas produkcji surowców lub przy kliknięciach.
const replaySession = (() => {
    let data = null;
    let pending = null;
    return {
        get ready() { return Boolean(data); },
        get clientRunId() { return data?.clientRunId; },
        clearPrepared() { if (!gameState.gameStarted && !pending) data = null; },
        async prepare() {
            if (!onlineRanking || data) return;
            if (pending) return pending;
            const clientRunId = createLocalId('run');
            const speed = gameState.gameSpeed;
            const mapId = activeMapId;
            pending = rankingRepository.startRun(clientRunId, speed, mapId, gameState.gameMode).then(run => {
                initializeGameModel(run.seed, Date.now() - performance.now(), { gameSpeed: run.gameSpeed, mapId: run.mapId ?? 'normal', gameMode: run.gameMode });
                data = { clientRunId, runId: run.runId, rulesVersion: run.rulesVersion,
                    mapId: activeMapId, mapRows: GAME_CONFIG.rows, mapColumns: GAME_CONFIG.columns, events: [] };
                renderBoard();
                fitBoardToViewport();
                renderGameState();
            }).finally(() => { pending = null; });
            return pending;
        },
        record(action) {
            if (!data || !gameState.gameStarted) return;
            const event = { ...action, at: scoreState.activeTimeMs };
            data.events.push(data.eventEncoding ? replayCodec.encode(event) : event);
            if (!data.eventEncoding && data.events.length >= 1000) {
                data.events = data.events.map(replayCodec.encode);
                data.eventEncoding = 'compact-v1';
            }
        },
        export() { return data ? JSON.parse(JSON.stringify(data)) : null; },
        restore(saved) {
            data = saved && typeof saved.runId === 'string' && Array.isArray(saved.events) ? saved : null;
        },
        payload() {
            if (!data) throw new Error('Brak zweryfikowanego startu tej partii. Rozpocznij nową grę.');
            const replay = { ...(data.eventEncoding ? { format: data.eventEncoding } : {}),
                events: data.events, endMs: scoreState.activeTimeMs };
            return { runId: data.runId, replay: !data.eventEncoding && data.events.length >= 1000 ? replayCodec.pack(replay) : replay };
        }
    };
})();
