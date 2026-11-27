-- Jedyna migracja początkowa: istniejąca produkcja i wszystkie zdalne gałęzie
-- zostały sprawdzone przed jej przygotowaniem; nie miały zastosowanych migracji.
CREATE TABLE game_sessions (
    id CHAR(32) COLLATE "C" PRIMARY KEY,
    token_hash CHAR(64) COLLATE "C" NOT NULL UNIQUE,
    csrf CHAR(64) COLLATE "C" NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    expires_at TIMESTAMPTZ NOT NULL CHECK (expires_at > created_at)
);

CREATE TABLE game_runs (
    id CHAR(32) COLLATE "C" PRIMARY KEY,
    session_id CHAR(32) COLLATE "C" NOT NULL REFERENCES game_sessions(id),
    client_run_id VARCHAR(80) COLLATE "C" NOT NULL,
    seed BIGINT NOT NULL CHECK (seed BETWEEN 1 AND 4294967295),
    initial_speed NUMERIC(3,2) NOT NULL CHECK (initial_speed IN (0.75,1,1.25,1.5,1.75,2,2.25,2.5,2.75,3)),
    rules_version CHAR(64) COLLATE "C" NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    finished_at TIMESTAMPTZ,
    nickname VARCHAR(20) COLLATE "C",
    summary JSONB,
    result_hash CHAR(64) COLLATE "C",
    UNIQUE (session_id, client_run_id),
    CHECK (nickname IS NULL OR CHAR_LENGTH(nickname) BETWEEN 3 AND 20),
    CHECK (finished_at IS NULL OR finished_at >= created_at),
    CHECK ((summary IS NULL AND nickname IS NULL AND finished_at IS NULL AND result_hash IS NULL)
        OR (summary IS NOT NULL AND nickname IS NOT NULL AND finished_at IS NOT NULL AND result_hash IS NOT NULL
            AND summary->>'status' IN ('won','lost') AND (summary->>'totalScore')::numeric BETWEEN 0 AND 9007199254740991))
);
CREATE INDEX idx_runs_session_history ON game_runs(session_id,finished_at DESC,id DESC) WHERE summary IS NOT NULL;

CREATE TABLE api_rate_limits (
    bucket CHAR(64) COLLATE "C" PRIMARY KEY,
    window_start BIGINT NOT NULL,
    requests INTEGER NOT NULL CHECK (requests > 0)
);
