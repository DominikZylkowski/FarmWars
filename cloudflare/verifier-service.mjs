import { createHandler } from '../server/api.mjs';
import { createTransaction } from './database.mjs';
import { CLIENT_IP_HEADER } from './durable-router.mjs';

// Wspólne, testowalne wnętrze obiektu. SQLite namespace jest wymagany przez
// Free, ale nie przechowujemy w nim kopii danych gry: źródłem prawdy jest PG.
export function createVerifierService(env, { transact = createTransaction(env), clock = Date.now } = {}) {
    const handler = createHandler({ transact, clock, env });
    return {
        fetch(request) {
            const ip = request.headers.get(CLIENT_IP_HEADER);
            if (!ip) return Response.json({ error: 'Brak kontekstu żądania.', code: 'INVALID_EDGE_CONTEXT' }, { status: 403 });
            return handler(request, { ip });
        }
    };
}
