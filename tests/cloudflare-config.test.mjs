import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { deploymentConfig } from '../scripts/cloudflare-config.mjs';

const template = readFileSync('wrangler.jsonc', 'utf8');
const id = '1234567890abcdef1234567890abcdef';

test('wdrożenie odrzuca szablon, brak ID i adres bazy bez ujawniania wartości', () => {
    for (const invalid of [undefined, '', '00000000000000000000000000000000', 'not-an-id', 'postgres://secret:password@example.test/db']) {
        assert.throws(() => deploymentConfig(template, invalid), error => {
            assert.match(error.message, /Brak prawdziwego ID Hyperdrive/);
            assert.doesNotMatch(error.message, /secret:password/);
            return true;
        });
    }
});

test('wdrożenie podmienia tylko ID bindingu HYPERDRIVE i zachowuje konfigurację', () => {
    const input = template.replace('"name": "farmwars",', '"name": "farmwars", "other_id": "00000000000000000000000000000000",');
    const output = deploymentConfig(input, ` ${id.toUpperCase()} `);
    assert.match(output, new RegExp(`"id": "${id}"`));
    assert.match(output, /"other_id": "00000000000000000000000000000000"/);
    assert.equal(output.replace(id, '00000000000000000000000000000000'), input);
    assert.throws(() => deploymentConfig('{}', id), /Nie znaleziono/);
});
