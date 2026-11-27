import { readFileSync, writeFileSync } from 'node:fs';

// Identyfikator zasobu nie jest hasłem. Sekret połączenia pozostaje w Hyperdrive.
const id = process.env.CLOUDFLARE_HYPERDRIVE_ID;
if (!id || !/^[a-f0-9]{32}$/.test(id) || /^0+$/.test(id)) {
    throw new Error('Ustaw CLOUDFLARE_HYPERDRIVE_ID istniejącej konfiguracji Hyperdrive.');
}
const config = readFileSync('wrangler.jsonc', 'utf8').replace('00000000000000000000000000000000', id);
writeFileSync('wrangler.deploy.jsonc', config);
