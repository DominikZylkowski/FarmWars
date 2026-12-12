// Wyłącznie routing. Bez odczytu JSON, sterownika PostgreSQL i wykonywania gry.
export const CLIENT_IP_HEADER = 'X-FarmWars-Client-IP';

export function createDurableRouter({ healthPath = '/__prototype/health', stage = 'prototype', database = 'postgresql' } = {}) {
    return {
    async fetch(request, env) {
        const url = new URL(request.url);
        if (url.pathname === healthPath && request.method === 'GET') {
            return Response.json({ stage, verifier: 'durable-object', database },
                { headers: { 'Cache-Control': 'no-store' } });
        }
        if (url.pathname === '/api/ranking') {
            const ip = request.headers.get('cf-connecting-ip') || 'local';
            const token = request.headers.get('cookie')?.split(';').map(part => part.trim())
                .find(part => part.startsWith('FarmWarsSession='))?.slice('FarmWarsSession='.length);
            // Nazwa obiektu nie ujawnia tokenu sesji. Routing nie daje uprawnień:
            // sesja, właściciel partii i limity nadal są sprawdzane w PostgreSQL.
            const route = token && /^[a-f0-9]{64}$/.test(token) ? `session:${token}` : `ip:${ip}`;
            const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(route));
            const name = Array.from(new Uint8Array(digest), value => value.toString(16).padStart(2, '0')).join('');
            const headers = new Headers(request.headers);
            // Nie ufamy wartości tego nagłówka dostarczonej przez klienta.
            headers.set(CLIENT_IP_HEADER, ip);
            try {
                const stub = env.REPLAY_VERIFIERS.get(env.REPLAY_VERIFIERS.idFromName(name));
                return await stub.fetch(new Request(request, { headers }));
            } catch (error) {
                console.error(JSON.stringify({ event: 'verifier_unavailable',
                    errorType: ['Error', 'TypeError'].includes(error?.name) ? error.name : 'DurableObjectError' }));
                return Response.json({ error: 'Weryfikacja jest chwilowo niedostępna. Spróbuj ponownie.', code: 'VERIFIER_UNAVAILABLE' },
                    { status: 503, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Retry-After': '2' } });
            }
        }
        if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
            return new Response('Not found', { status: 404 });
        }
        return env.ASSETS.fetch(request);
    }
    };
}

export default createDurableRouter();
