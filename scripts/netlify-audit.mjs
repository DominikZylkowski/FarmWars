// Kontrole i testy osobnej gałęzi. CLI obsługuje uwierzytelnianie;
// connection stringi i tokeny nigdy nie są wypisywane ani zapisywane.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { getDatabase } from '@netlify/database';

export const siteId = JSON.parse(readFileSync('.netlify/state.json', 'utf8')).siteId;
if (siteId !== 'efab1a62-3186-48dd-9225-c10865e29cb3') throw new Error('Katalog nie wskazuje oczekiwanego projektu FarmWars.');
export function api(method, data = {}) {
    return JSON.parse(execFileSync(process.execPath, ['node_modules/netlify-cli/bin/run.js', 'api', method,
        '--data', JSON.stringify({ site_id: siteId, ...data })], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 10000000 }));
}

if (process.argv.includes('--verify-cloud')) {
    const branchId = 'codex-clean-farmwars-20261125';
    const report = { siteId, branchId, checks: [] };
    const deploy = api('listSiteDeploys', { per_page: 20 }).find(item => item.branch === branchId && item.context !== 'production');
    if (deploy) report.deploy = { id: deploy.id, state: deploy.state, url: deploy.deploy_ssl_url, context: deploy.context };
    for (const name of ['production', branchId]) {
        const connection = api('getSiteDatabaseBranch', { branch_id: name, role: 'netlifydb_readonly' });
        const db = getDatabase({ connectionString: connection.connection_string });
        try {
            const tables = (await db.pool.query("SELECT table_name FROM information_schema.tables WHERE table_schema='public' ORDER BY table_name")).rows.map(row => row.table_name);
            const migrations = api('listSiteDatabaseMigrations', { branch: name });
            const verifiedResults = name === branchId && tables.includes('game_runs')
                ? Number((await db.pool.query('SELECT count(*) AS count FROM game_runs WHERE summary IS NOT NULL')).rows[0].count) : 0;
            report.checks.push({ branch: name, tables, migrations, verifiedResults });
            if (name === 'production' && tables.length) throw new Error('Produkcja została zmieniona.');
        } finally { await db.pool.end(); }
    }
    writeFileSync('.netlify/clean-test-report.json', JSON.stringify(report, null, 2));
    console.log(JSON.stringify(report, null, 2));
} else if (process.argv.includes('--test-cloud')) {
    const connection = api('getSiteDatabaseBranch', { branch_id: 'codex-clean-farmwars-20261125' });
    const db = getDatabase({ connectionString: connection.connection_string });
    const { transaction } = await import('../netlify/server/database.mjs');
    const { createHandler } = await import('../netlify/functions/api.mjs');
    const { lossReplay } = await import('../tests/replay-fixtures.mjs');
    const assert = await import('node:assert/strict');
    const handler = createHandler({ transact: work => transaction(work, db) });
    async function request(action, body, session = {}) {
        const response = await handler(new Request(`https://isolated-test.invalid/api/ranking?action=${action}`, {
            method: body === undefined ? 'GET' : 'POST', headers: { ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
                ...(session.cookie ? { Cookie: session.cookie, 'X-CSRF-Token': session.csrf } : {}) }, body: body === undefined ? undefined : JSON.stringify(body)
        }), { ip: 'isolated-cloud-test' });
        return { status: response.status, body: await response.json(), cookie: response.headers.get('set-cookie')?.split(';')[0] };
    }
    try {
        const sessions = await Promise.all([request('session', {}), request('session', {})]);
        for (const item of sessions) assert.equal(item.status, 200);
        const [a, b] = sessions.map(item => ({ cookie: item.cookie, csrf: item.body.csrf }));
        const start = Date.now();
        const input = { clientRunId: 'cloud-' + start, gameSpeed: 3 };
        const runs = await Promise.all([request('start', input, a), request('start', input, a)]);
        assert.equal(runs[0].status, 200);
        assert.deepEqual(runs[0].body, runs[1].body);
        const run = runs[0].body;
        const fixture = lossReplay(run.seed);
        const { setTimeout } = await import('node:timers/promises');
        console.log('Chmurowy PostgreSQL: sesje i równoczesny start OK. Oczekiwanie na legalny czas partii.');
        await setTimeout(Math.max(0, fixture.replay.endMs + 1500 - (Date.now() - start)));
        const result = { runId: run.runId, nickname: 'Test chmury', replay: fixture.replay };
        const saved = await Promise.all([request('result', result, a), request('result', result, a)]);
        assert.deepEqual(saved.map(item => item.status), [200, 200], JSON.stringify(saved.map(item => item.body)));
        const history = await request('history', undefined, a);
        assert.equal(history.body.results.length, 1);
        assert.equal(history.body.results[0].totalScore, fixture.summary.totalScore);
        assert.equal((await request('history', undefined, b)).body.results.length, 0);
        assert.equal((await request('result', result, b)).status, 404);
        console.log('PASS: chmurowy PostgreSQL, transakcje, blokady, retry, wynik, historia i izolacja sesji.');
    } finally { await db.pool.end(); }
} else if (process.argv.includes('--migrate-test')) {
    const deploy = api('listSiteDeploys', { per_page: 100 }).find(item => item.branch === 'codex-clean-farmwars-20261125' && item.context !== 'production');
    if (!deploy) throw new Error('Nie znaleziono wdrożenia testowego.');
    if (deploy.site_id !== siteId || deploy.branch !== 'codex-clean-farmwars-20261125' || deploy.context === 'production') throw new Error('To nie jest odizolowane wdrożenie testowe.');
    const response = api('runSiteDatabaseMigrations', { deploy_id: deploy.id, body: { dry_run: false } });
    console.log('Test migration result:', JSON.stringify(response));
} else if (process.argv.includes('--deploy-status')) {
    const deploys = api('listSiteDeploys', { per_page: 5 });
    console.log(JSON.stringify(deploys.map(({ id, branch, state, context, deploy_ssl_url, error_message, created_at }) =>
        ({ id, branch, state, context, deploy_ssl_url, error_message, created_at })), null, 2));
} else if (process.argv.includes('--prepare-test')) {
    const branchId = 'codex-clean-farmwars-20261125';
    const production = api('getSiteDatabaseBranch', { branch_id: 'production', role: 'netlifydb_readonly' });
    const db = getDatabase({ connectionString: production.connection_string });
    try {
        const { rows } = await db.pool.query("SELECT current_database() AS database, count(*)::int AS tables FROM information_schema.tables WHERE table_schema='public'");
        console.log('Production read-only check:', rows[0]);
        if (rows[0].tables !== 0) throw new Error('Produkcja nie jest pusta; przerwano przygotowanie.');
    } finally { await db.pool.end(); }
    const created = api('createSiteDatabaseBranch', { body: { branch_id: branchId } });
    if (!created.connection_string) throw new Error('Nie otrzymano osobnej gałęzi.');
    const report = { siteId, branchId, productionTablesBefore: 0, productionUnchanged: true };
    writeFileSync('.netlify/clean-test-report.json', JSON.stringify(report, null, 2));
    console.log('Test database branch ready:', branchId);
} else if (process.argv.includes('--audit')) {
    const raw = api('listSiteDatabaseBranches');
    const branches = Array.isArray(raw) ? raw : raw.branches;
    if (!Array.isArray(branches)) throw new Error('Nieznany format listy gałęzi.');
    const report = [];
    for (const branch of branches) {
        const name = branch.branch_id;
        const migrations = api('listSiteDatabaseMigrations', { branch: name });
        report.push({ branch: name, deployId: branch.deploy_id, migrations });
    }
    writeFileSync('.netlify/migration-audit.json', JSON.stringify(report, null, 2));
    console.log(JSON.stringify(report, null, 2));
}
