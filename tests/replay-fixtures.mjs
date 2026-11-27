import { createEngine } from '../netlify/server/engine.mjs';

export function lossReplay(seed, speed = 3) {
    const engine = createEngine(seed, speed);
    const summary = JSON.parse(engine.run('advanceGameTo(600000); JSON.stringify(getScoreSummary())'));
    if (summary.status !== 'lost') throw new Error('Fixture did not finish');
    return { replay: { events: [], endMs: summary.activeTimeSeconds * 1000 }, summary };
}
