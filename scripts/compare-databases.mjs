// Wyłącznie odczyt. Nie kopiuje, nie usuwa i nie modyfikuje danych.
import pg from 'pg';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

function canonical(value) {
    if (Array.isArray(value)) return value.map(canonical);
    if (value && typeof value === 'object') return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])]));
    return value;
}

export async function fingerprintDatabase(db) {
    await db.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    try {
        await db.query("SET LOCAL TIME ZONE 'UTC'");
        const report = {};
        // Nazwy pochodzą wyłącznie ze stałej listy, nigdy z argumentu użytkownika.
        for (const [table, key] of [['game_sessions', 'id'], ['game_runs', 'id'], ['api_rate_limits', 'bucket']]) {
            const hash = createHash('sha256');
            let cursor = '';
            let count = 0;
            while (true) {
                const { rows } = await db.query(`SELECT ${key}::text AS cursor, to_jsonb(t) AS document
                    FROM public.${table} AS t WHERE ${key}>$1 ORDER BY ${key} LIMIT 1000`, [cursor]);
                for (const row of rows) {
                    hash.update(JSON.stringify(canonical(row.document)) + '\n');
                    cursor = row.cursor;
                    count++;
                }
                if (rows.length < 1000) break;
            }
            report[table] = { count, sha256: hash.digest('hex') };
        }
        await db.query('COMMIT');
        return report;
    } catch (error) {
        await db.query('ROLLBACK').catch(() => {});
        throw error;
    }
}

async function main() {
    const source = process.env.FARMWARS_MIGRATION_SOURCE_URL;
    const target = process.env.FARMWARS_MIGRATION_TARGET_URL;
    if (!source || !target || source === target) throw new Error('Wymagane dwa różne połączenia źródło/cel.');
    const clients = [source, target].map(connectionString => new pg.Client({ connectionString, connectionTimeoutMillis: 10000 }));
    try {
        for (const client of clients) await client.connect();
        const reports = [];
        for (const client of clients) reports.push(await fingerprintDatabase(client));
        const equal = JSON.stringify(reports[0]) === JSON.stringify(reports[1]);
        console.log(JSON.stringify({ equal, source: reports[0], target: reports[1] }, null, 2));
        if (!equal) process.exitCode = 1;
    } finally { await Promise.allSettled(clients.map(client => client.end())); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
    main().catch(() => {
        // Błędy sterownika mogą zawierać dane połączenia — nie wypisujemy ich.
        console.error('Porównanie baz nie powiodło się. Sprawdź połączenia, TLS i uprawnienia odczytu.');
        process.exitCode = 1;
    });
}
