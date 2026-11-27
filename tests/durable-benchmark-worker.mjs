// WYŁĄCZNIE lokalny test. Ten plik nie jest punktem wejścia żadnego deploya.
import { DurableObject } from 'cloudflare:workers';
import { runtime } from '../server/generated/performance-runtime.mjs';
import { replayResult } from '../server/engine.mjs';

export class EngineProbe extends DurableObject {
    async fetch(request) {
        // Potwierdzenie rzeczywistego backendu SQLite lokalnego namespace.
        const sqlite = this.ctx.storage.sql.exec('SELECT 1 AS ready').toArray()[0].ready;
        const scenario = new URL(request.url).searchParams.get('case');
        if (scenario === 'replay') {
            const { run, replay } = await request.json();
            return Response.json({ sqlite, summary: replayResult(run, replay) });
        }
        const state = runtime();
        if (scenario === 'stress') {
            state.stress();
            state.advance(500);
            const saved = state.snapshot();
            const restored = runtime();
            restored.restore(saved);
            const next = saved.score.activeTimeMs + 10 / 3.3;
            state.advance(next);
            restored.advance(next);
            const a = state.snapshot();
            const b = restored.snapshot();
            return Response.json({ sqlite, ...state.size(), checkpointBytes: new TextEncoder().encode(JSON.stringify(saved)).length,
                equal: JSON.stringify(a.state) === JSON.stringify(b.state) && a.randomState === b.randomState &&
                    JSON.stringify(a.timers) === JSON.stringify(b.timers) && JSON.stringify(a.score.points) === JSON.stringify(b.score.points) });
        }
        if (scenario === 'history') {
            state.longHistory();
            const saved = state.snapshot();
            const restored = runtime();
            restored.restore(JSON.parse(JSON.stringify(saved)));
            return Response.json({ sqlite, entries: restored.snapshot().score.speedHistory.length,
                checkpointBytes: new TextEncoder().encode(JSON.stringify(restored.snapshot())).length });
        }
        if (scenario === 'quiet-1h' || scenario === 'quiet-24h') {
            state.quiet();
            state.advance((scenario === 'quiet-1h' ? 1 : 24) * 3600000);
            return Response.json({ sqlite, ...state.size(), activeTimeMs: state.snapshot().score.activeTimeMs });
        }
        return new Response('Unknown scenario', { status: 404 });
    }
}

export default { fetch(request, env) { return env.PROBE.get(env.PROBE.idFromName('local-only')).fetch(request); } };
