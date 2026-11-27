import { readFileSync, writeFileSync } from 'node:fs';

const id = process.env.CLOUDFLARE_PROTOTYPE_HYPERDRIVE_ID;
if (!id || !/^[a-f0-9]{32}$/.test(id) || /^0+$/.test(id)) {
    throw new Error('Ustaw CLOUDFLARE_PROTOTYPE_HYPERDRIVE_ID izolowanej bazy QA, nigdy produkcji.');
}
const config = JSON.parse(readFileSync('wrangler.prototype.jsonc', 'utf8'));
if (config.name !== 'farmwars-do-prototype' || config.routes) throw new Error('Prototyp nie może używać nazwy ani tras produkcji.');
config.hyperdrive[0].id = id;
writeFileSync('wrangler.prototype.deploy.jsonc', JSON.stringify(config, null, 4) + '\n');
