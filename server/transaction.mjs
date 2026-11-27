// Jedna semantyka transakcji dla sterowników obu hostingów.
export async function withTransaction(client, work) {
    await client.query('BEGIN');
    try {
        await client.query("SET LOCAL TIME ZONE 'UTC'");
        await client.query("SET LOCAL statement_timeout = '8000ms'");
        await client.query("SET LOCAL lock_timeout = '3000ms'");
        const result = await work(client);
        await client.query('COMMIT');
        return result;
    } catch (error) {
        await client.query('ROLLBACK').catch(() => {});
        throw error;
    }
}
