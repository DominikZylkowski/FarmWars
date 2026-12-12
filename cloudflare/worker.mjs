import { createHandler } from '../server/api.mjs';
import { createTransaction } from './database.mjs';

export function createWorker(transactionFactory = createTransaction, clock = Date.now) {
    return {
        async fetch(request, env) {
            const path = new URL(request.url).pathname;
            if (path === '/api/ranking') {
                const handler = createHandler({ transact: transactionFactory(env), clock, env });
                return handler(request, { ip: request.headers.get('cf-connecting-ip') || 'unknown' });
            }
            if (path === '/api' || path.startsWith('/api/')) return new Response('Not found', { status: 404 });
            return env.ASSETS.fetch(request);
        }
    };
}

export default createWorker();
