import { randomBytes, randomInt, createHash } from 'node:crypto';
import { ApiError, replayResult, rulesVersion, endlessRulesVersion, isEndlessRulesVersion, serverMap } from './engine.mjs';

export const randomId = () => randomBytes(16).toString('hex');
export const hash = value => createHash('sha256').update(typeof value === 'string' ? value : JSON.stringify(value)).digest('hex');
export const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
export const identifier = value => typeof value === 'string' && /^[A-Za-z0-9_-]{1,80}$/.test(value);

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
    if (typeof input.runId !== 'string' || !/^[a-f0-9]{32}$/.test(input.runId) || typeof input.nickname !== 'string') throw new ApiError(400, 'Nieprawidłowe dane wyniku.');
    const nickname = input.nickname.trim();
    if (Array.from(nickname).length < 3 || Array.from(nickname).length > 20 || /[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/u.test(nickname)) throw new ApiError(400, 'Nazwa gracza musi mieć od 3 do 20 znaków bez znaków sterujących.');
    const run = (await db.query('SELECT * FROM game_runs WHERE id=$1 AND session_id=$2 FOR UPDATE', [input.runId, owner])).rows[0];
    if (!run) throw new ApiError(404, 'Nie znaleziono partii.', 'RUN_NOT_FOUND');
    const digest = hash({ nickname, replay: input.replay });
    if (run.result_hash) {
        if (run.result_hash !== digest) throw new ApiError(409, 'Partia ma już inny zapisany wynik.', 'IDEMPOTENCY_CONFLICT');
        return { saved: true };
    }
    const summary = replayResult(run, input.replay, now);
    const saved = await db.query('UPDATE game_runs SET nickname=$1,summary=$2,result_hash=$3,finished_at=$4 WHERE id=$5 AND result_hash IS NULL RETURNING result_hash',
        [nickname, summary, digest, new Date(now), input.runId]);
    // Atomowe zatwierdzenie działa także w D1, bez pozorowania SELECT FOR UPDATE.
    if (!saved.rows.length) {
        const current = (await db.query('SELECT result_hash FROM game_runs WHERE id=$1 AND session_id=$2', [input.runId, owner])).rows[0];
        if (current?.result_hash !== digest) throw new ApiError(409, 'Partia ma już inny zapisany wynik.', 'IDEMPOTENCY_CONFLICT');
    }
    return { saved: true };
}

export async function readHistory(db, owner, offset, mapId = null) {
    if (mapId !== null) serverMap(mapId);
    const { rows } = await db.query(`SELECT id,nickname,summary,finished_at,map_id FROM game_runs
        WHERE session_id=$1 AND summary IS NOT NULL ${mapId === null ? '' : 'AND map_id=$3'}
        ORDER BY finished_at DESC,id DESC LIMIT 101 OFFSET $2`, mapId === null ? [owner, offset] : [owner, offset, mapId]);
    return { results: rows.slice(0, 100).map(row => ({ ...row.summary,
        mapId: row.map_id ?? 'normal', mapRows: serverMap(row.map_id ?? 'normal').rows,
        mapColumns: serverMap(row.map_id ?? 'normal').columns, runId: row.id,
        playerId: hash(`${owner}:${row.nickname}`).slice(0, 32), nickname: row.nickname,
        finishedAt: new Date(row.finished_at).toISOString(), validationLevel: 'replay_verified' })),
    nextOffset: rows.length > 100 ? offset + 100 : null };
}
