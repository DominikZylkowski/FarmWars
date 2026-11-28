import { randomBytes, randomInt, createHash } from 'node:crypto';
import { ApiError, replayResult, replayChunk, validateReplay, rulesVersion, endlessRulesVersion, isEndlessRulesVersion, serverMap } from './engine.mjs';
import replayCodec from '../js/replay_codec.js';
import { verificationSchema } from './verification-schema.mjs';

export const randomId = () => randomBytes(16).toString('hex');
export const hash = value => createHash('sha256').update(typeof value === 'string' ? value : JSON.stringify(value)).digest('hex');
export const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
export const identifier = value => typeof value === 'string' && /^[A-Za-z0-9_-]{1,80}$/.test(value);

export async function recoverRun(db, owner, input) {
    // Ten losowy identyfikator pozostaje w lokalnym zapisie. Ranking go nie ujawnia.
    const privateId = typeof input.clientRunId === 'string' &&
        /^(?:[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}|run-[a-f0-9]{32})$/i.test(input.clientRunId);
    if (!privateId || typeof input.runId !== 'string' || !/^[a-f0-9]{32}$/.test(input.runId) ||
        Object.keys(input).some(key => !['runId', 'clientRunId'].includes(key))) {
        throw new ApiError(400, 'Nieprawidłowe dane odzyskiwania partii.');
    }
    const { rows } = await db.query('UPDATE game_runs SET session_id=$1 WHERE id=$2 AND client_run_id=$3 RETURNING id',
        [owner, input.runId, input.clientRunId]);
    if (!rows.length) throw new ApiError(404, 'Nie znaleziono startu tej partii w bazie. Lokalny zapis został zachowany.', 'RUN_NOT_FOUND');
    return { recovered: true };
}

export async function registerRun(db, owner, input, now = Date.now()) {
    const speed = input.gameSpeed ?? 1;
    const map = serverMap(input.mapId ?? 'normal');
    const gameMode = input.gameMode ?? 'standard';
    if (!['standard', 'endless'].includes(gameMode)) throw new ApiError(400, 'Nieznany tryb gry.');
    if (Object.keys(input).some(key => !['clientRunId', 'gameSpeed', 'mapId', 'gameMode'].includes(key))) throw new ApiError(400, 'Niedozwolone parametry startu.');
    if (!identifier(input.clientRunId) || ![0.75, 1, 1.25, 1.5, 1.75, 2, 2.25, 2.5, 2.75, 3].includes(speed)) throw new ApiError(400, 'Nieprawidłowe dane startu.');
    await db.query(`INSERT INTO game_runs (id,session_id,client_run_id,seed,initial_speed,rules_version,created_at,map_id)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT (session_id,client_run_id) DO NOTHING`,
    [randomId(), owner, input.clientRunId, randomInt(1, 4294967296), speed, gameMode === 'endless' ? endlessRulesVersion : rulesVersion, new Date(now), map.id]);
    const run = (await db.query('SELECT id,seed,initial_speed,rules_version,map_id FROM game_runs WHERE session_id=$1 AND client_run_id=$2', [owner, input.clientRunId])).rows[0];
    if (Number(run.initial_speed) !== speed || run.map_id !== map.id || isEndlessRulesVersion(run.rules_version) !== (gameMode === 'endless')) throw new ApiError(409, 'Identyfikator startu ma już inne ustawienia.', 'IDEMPOTENCY_CONFLICT');
    return { runId: run.id, seed: Number(run.seed), gameSpeed: Number(run.initial_speed), rulesVersion: run.rules_version,
        mapId: map.id, mapRows: map.rows, mapColumns: map.columns, gameMode };
}

export async function saveResult(db, owner, input, now = Date.now()) {
    if (input.verificationId !== undefined) return continueVerification(db, owner, input, now);
    if (typeof input.runId !== 'string' || !/^[a-f0-9]{32}$/.test(input.runId) || typeof input.nickname !== 'string') throw new ApiError(400, 'Nieprawidłowe dane wyniku.');
    const nickname = input.nickname.trim();
    if (Array.from(nickname).length < 3 || Array.from(nickname).length > 20 || /[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/u.test(nickname)) throw new ApiError(400, 'Nazwa gracza musi mieć od 3 do 20 znaków bez znaków sterujących.');
    const run = (await db.query('SELECT * FROM game_runs WHERE id=$1 AND session_id=$2 FOR UPDATE', [input.runId, owner])).rows[0];
    if (!run) throw new ApiError(404, 'Nie znaleziono partii.', 'RUN_NOT_FOUND');
    let replay;
    try { replay = replayCodec.unpack(input.replay); } catch { throw new ApiError(400, 'Nieprawidłowy format zapisu akcji.'); }
    validateReplay(replay, run.map_id ?? 'normal');
    const packed = replayCodec.pack(replay);
    const digest = hash({ nickname, replay: packed });
    if (run.result_hash) {
        if (run.result_hash !== digest && run.result_hash !== hash({ nickname, replay: input.replay })) throw new ApiError(409, 'Partia ma już inny zapisany wynik.', 'IDEMPOTENCY_CONFLICT');
        return { saved: true };
    }
    if (replay.events.length > 20000 || replay.endMs > 3600000) {
        // Sprawdź zegar przed zapisaniem zadania i wykonaniem kosztownych obliczeń.
        if (replay.endMs > now - new Date(run.created_at).getTime() + 1000) throw new ApiError(422, 'Czas gry przekracza czas od rozpoczęcia partii.', 'INVALID_REPLAY');
        await db.query(verificationSchema);
        await db.query('DELETE FROM game_verifications WHERE run_id IN (SELECT run_id FROM game_verifications WHERE expires_at<$1 LIMIT 10)', [new Date(now).toISOString()]);
        const payload = JSON.stringify({ nickname, replay: packed });
        if (Buffer.byteLength(payload) > 1900000) throw new ApiError(413, 'Zapis akcji jest zbyt duży.');
        const expiresAt = new Date(now + 86400000).toISOString();
        await db.query("INSERT INTO game_verifications(run_id,kind,digest,payload,expires_at) VALUES($1,'input',$2,$3,$4) ON CONFLICT(run_id,kind) DO NOTHING", [run.id, digest, payload, expiresAt]);
        const existing = (await db.query("SELECT digest FROM game_verifications WHERE run_id=$1 AND kind='input'", [run.id])).rows[0];
        if (existing.digest !== digest) throw new ApiError(409, 'Trwa weryfikacja innego zapisu tej partii.', 'IDEMPOTENCY_CONFLICT');
        await db.query("INSERT INTO game_verifications(run_id,kind,digest,payload,expires_at) VALUES($1,'state',$2,'null',$3) ON CONFLICT(run_id,kind) DO NOTHING", [run.id, digest, expiresAt]);
        return continueVerification(db, owner, { runId: run.id, verificationId: digest }, now);
    }
    const summary = replayResult(run, replay, now);
    return commitResult(db, owner, run.id, nickname, summary, digest, now);
}

async function commitResult(db, owner, runId, nickname, summary, digest, now) {
    const saved = await db.query('UPDATE game_runs SET nickname=$1,summary=$2,result_hash=$3,finished_at=$4 WHERE id=$5 AND result_hash IS NULL RETURNING result_hash',
        [nickname, summary, digest, new Date(now), runId]);
    // Atomowe zatwierdzenie działa także w D1, bez pozorowania SELECT FOR UPDATE.
    if (!saved.rows.length) {
        const current = (await db.query('SELECT result_hash FROM game_runs WHERE id=$1 AND session_id=$2', [runId, owner])).rows[0];
        if (current?.result_hash !== digest) throw new ApiError(409, 'Partia ma już inny zapisany wynik.', 'IDEMPOTENCY_CONFLICT');
    }
    return { saved: true };
}

async function continueVerification(db, owner, input, now) {
    if (typeof input.runId !== 'string' || !/^[a-f0-9]{32}$/.test(input.runId) ||
        typeof input.verificationId !== 'string' || !/^[a-f0-9]{64}$/.test(input.verificationId) ||
        Object.keys(input).some(key => !['runId', 'verificationId'].includes(key))) throw new ApiError(400, 'Nieprawidłowe zadanie weryfikacji.');
    const run = (await db.query('SELECT * FROM game_runs WHERE id=$1 AND session_id=$2 FOR UPDATE', [input.runId, owner])).rows[0];
    if (!run) throw new ApiError(404, 'Nie znaleziono partii.', 'RUN_NOT_FOUND');
    if (run.result_hash) {
        if (run.result_hash !== input.verificationId) throw new ApiError(409, 'Partia ma już inny wynik.', 'IDEMPOTENCY_CONFLICT');
        return { saved: true };
    }
    await db.query(verificationSchema);
    const { rows } = await db.query('SELECT kind,digest,revision,payload FROM game_verifications WHERE run_id=$1 AND expires_at>$2', [run.id, new Date(now).toISOString()]);
    const source = rows.find(row => row.kind === 'input'), state = rows.find(row => row.kind === 'state');
    if (!source || !state) throw new ApiError(404, 'Nie znaleziono weryfikacji. Ponów zapis wyniku.', 'VERIFICATION_NOT_FOUND');
    if (source.digest !== input.verificationId || state.digest !== source.digest) throw new ApiError(409, 'Inny zapis jest już weryfikowany.', 'IDEMPOTENCY_CONFLICT');
    if (state.revision >= 512) throw new ApiError(422, 'Przekroczono budżet weryfikacji.', 'INVALID_REPLAY');
    const data = JSON.parse(source.payload), replay = replayCodec.unpack(data.replay);
    const result = replayChunk(run, replay, JSON.parse(state.payload), now);
    if (result.done) {
        const saved = await commitResult(db, owner, run.id, data.nickname, result.summary, source.digest, now);
        await db.query('DELETE FROM game_verifications WHERE run_id=$1 AND digest=$2', [run.id, source.digest]);
        return saved;
    }
    const payload = JSON.stringify(result.checkpoint);
    if (Buffer.byteLength(payload) > 1900000) throw new ApiError(422, 'Stan weryfikacji jest zbyt duży.', 'INVALID_REPLAY');
    await db.query("UPDATE game_verifications SET payload=$1,revision=revision+1 WHERE run_id=$2 AND kind='state' AND digest=$3 AND revision=$4",
        [payload, run.id, source.digest, state.revision]);
    return { pending: true, runId: run.id, verificationId: source.digest, verifiedMs: result.verifiedMs, endMs: replay.endMs };
}

export async function readHistory(db, owner, offset, mapId = null) {
    if (mapId !== null) serverMap(mapId);
    const { rows } = await db.query(`SELECT id,session_id,nickname,summary,finished_at,map_id FROM game_runs
        WHERE (CAST($1 AS TEXT) IS NULL OR session_id=$1) AND summary IS NOT NULL ${mapId === null ? '' : 'AND map_id=$3'}
        ORDER BY finished_at DESC,id DESC LIMIT 101 OFFSET $2`, mapId === null ? [owner, offset] : [owner, offset, mapId]);
    return { results: rows.slice(0, 100).map(row => ({ ...row.summary,
        mapId: row.map_id ?? 'normal', mapRows: serverMap(row.map_id ?? 'normal').rows,
        mapColumns: serverMap(row.map_id ?? 'normal').columns, runId: row.id,
        playerId: hash(`${row.session_id}:${row.nickname}`).slice(0, 32), nickname: row.nickname,
        finishedAt: new Date(row.finished_at).toISOString(), validationLevel: 'replay_verified' })),
    nextOffset: rows.length > 100 ? offset + 100 : null };
}
