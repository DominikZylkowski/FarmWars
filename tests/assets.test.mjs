import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import vm from 'node:vm';
import { rulesVersion } from '../server/generated/game-runtime.mjs';

test('wszystkie poziomy budynków, skiny i zasoby wskazują istniejące WebP', () => {
    const config = readFileSync('js/config.js', 'utf8');
    const images = JSON.parse(vm.runInNewContext(config + '\nJSON.stringify([Object.values(itemImages), bossMasterImage, quarryLevelImages, treeLevelImages, hedgehogLevelImages, cannonLevelImages, wormSkinImages, bossSkinImages].flat())', { window: {} }));
    for (const path of images) {
        assert.ok(path.endsWith('.webp'), path);
        assert.ok(existsSync(path), path);
    }
    for (const name of readdirSync('assets/images').filter(name => name.endsWith('.webp'))) {
        const bytes = readFileSync('assets/images/' + name);
        assert.equal(bytes.toString('ascii', 0, 4), 'RIFF', name);
        assert.equal(bytes.toString('ascii', 8, 12), 'WEBP', name);
    }
});

test('stare adresy PNG mają przekierowania, rzeczywiste PNG pozostają dostępne', () => {
    const redirects = readFileSync('_redirects', 'utf8');
    for (const name of readdirSync('assets/images').filter(name => name.endsWith('.webp'))) {
        assert.ok(redirects.includes(`/assets/images/${name.slice(0, -5)}.png /assets/images/${name} 301`), name);
    }
    for (const name of ['mainCursor.png', 'farm-clearing.png', 'grass_texture.png']) assert.ok(existsSync('assets/images/' + name));
    const html = readFileSync('index.html', 'utf8');
    for (const [, path] of html.matchAll(/src="\.\/(assets\/images\/[^"\s]+)"/g)) assert.ok(existsSync(path), path);
});

test('WebP nie zmienia wersji reguł gry względem tych samych źródeł z PNG', () => {
    const source = ['config.js', 'runtime.js', 'score.js', 'game_model.js', 'war_logic.js']
        .map(file => readFileSync('js/' + file, 'utf8').replace(/\r\n/g, '\n')).join('\n');
    const pngSource = source.replace(/\.webp(?=['"`])/g, '.png');
    assert.equal(rulesVersion, createHash('sha256').update(pngSource).digest('hex'));
});
