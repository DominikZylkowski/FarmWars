import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';

// Wymagamy jawnego, lokalnego połączenia; wrangler dev nigdy nie używa produkcji.
const args = process.argv.slice(2);
const configAt = args.indexOf('--config');
const configPath = configAt >= 0 ? args[configAt + 1] : 'wrangler.jsonc';
const config = readFileSync(configPath, 'utf8');
const usesD1 = /"d1_databases"\s*:/.test(config);
const localOnly = /"main"\s*:\s*"cloudflare\/free-worker.mjs"/.test(config);
// Free nie korzysta z SQL. Lokalny binding nadal wymaga poprawnego URL.
const connection = process.env.FARMWARS_LOCAL_DATABASE_URL ||
    (localOnly ? 'postgres://local:local@127.0.0.1:5432/unused' : null);
if (!usesD1 && (!connection || !['localhost', '127.0.0.1', '[::1]'].includes(new URL(connection).hostname))) {
    throw new Error('Ustaw FARMWARS_LOCAL_DATABASE_URL lokalnej bazy z zastosowanym schematem FarmWars.');
}
const localUrl = usesD1 ? null : new URL(connection);
// Emulator Netlify nie wymaga hasła; walidator lokalnego Hyperdrive go wymaga.
if (localUrl && !localUrl.password) localUrl.password = 'local-development';
const child = spawn(process.execPath, ['node_modules/wrangler/bin/wrangler.js', 'dev', '--local',
    ...(!usesD1 ? ['--var', 'FARMWARS_LOCAL_DATABASE_EMULATOR:true'] : []), ...args], {
    stdio: 'inherit',
    env: { ...process.env, ...(!usesD1 ? { CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE: localUrl.href } : {}) }
});
process.on('SIGINT', () => child.kill('SIGTERM'));
process.on('SIGTERM', () => child.kill('SIGTERM'));
child.on('exit', code => { process.exitCode = code || 0; });
