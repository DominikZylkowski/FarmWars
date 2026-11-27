import { getDatabase, getConnectionString } from '@netlify/database';
import { lockLocalDatabase } from './local-database-lock.mjs';
import { withTransaction } from '../../server/transaction.mjs';

let cachedDatabase;
let cachedConnectionString;
function databaseClient() {
    const connectionString = process.env.FARMWARS_DATABASE_URL || getConnectionString();
    if (!cachedDatabase || cachedConnectionString !== connectionString) {
        if (cachedDatabase) cachedDatabase.pool.end().catch(() => {});
        cachedDatabase = process.env.FARMWARS_DATABASE_URL ? getDatabase({ connectionString }) : getDatabase();
        // Lokalny emulator PGlite ma jedną sesję PostgreSQL dla wszystkich gniazd.
        // Produkcyjny PostgreSQL zachowuje zwykłą pulę i blokady FOR UPDATE.
        if (['localhost', '127.0.0.1', '[::1]'].includes(new URL(connectionString).hostname)) cachedDatabase.pool.options.max = 1;
        cachedConnectionString = connectionString;
    }
    return cachedDatabase;
}

export async function transaction(work, database = databaseClient()) {
    const local = database.connectionString && ['localhost', '127.0.0.1', '[::1]'].includes(new URL(database.connectionString).hostname);
    const unlock = local ? await lockLocalDatabase(database.connectionString) : async () => {};
    let client;
    try {
        client = await database.pool.connect();
        return await withTransaction(client, work);
    } finally {
        if (client) client.release();
        await unlock();
    }
}
