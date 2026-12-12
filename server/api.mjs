import { contactConfig, sendContact } from './contact.mjs';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { ApiError } from './engine.mjs';
import { randomId, hash, record, registerRun, saveResult, readHistory, recoverRun } from './results.mjs';

const COOKIE = 'FarmWarsSession';
const equal = (a, b) => typeof a === 'string' && typeof b === 'string' && /^[a-f0-9]{64}$/.test(a) && /^[a-f0-9]{64}$/.test(b) && timingSafeEqual(Buffer.from(a), Buffer.from(b));
async function rateLimit(db, key, limit, now) {
    const window = Math.floor(now / 60000);
    const { rows } = await db.query(`INSERT INTO api_rate_limits (bucket,window_start,requests) VALUES ($1,$2,1)
        ON CONFLICT (bucket) DO UPDATE SET window_start=$2,
        requests=CASE WHEN api_rate_limits.window_start=$2 THEN api_rate_limits.requests+1 ELSE 1 END RETURNING requests`, [hash(key), window]);
    return rows[0].requests <= limit;
}
async function readBody(request, limit) {
    if (request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') throw new ApiError(415, 'Wymagany jest JSON.');
    if (Number(request.headers.get('content-length')) > limit) throw new ApiError(413, 'Żądanie jest za duże.');
    const reader = request.body?.getReader();
    const chunks = [];
    let length = 0;
    if (reader) {
        while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            length += value.byteLength;
            if (length > limit) { await reader.cancel(); throw new ApiError(413, 'Żądanie jest za duże.'); }
            chunks.push(Buffer.from(value));
        }
    }
    let input;
    try { input = JSON.parse(Buffer.concat(chunks).toString('utf8')); }
    catch { throw new ApiError(400, 'Nieprawidłowe dane żądania.'); }
    if (!record(input)) throw new ApiError(400, 'Nieprawidłowe dane żądania.');
    return input;
}
export function createHandler({ transact, clock = Date.now, env = process.env, fetcher = fetch } = {}) {
    return async function handler(request, context = {}) {
        const url = new URL(request.url);
        const action = url.searchParams.get('action');
        const requestId = randomId();
        const startedAt = clock();
        let runId;
        const headers = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
        headers['X-Request-ID'] = requestId;
        let status = 200;
        let body;
        try {
            if (!['session', 'start', 'result', 'history', 'leaderboard', 'recover', 'contact', 'contact-config'].includes(action)) throw new ApiError(404, 'Nieznana operacja.');
            const method = ['history', 'leaderboard', 'contact-config'].includes(action) ? 'GET' : 'POST';
            if (request.method !== method) { headers.Allow = method; throw new ApiError(405, 'Niedozwolona metoda.'); }
            const origin = request.headers.get('origin');
            if ((origin && origin !== url.origin) || request.headers.get('sec-fetch-site') === 'cross-site') throw new ApiError(403, 'Nieprawidłowe pochodzenie żądania.', 'INVALID_CSRF');
            if (action === 'contact-config') return Response.json(contactConfig(env), { headers });
            const input = method === 'POST' ? await readBody(request, action === 'result' ? 2000000 : 4096) : {};
            runId = typeof input.runId === 'string' && /^[a-f0-9]{32}$/.test(input.runId) ? input.runId : undefined;
            const now = clock();
            const token = request.headers.get('cookie')?.split(';').map(part => part.trim()).find(part => part.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1);
            const tokenHash = token && /^[a-f0-9]{64}$/.test(token) ? hash(token) : null;
            const continuation = action === 'result' && typeof input.verificationId === 'string' && /^[a-f0-9]{64}$/.test(input.verificationId);
            const bucket = continuation ? 'result-progress' : action;
            const limits = { session: 20, start: 10, result: 10, history: 30, leaderboard: 30, recover: 6, contact: 1, 'result-progress': 120 };
            const gate = await transact(async db => {
                if (!await rateLimit(db, `ip:${context.ip || 'local'}:${bucket}`, action === 'contact' ? 1 : limits[bucket] * 3, now)) return { limited: true };
                let session = tokenHash ? (await db.query('SELECT id,csrf FROM game_sessions WHERE token_hash=$1 AND expires_at>$2', [tokenHash, new Date(now)])).rows[0] : null;
                if (action === 'session') {
                    if (Object.keys(input).length) throw new ApiError(400, 'Nieprawidłowe dane sesji.');
                    if (!session) {
                        const token = randomBytes(32).toString('hex');
                        session = { id: randomId(), csrf: randomBytes(32).toString('hex') };
                        await db.query('INSERT INTO game_sessions (id,token_hash,csrf,expires_at) VALUES ($1,$2,$3,$4)',
                            [session.id, hash(token), session.csrf, new Date(now + 30 * 86400000)]);
                        headers['Set-Cookie'] = `${COOKIE}=${token}; Path=/; Max-Age=2592000; HttpOnly; SameSite=Strict${url.protocol === 'https:' ? '; Secure' : ''}`;
                    }
                    await db.query('DELETE FROM api_rate_limits WHERE bucket IN (SELECT bucket FROM api_rate_limits WHERE window_start<$1 LIMIT 100)', [Math.floor(now / 60000) - 2]);
                }
                return { session, limited: session && !await rateLimit(db, `session:${session.id}:${bucket}`, limits[bucket], now) };
            });
            if (gate.limited) throw new ApiError(429, 'Zbyt wiele żądań. Spróbuj za chwilę.', 'RATE_LIMITED');
            const session = gate.session;
            if (!session) throw new ApiError(401, 'Sesja wygasła. Otwórz grę ponownie.', 'UNAUTHENTICATED');
            if (method === 'POST' && action !== 'session' && !equal(session.csrf, request.headers.get('x-csrf-token'))) throw new ApiError(403, 'Nieprawidłowy token sesji.', 'INVALID_CSRF');
            if (action === 'contact') {
                const allowed = await transact(db => rateLimit(db, 'contact:global', 5, now));
                if (!allowed) throw new ApiError(429, 'Zbyt wiele wiadomości. Spróbuj za minutę.');
                body = await sendContact(input, { env, ip: context.ip, hostname: url.hostname, fetcher });
            } else if (action === 'session') body = { csrf: session.csrf };
            else body = await transact(async db => {
                if (action === 'start') return registerRun(db, session.id, input, now);
                if (action === 'recover') return recoverRun(db, session.id, input);
                if (action === 'result') return saveResult(db, session.id, input, now);
                const offset = url.searchParams.get('offset') ?? '0';
                if (!/^\d+$/.test(offset) || Number(offset) > 1000000) throw new ApiError(400, 'Nieprawidłowe przesunięcie.');
                return readHistory(db, action === 'leaderboard' ? null : session.id, Number(offset), url.searchParams.get('mapId'));
            });
        } catch (error) {
            if (!(error instanceof ApiError)) {
                console.error('FarmWars API: błąd usługi', typeof error.code === 'string' && /^[A-Z0-9]{2,12}$/.test(error.code) ? error.code : 'UNKNOWN');
                error = new ApiError(503, 'Zapis online jest chwilowo niedostępny. Spróbuj ponownie.', 'DATABASE_UNAVAILABLE');
            }
            status = error.status;
            console.warn(JSON.stringify({ event: 'api_rejected', requestId, action: ['session', 'start', 'result', 'history', 'leaderboard', 'recover', 'contact', 'contact-config'].includes(action) ? action : 'unknown',
                runId, status, code: error.code, message: error.message,
                diagnostics: error.diagnostics, elapsedMs: clock() - startedAt }));
            if (status === 429) headers['Retry-After'] = '60';
            if (status === 503) headers['Retry-After'] = '2';
            body = { error: error.message, code: error.code, requestId };
        }
        if (body.pending) status = 202;
        if (action === 'result' && status < 400) console.info(JSON.stringify({ event: 'result_verification', requestId, runId,
            status, verifiedMs: body.verifiedMs, endMs: body.endMs, elapsedMs: clock() - startedAt }));
        return new Response(JSON.stringify(body), { status, headers });
    };
}

