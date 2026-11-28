CREATE TABLE IF NOT EXISTS game_verifications (
    run_id TEXT NOT NULL REFERENCES game_runs(id) ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK(kind IN ('input','state')),
    digest TEXT NOT NULL,
    revision INTEGER NOT NULL DEFAULT 0,
    payload TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    PRIMARY KEY (run_id,kind)
);
