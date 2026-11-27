// Adaptacja wyłącznie dialektu zapytań wspólnego API. Brak połączeń do Netlify/PG.
export function createD1Access(env) {
    return async work => {
        if (!env.DB?.prepare) throw new Error('Missing D1 binding DB');
        // Nowa sesja od primary dla każdej operacji API, także po restarcie DO.
        const binding = env.DB.withSession('first-primary');
        const database = {
            async query(sql, params = []) {
                const statement = sql.replace(/\$(\d+)/g, '?$1').replace(/\s+FOR UPDATE\s*$/i, '');
                const values = params.map(value => value instanceof Date ? value.toISOString() :
                    value !== null && typeof value === 'object' ? JSON.stringify(value) : value);
                const result = await binding.prepare(statement).bind(...values).all();
                if (!result.success) throw new Error('D1 operation failed');
                return { rows: (result.results || []).map(row => typeof row.summary === 'string'
                    ? { ...row, summary: JSON.parse(row.summary) } : row), rowCount: result.meta?.changes || 0 };
            }
        };
        // D1 auto-commit: każda zmiana jest atomowym SQL. Unikalny start, liczniki
        // i CAS wyniku nie wymagają wielozapytaniowej transakcji ani blokady w DO.
        // Nie obiecujemy rollbacku JS; zużyte limity pozostają zużyte po błędzie.
        return work(database);
    };
}
