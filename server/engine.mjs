import { createReplaySession, rulesVersion, endlessRulesVersion, mapDefinitions } from './generated/game-runtime.mjs';
import replayCodec from '../js/replay_codec.js';
import { createReplaySession as createPreMoleSession, rulesVersion as preMoleVersion,
    endlessRulesVersion as preMoleEndlessVersion } from './legacy/pre-mole-buff.mjs';
import { createReplaySession as createHistoricalSession, rulesVersion as historicalVersion,
    endlessRulesVersion as historicalEndlessVersion } from './legacy/four-hour-rules.mjs';
import { createReplaySession as createFlowLegacySession, rulesVersion as flowLegacyVersion,
    endlessRulesVersion as flowLegacyEndlessVersion } from './legacy/pre-flow-update.mjs';
import { createReplaySession as createLegacyReplaySession, rulesVersion as legacyRulesVersion,
    endlessRulesVersion as legacyEndlessRulesVersion } from './legacy/pre-combat-update.mjs';
export { rulesVersion, endlessRulesVersion };
const repairCompatibleRules = ['332898804e765afc7078b3a1644e6a652c37a67a2fcd9d851a6f965072e65219',
    'adc198191ad6a8726d8a7ce2c8a238a31c81535c1e688a34b0ab26de87500057',
    '12c7435be858ab6c8ae4857bc3524b4747cd714aafdab185e8c3743f26835cdb',
    '6ed66c38eb8846bff47a8abd733da9890979f0b34b355a8480496b64cf2fb100',
    '6df77715016a146a936ff1f41b4948e83cbc1b7994c6750bb16bd8b9eb50f2aa',
    'c168b6f1870e87fffee384fa2c774f6bed07b7aac0867e6fb9913f24e35e96dc',
    '7618e7e8a46b43bc95740852de904d3d9763110e91a5d64227a8b6442a26110e',
    '9c4f17961ba2763e9f4c7e6eb01a6cbe6819589921da141062ff7cd7599675ed'];
export function isEndlessRulesVersion(version) {
    if (version === preMoleEndlessVersion) return true;
    if (version === historicalEndlessVersion) return true;
    if (version === flowLegacyEndlessVersion) return true;
    return version === endlessRulesVersion || version === legacyEndlessRulesVersion || [repairCompatibleRules[1], repairCompatibleRules[3], repairCompatibleRules[5], repairCompatibleRules[7], 'c530e03296b9cf47cf6be0d165d0b6f3b3a3a0c90d003b90ac2b309f343dcff7',
        'eed3a8d2af82b3ef678e1707be4f046e63a0b771a9f4bd37ad279b8e3186d17c'].includes(version);
}
export function serverMap(id = 'normal') {
    const map = mapDefinitions.find(entry => entry.id === id);
    if (!map) throw new ApiError(400, 'Nieznana wielkość mapy.');
    return map;
}
export class ApiError extends Error {
    constructor(status, message, code = 'BAD_REQUEST') {
        super(message);
        Object.assign(this, { status, code });
    }
}

export function validateReplay(replay, mapId = 'normal') {
    const map = serverMap(mapId);
    if (!replay || !Array.isArray(replay.events) || replay.events.length > replayCodec.maxEvents ||
        !Number.isFinite(replay.endMs) || replay.endMs < 0 || replay.endMs > 86400000) {
        throw new ApiError(400, 'Nieprawidłowy zapis akcji.');
    }
    const keys = { collect: ['tileId'], place: ['tileId', 'item'], upgrade: ['tileId', 'objectId'],
        repair: ['tileId', 'objectId'], remove: ['tileId'], hit: ['enemyId'], speed: ['speed'], secret: [], upgradeLawnmower: [] };
    let previous = 0;
    for (const event of replay.events) {
        if (!event || typeof event.type !== 'string' || !Object.hasOwn(keys, event.type) ||
            !Object.hasOwn(event, 'at') || !Object.hasOwn(event, 'type') ||
            !Number.isFinite(event.at) || event.at < previous || event.at > replay.endMs ||
            Object.keys(event).length !== keys[event.type].length + 2 ||
            !keys[event.type].every(key => Object.hasOwn(event, key))) {
            throw new ApiError(400, 'Nieprawidłowa kolejność lub struktura akcji.');
        }
        previous = event.at;
        for (const key of keys[event.type]) {
            const value = event[key];
            const valid = key === 'item' ? ['seedling', 'cannon', 'woodFence', 'stoneWall', 'quarry'].includes(value)
                : key === 'speed' ? [0.75, 1, 1.25, 1.5, 1.75, 2, 2.25, 2.5, 2.75, 3].includes(value)
                    : Number.isSafeInteger(value) && value >= (key === 'tileId' ? 0 : 1) && (key !== 'tileId' || value < map.rows * map.columns);
            if (!valid) throw new ApiError(400, 'Nieprawidłowy argument akcji.');
        }
    }
}

export function replayChunk(run, replay, checkpoint = null, now = Date.now(), staged = true) {
    const map = serverMap(run.map_id ?? 'normal');
    validateReplay(replay, map.id);
    const legacyNormal = map.id === 'normal' && run.rules_version === 'f0b6f7d7ddd242dba3afdc4b38bc19c3cada813e11df6055b5c7f75f2664c507';
    // Znane stare wersje odtwarzamy ze starym tempem. Klient nie wybiera wariantu.
    const optimizedCompatible = [
        '51fdb5052d3656230b00f9d350950a3387ef1aae2aef5e3ac2e8de4b644d1e40',
        'e1cf15bcc5d705aaf848b8926892029a33994c9c946456c1dd47cbc8dbe47e68',
        '0fd129190d91557c66e363cef6efce6c262ee34568ba8d426e2a0d0efe046be8'
    ].includes(run.rules_version);
    const previousClassic = ['479fe354141effee73afe762830a9ebe1d85086f14c907a8966b4686a1b0f6b3',
        '84a44419573dd09ff8a1efc7738607fb2cec28badc33084d962e53e5298a7600'].includes(run.rules_version);
    const endless = isEndlessRulesVersion(run.rules_version);
    const previousSpeedRules = ['fb5f98c19d93dabaf2172b0cdcf15a27ff8c5e805951da5470edc3170f850668',
        '9c6b8f7f14ca9259aacdb8638873ab302c7ebff44970f5868f398d1309a3e7a8'].includes(run.rules_version);
    if (run.rules_version !== rulesVersion && run.rules_version !== preMoleVersion && run.rules_version !== historicalVersion && run.rules_version !== flowLegacyVersion && run.rules_version !== legacyRulesVersion && !endless && !repairCompatibleRules.includes(run.rules_version) && !previousClassic && !previousSpeedRules && !legacyNormal && !optimizedCompatible) throw new ApiError(409, 'Reguły tej partii są już nieaktualne. Rozpocznij nową grę.', 'RULES_CHANGED');
    if (replay.endMs > now - new Date(run.created_at).getTime() + 1000) throw new ApiError(422, 'Czas gry przekracza czas od rozpoczęcia partii.', 'INVALID_REPLAY');
    let result;
    try {
        const flowLegacy = run.rules_version === flowLegacyVersion || run.rules_version === flowLegacyEndlessVersion;
        const historical = run.rules_version === historicalVersion || run.rules_version === historicalEndlessVersion;
        const preMole = run.rules_version === preMoleVersion || run.rules_version === preMoleEndlessVersion;
        const sessionFactory = run.rules_version === rulesVersion || run.rules_version === endlessRulesVersion ? createReplaySession
            : preMole ? createPreMoleSession : historical ? createHistoricalSession : flowLegacy ? createFlowLegacySession : createLegacyReplaySession;
        // Checkpoint sprzed naprawy nie zachowuje początków zegarów. Dla bieżących
        // reguł odtwarzamy go bezpiecznie od początku, zamiast mieszać dwa zegary.
        const sessionCheckpoint = checkpoint && (sessionFactory === createReplaySession || preMole) && !checkpoint.runtimeClock ? null : checkpoint;
        result = sessionFactory(Number(run.seed), Number(run.initial_speed), run.client_run_id, map.id,
            legacyNormal || optimizedCompatible ? 0 : undefined, endless ? 'endless' : 'standard',
            run.rules_version === rulesVersion || run.rules_version === endlessRulesVersion || preMole || historical || flowLegacy || run.rules_version === legacyRulesVersion || run.rules_version === legacyEndlessRulesVersion || repairCompatibleRules.includes(run.rules_version), sessionCheckpoint, run.rules_version === rulesVersion || run.rules_version === endlessRulesVersion || preMole || flowLegacy || run.rules_version === legacyRulesVersion || run.rules_version === legacyEndlessRulesVersion).process(replay, staged);
    } catch (cause) {
        const reasons = { 'Illegal action': 'ILLEGAL_ACTION', 'Actions after game end': 'ACTION_AFTER_END',
            'Unfinished game': 'UNFINISHED_GAME', 'Replay verification timeout': 'CPU_BUDGET' };
        const diagnostics = cause.replayDiagnostics ?? { reason: reasons[cause.message] ?? 'LEGACY_ENGINE_EXCEPTION' };
        console.warn(JSON.stringify({ event: 'replay_rejected', runId: run.id, rulesVersion: run.rules_version,
            mapId: map.id, initialSpeed: Number(run.initial_speed), endMs: replay.endMs,
            eventCount: replay.events.length, checkpointEventIndex: checkpoint?.eventIndex ?? null, ...diagnostics }));
        const error = diagnostics.reason === 'CPU_BUDGET'
            ? new ApiError(503, 'Weryfikacja przekroczyła czas obliczeń. Ponów zapis wyniku.', 'VERIFICATION_TIMEOUT')
            : new ApiError(422, 'Nie udało się zweryfikować przebiegu partii.', 'INVALID_REPLAY');
        error.diagnostics = diagnostics;
        throw error;
    }
    if (result.done) result.summary.finishedAt = new Date(now).toISOString();
    return result;
}

export function replayResult(run, replay, now = Date.now()) {
    return replayChunk(run, replay, null, now, false).summary;
}
