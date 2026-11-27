import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

// Identyfikator zasobu nie jest hasłem. Sekret połączenia pozostaje w Hyperdrive.
export function deploymentConfig(template, value) {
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
    const config = deploymentConfig(readFileSync('wrangler.jsonc', 'utf8'), process.env.CLOUDFLARE_HYPERDRIVE_ID);
    writeFileSync('wrangler.deploy.jsonc', config);
}
