-- Wyłącznie zmiana addytywna. Dawne partie i wyniki należą do mapy Normalnej.
ALTER TABLE game_runs ADD COLUMN map_id VARCHAR(16) NOT NULL DEFAULT 'normal'
    CHECK (map_id IN ('normal','large','veryLarge','huge','gigantic'));
CREATE INDEX idx_runs_session_map_history ON game_runs(session_id,map_id,finished_at DESC,id DESC)
    WHERE summary IS NOT NULL;
