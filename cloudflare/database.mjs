import pg from 'pg';
import { withTransaction } from '../server/transaction.mjs';

let localTransactionActive = false;
async function lockEmulator() {
    // Timery należą do bieżącego żądania Workers, bez współdzielenia obiektów I/O.
    const deadline = Date.now() + 10000;
    while (localTransactionActive) {
        if (Date.now() > deadline) throw new Error('Local emulator busy');
        await new Promise(resolve => setTimeout(resolve, 5));
    }
    localTransactionActive = true;
    return () => { localTransactionActive = false; };
}

export function createTransaction(env, Client = pg.Client) {
    return async work => {
        if (!env.HYPERDRIVE?.connectionString) throw new Error('Missing Hyperdrive binding');
        // Połączenia należą do pojedynczego żądania Workers. Pulą zarządza Hyperdrive.
        const unlock = env.FARMWARS_LOCAL_DATABASE_EMULATOR === 'true' ? await lockEmulator() : () => {};
        let client;
        try {
            client = new Client({ connectionString: env.HYPERDRIVE.connectionString, connectionTimeoutMillis: 5000 });
            await client.connect();
            return await withTransaction(client, work);
        } finally {
            try { if (client) await client.end(); }
            finally { unlock(); }
        }
    };
}
