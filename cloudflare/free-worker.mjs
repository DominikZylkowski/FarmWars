// Bezpieczna alternatywa Free: gra lokalna bez publikowania niezweryfikowanych
// wyników. Pełny adapter online pozostaje w worker.mjs do testów zgodności.
export default {
    async fetch(request, env) {
        const url = new URL(request.url);
        if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
            return Response.json({
                error: 'Weryfikacja wyników online nie mieści się w potwierdzonym budżecie Workers Free. Otwórz grę z ?mode=local.',
                code: 'FREE_ONLINE_VERIFICATION_UNAVAILABLE'
            }, { status: 503, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });
        }
        if ((url.pathname === '/' || url.pathname === '/index.html') && url.searchParams.get('mode') !== 'local') {
            url.searchParams.set('mode', 'local');
            return new Response(null, { status: 307, headers: { Location: url.href, 'Cache-Control': 'no-store' } });
        }
        return env.ASSETS.fetch(request);
    }
};
