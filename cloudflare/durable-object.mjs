import { DurableObject } from 'cloudflare:workers';
import { createVerifierService } from './verifier-service.mjs';

export class ReplayVerifier extends DurableObject {
    constructor(ctx, env) {
        super(ctx, env);
        this.service = createVerifierService(env);
    }

    fetch(request) {
        // Cała obsługa SQL, JSON, zabezpieczeń i kosztowny replay są tutaj.
        // Restart obiektu nie traci zatwierdzonego stanu: jest on w PostgreSQL.
        return this.service.fetch(request);
    }
}
