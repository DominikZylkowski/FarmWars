// PGlite używany przez netlify dev ma jedną sesję SQL. Functions uruchamia
// równoległe procesy, więc lokalnie trzeba serializować całe transakcje.
// Prawdziwy PostgreSQL w chmurze sam zarządza blokadami i nie używa tego pliku.
import { open, unlink, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { setTimeout } from 'node:timers/promises';

export async function lockLocalDatabase(connectionString) {
    const name = createHash('sha256').update(connectionString).digest('hex');
    const filename = join(tmpdir(), `farmwars-local-${name}.lock`);
    const started = Date.now();
    while (Date.now() - started < 10000) {
        try {
            const file = await open(filename, 'wx', 0o600);
            return async () => { await file.close(); await unlink(filename); };
        } catch (error) {
            if (error.code !== 'EEXIST') throw error;
            // Po awarii procesu SQL kończy połączenie; usuń tylko starą blokadę.
            const info = await stat(filename).catch(() => null);
            if (info && Date.now() - info.mtimeMs > 30000) await unlink(filename).catch(() => {});
            await setTimeout(15);
        }
    }
    throw new Error('Local database busy');
}
