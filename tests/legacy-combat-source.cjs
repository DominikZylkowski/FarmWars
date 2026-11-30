const fs = require('node:fs');
const vm = require('node:vm');
const archived = fs.readFileSync('server/legacy/pre-combat-update.mjs', 'utf8');
const legacySource = archived.slice(archived.indexOf('// ------------------------- Konfiguracja gry'),
    archived.indexOf('    if (enemySpeedIncreasePerRound !== undefined)'))
    .replace('if (++verificationSteps % 1024 === 0 && Date.now() > verificationDeadline)', 'if (false)');
function createLegacyEngine(seed, gameSpeed = 1, runId = 'legacy', mapId = 'normal') {
    const context = vm.createContext({ window: { localStorage: { getItem: () => null } }, verificationSteps: 0, verificationDeadline: Infinity });
    vm.runInContext(legacySource, context);
    vm.runInContext(`initializeGameModel(${seed},0,{gameSpeed:${gameSpeed},mapId:'${mapId}'});gameState.gameStarted=true;startScore('${runId}');setSimulationPaused(false,0);`, context);
    return { run: code => vm.runInContext(code, context) };
}
module.exports = { legacySource, createLegacyEngine };
