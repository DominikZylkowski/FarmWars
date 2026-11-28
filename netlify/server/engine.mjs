// Serwer odtwarza te same reguły co przeglądarka; nie ufa punktom klienta.
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createHash, randomUUID } from 'node:crypto';

const files = ['config.js', 'runtime.js', 'score.js', 'game_model.js', 'war_logic.js'];
const source = files.map(file => readFileSync(resolve('js', file), 'utf8').replace(/\r\n/g, '\n')).join('\n');
export const rulesVersion = createHash('sha256').update(source).digest('hex');
export { ApiError, replayResult, validateReplay } from '../../server/engine.mjs';
export function createEngine(seed, gameSpeed = 1, runId = 'server-run', mapId = 'normal', gameMode = 'standard') {
    const context = vm.createContext({ crypto: { randomUUID }, window: { localStorage: { getItem: () => null } } });
    vm.runInContext(source, context, { timeout: 2000 });
    context.initial = { seed, gameSpeed, runId, mapId, gameMode };
    vm.runInContext(`initializeGameModel(initial.seed, 0, { gameSpeed: initial.gameSpeed, mapId: initial.mapId, gameMode: initial.gameMode });
        gameState.gameStarted = true;
        startScore(initial.runId);
        setSimulationPaused(false, 0);`, context);
    return { context, run: (code, timeout = 8000) => vm.runInContext(code, context, { timeout }) };
}

