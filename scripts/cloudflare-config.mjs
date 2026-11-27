import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

// Identyfikator zasobu nie jest hasłem. Sekret połączenia pozostaje w Hyperdrive.
export function deploymentConfig(template, value) {
    if (/"d1_databases"\s*:/.test(template)) {
        const config = JSON.parse(template);
        const database = config.d1_databases.find(entry => entry.binding === 'DB');
        if (!database) throw new Error('Brak bindingu DB dla D1.');
        const raw = value ?? database.database_id;
        const id = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
        if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id) || /^0+(?:-0+)*$/.test(id)) {
            throw new Error('Nieprawidłowy identyfikator D1 farmwars.');
        }
        database.database_id = id;
        return JSON.stringify(config, null, 4) + '\n';
    }
    const id = typeof value === 'string' ? value.trim().toLowerCase() : '';
    if (!/^[a-f0-9]{32}$/.test(id) || /^0+$/.test(id)) {
        throw new Error('Brak prawdziwego ID Hyperdrive. Same zera to szablon, nie zasób Cloudflare. ' +
            'Ustaw CLOUDFLARE_HYPERDRIVE_ID w Settings > Build > Build variables and secrets. ' +
            'Deploy command: node scripts/cloudflare-config.mjs && npx wrangler deploy --config wrangler.deploy.jsonc');
    }
    const binding = /("binding"\s*:\s*"HYPERDRIVE"\s*,(?:\s|\/\/[^\r\n]*(?:\r?\n|$))*"id"\s*:\s*")[a-f0-9]{32}(")/i;
    if (!binding.test(template)) throw new Error('Nie znaleziono identyfikatora bindingu HYPERDRIVE w konfiguracji.');
    return template.replace(binding, (_, before, after) => before + id + after);
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
    const template = readFileSync('wrangler.jsonc', 'utf8');
    const config = deploymentConfig(template, /"d1_databases"\s*:/.test(template)
        ? process.env.CLOUDFLARE_D1_DATABASE_ID : process.env.CLOUDFLARE_HYPERDRIVE_ID);
    writeFileSync('wrangler.deploy.jsonc', config);
}
