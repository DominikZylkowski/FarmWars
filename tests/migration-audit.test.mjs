import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { fingerprintDatabase } from '../scripts/compare-databases.mjs';

test('audyt migracji zachowuje źródło i wykrywa zmianę dowolnego rekordu', async () => {
    const databases = [new PGlite(), new PGlite()];
    try {
        for (const db of databases) {
            await db.exec((readFileSync('netlify/database/migrations/0001_initial.sql', 'utf8') + readFileSync('netlify/database/migrations/0002_map_sizes.sql', 'utf8')));
            await db.query(`INSERT INTO game_sessions(id,token_hash,csrf,created_at,expires_at)
                VALUES($1,$2,$3,$4,$5)`, ['a'.repeat(32), 'b'.repeat(64), 'c'.repeat(64), '2026-01-01', '2027-01-01']);
            await db.query('INSERT INTO api_rate_limits(bucket,window_start,requests) VALUES($1,1,1)', ['d'.repeat(64)]);
            await db.query(`INSERT INTO game_runs(id,session_id,client_run_id,seed,initial_speed,rules_version,
                created_at,finished_at,nickname,summary,result_hash)
                VALUES($1,$2,'audit-run',42,3,$3,$4,$5,'Audit QA',$6,$7)`,
            ['f'.repeat(32), 'a'.repeat(32), '1'.repeat(64), '2026-01-01', '2026-01-02',
                { status: 'lost', totalScore: 155, points: { time: 155 }, speedHistory: [{ gameSpeed: 3.3, atActiveSeconds: 0 }] }, '9'.repeat(64)]);
        }
        const before = await fingerprintDatabase(databases[0]);
        assert.deepEqual(before, await fingerprintDatabase(databases[1]));
        const statements = [];
        await fingerprintDatabase({ query(sql, params) { statements.push(sql); return databases[0].query(sql, params); } });
        assert.ok(statements[0].includes('READ ONLY'));
        assert.ok(statements.every(sql => !/\b(INSERT|UPDATE|DELETE|DROP|TRUNCATE)\b/.test(sql)));
        await databases[1].query('UPDATE game_sessions SET csrf=$1', ['e'.repeat(64)]);
        assert.notDeepEqual(before, await fingerprintDatabase(databases[1]));
        await databases[1].query('UPDATE game_sessions SET csrf=$1', ['c'.repeat(64)]);
        assert.deepEqual(before, await fingerprintDatabase(databases[1]));
        await databases[1].query("UPDATE game_runs SET summary=jsonb_set(summary,'{totalScore}','156'::jsonb)");
        assert.notDeepEqual(before, await fingerprintDatabase(databases[1]));
        assert.deepEqual(before, await fingerprintDatabase(databases[0]));
    } finally { await Promise.all(databases.map(db => db.close())); }
});
