const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

test('czysty schemat zawiera tylko sesje, partie z wynikami i limity', () => {
    const migrations = fs.readdirSync('netlify/database/migrations');
    assert.deepEqual(migrations, ['0001_initial.sql', '0002_map_sizes.sql', '0003_verifications.sql']);
    const mapMigration = fs.readFileSync('netlify/database/migrations/0002_map_sizes.sql', 'utf8');
    assert.match(mapMigration, /DEFAULT 'normal'/);
    assert.doesNotMatch(mapMigration, /\b(DROP|TRUNCATE|DELETE)\b/);
    const sql = fs.readFileSync('netlify/database/migrations/0001_initial.sql', 'utf8');
    assert.deepEqual([...sql.matchAll(/^CREATE TABLE (\w+)/gm)].map(match => match[1]), ['game_sessions', 'game_runs', 'api_rate_limits']);
    assert.match(sql, /REFERENCES game_sessions\(id\)/);
    assert.match(sql, /UNIQUE \(session_id, client_run_id\)/);
    assert.match(sql, /summary JSONB/);
    assert.doesNotMatch(sql, /\b(DROP|TRUNCATE|ENUM|UNSIGNED)\b/);
});

test('publiczny build nie zawiera backendu, migracji ani kopii', () => {
    const build = fs.readFileSync('build-static.cjs', 'utf8');
    assert.match(build, /\['assets', 'js'\]/);
    const config = fs.readFileSync('netlify.toml', 'utf8');
    assert.doesNotMatch(config, /\.php|\/api\/v1/);
    assert.match(config, /included_files/);
});
