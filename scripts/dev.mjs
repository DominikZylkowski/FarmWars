// Uruchomienie jednego oficjalnego netlify dev i migracji jego lokalnej bazy.
import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { setTimeout } from 'node:timers/promises';
import { getDatabase } from '@netlify/database';
import { applyMigrations } from '@netlify/database-dev';
import path from 'node:path';

const readState = async () => JSON.parse(await readFile('.netlify/state.json', 'utf8').catch(() => '{}'));
const previous = (await readState()).dbConnectionString;
const child = spawn(process.execPath, ['node_modules/netlify-cli/bin/run.js', 'dev', '--offline', '--no-open', ...process.argv.slice(2)], {
    stdio: 'inherit', env: { ...process.env, NETLIFY_CLI_TELEMETRY_DISABLED: '1' }
});
const stop = () => child.kill('SIGTERM');
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
let database;
try {
    const started = Date.now();
    let connectionString;
    while (Date.now() - started < 90000 && child.exitCode === null) {
        const candidate = (await readState()).dbConnectionString;
        if (candidate && candidate !== previous) { connectionString = candidate; break; }
        await setTimeout(250);
    }
    if (!connectionString || !['localhost', '127.0.0.1', '[::1]'].includes(new URL(connectionString).hostname)) throw new Error('Brak lokalnego połączenia.');
    database = getDatabase({ connectionString });
    const client = await database.pool.connect();
    const executor = { exec: sql => client.query(sql), query: (sql, params) => client.query(sql, params) };
    executor.transaction = async work => {
        await client.query('BEGIN');
        try { const value = await work(executor); await client.query('COMMIT'); return value; }
        catch (error) { await client.query('ROLLBACK'); throw error; }
    };
    try { await applyMigrations(executor, path.resolve('netlify/database/migrations')); }
    finally { client.release(); }
    await database.pool.end();
    database = null;
    console.log('Lokalny PostgreSQL gotowy; migracje zastosowane. Gra: http://localhost:8888');
    const code = await new Promise(resolve => child.once('exit', resolve));
    process.exitCode = code || 0;
} catch {
    console.error('Nie udało się przygotować lokalnej bazy. Sprawdź porty, Netlify CLI i Node.js >=22.12.');
    stop();
    process.exitCode = 1;
} finally {
    if (database) await database.pool.end();
}
