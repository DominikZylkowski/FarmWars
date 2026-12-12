import { DurableObject } from 'cloudflare:workers';
import { createHandler } from '../server/api.mjs';
import { createD1Access } from './d1-database.mjs';
import { createDurableRouter, CLIENT_IP_HEADER } from './durable-router.mjs';

export class D1ReplayVerifier extends DurableObject {
    constructor(ctx, env) {
        super(ctx, env);
        this.handler = createHandler({ transact: createD1Access(env), env });
    }

    fetch(request) {
        const ip = request.headers.get(CLIENT_IP_HEADER);
        if (!ip) return Response.json({ error: 'Brak kontekstu żądania.', code: 'INVALID_EDGE_CONTEXT' }, { status: 403 });
        // JSON, sesje, SQL i pełny silnik weryfikacji pracują w DO, nie w routerze.
        return this.handler(request, { ip });
    }
}

export default createDurableRouter({ healthPath: '/__health', stage: 'production', database: 'd1' });
