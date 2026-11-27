-- Nowa baza farmwars D1. Nie importuje, nie usuwa i nie zmienia bazy Netlify.
CREATE TABLE IF NOT EXISTS game_sessions (
    id TEXT PRIMARY KEY CHECK(length(id)=32),
    token_hash TEXT NOT NULL UNIQUE CHECK(length(token_hash)=64),
    csrf TEXT NOT NULL CHECK(length(csrf)=64),
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    expires_at TEXT NOT NULL CHECK(expires_at>created_at)
);
CREATE TABLE IF NOT EXISTS game_runs (
    id TEXT PRIMARY KEY CHECK(length(id)=32),
    session_id TEXT NOT NULL REFERENCES game_sessions(id),
    client_run_id TEXT NOT NULL CHECK(length(client_run_id) BETWEEN 1 AND 80),
    seed INTEGER NOT NULL CHECK(seed BETWEEN 1 AND 4294967295),
    initial_speed REAL NOT NULL CHECK(initial_speed IN (0.75,1,1.25,1.5,1.75,2,2.25,2.5,2.75,3)),
    rules_version TEXT NOT NULL CHECK(length(rules_version)=64),
    created_at TEXT NOT NULL,
    map_id TEXT NOT NULL DEFAULT 'normal' CHECK(map_id IN ('normal','large','veryLarge','huge','gigantic')),
    finished_at TEXT,
    nickname TEXT CHECK(nickname IS NULL OR length(nickname) BETWEEN 3 AND 20),
    summary TEXT,
    result_hash TEXT,
    UNIQUE(session_id,client_run_id),
    CHECK(finished_at IS NULL OR finished_at>=created_at),
    CHECK((summary IS NULL AND nickname IS NULL AND finished_at IS NULL AND result_hash IS NULL)
        OR (summary IS NOT NULL AND nickname IS NOT NULL AND finished_at IS NOT NULL AND result_hash IS NOT NULL
            AND length(result_hash)=64 AND json_valid(summary)
            AND json_extract(summary,'$.status') IS NOT NULL
            AND json_extract(summary,'$.status') IN ('won','lost')
            AND json_type(summary,'$.totalScore') IS NOT NULL
            AND json_type(summary,'$.totalScore') IN ('integer','real')
            AND json_extract(summary,'$.totalScore') BETWEEN 0 AND 9007199254740991))
);
CREATE INDEX IF NOT EXISTS idx_runs_session_history ON game_runs(session_id,finished_at DESC,id DESC) WHERE summary IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_runs_session_map_history ON game_runs(session_id,map_id,finished_at DESC,id DESC) WHERE summary IS NOT NULL;
CREATE TABLE IF NOT EXISTS api_rate_limits (
    bucket TEXT PRIMARY KEY CHECK(length(bucket)=64),
    window_start INTEGER NOT NULL,
    requests INTEGER NOT NULL CHECK(requests>0)
);
CREATE INDEX IF NOT EXISTS idx_limits_window ON api_rate_limits(window_start);
