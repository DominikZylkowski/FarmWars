import test from 'node:test';
import assert from 'node:assert/strict';
import { validateContact, sendContact, contactConfig } from '../server/contact.mjs';
import { createHandler } from '../server/api.mjs';

const input = { category: 'opinion', message: 'Bardzo podoba mi się ta gra.', email: '', website: '', token: 'valid-token' };
const env = { RESEND_API_KEY: 'secret-mail', CONTACT_FROM: 'test@example.com', TURNSTILE_SECRET_KEY: 'secret-captcha', TURNSTILE_SITE_KEY: 'public' };
test('kontakt: anonimowa opinia i zgłoszenie błędu bez ocen liczbowych', () => {
    assert.equal(validateContact(input).email, '');
    assert.equal(validateContact({ ...input, category: 'bug' }).category, 'bug');
    assert.equal(validateContact({ ...input, category: 'suggestion' }).category, 'suggestion');
    assert.deepEqual(contactConfig({}), { enabled: false, siteKey: null });
    assert.deepEqual(contactConfig(env), { enabled: true, siteKey: 'public' });
});
test('kontakt: walidacja i próby obchodzenia filtra', () => {
    for (const message of ['k.u.r.w.a ale gra', 'K U R W A ale gra', 'kuuurwa ale gra', 'kürw4 ale gra', 'pierdolona gra', 'what a fucking game',
        'jesteś idiotą', 'co za d.e.b.i.l', 'ty kr3tynie', 'ty głupcze jeden', 'jesteś imbecylem', 'you are an asshole']) {
        assert.throws(() => validateContact({ ...input, message }), /wulgaryzmy/);
    }
    for (const changes of [{ message: 'krótka' }, { message: 'a'.repeat(2001) }, { website: 'bot' }, { token: '' }, { email: 'bad\r\n@example.com' }, { category: 'stars' }, { attachments: ['file'] }]) {
        assert.throws(() => validateContact({ ...input, ...changes }));
    }
});
test('kontakt: stały odbiorca, plain text i opcjonalne reply_to', async () => {
    const calls = [];
    const fetcher = async (url, options) => {
        calls.push({ url, body: JSON.parse(options.body) });
        return Response.json(calls.length === 1 ? { success: true, hostname: 'game.test', action: 'contact' } : { id: 'mail-id' });
    };
    assert.deepEqual(await sendContact({ ...input, email: 'player@example.com' }, { env, ip: '127.0.0.1', hostname: 'game.test', fetcher }), { sent: true });
    assert.deepEqual(calls[1].body.to, ['farmwars.support@gmail.com']);
    assert.equal(calls[1].body.subject, 'FarmWars — Opinia');
    assert.equal(calls[1].body.reply_to, 'player@example.com');
    assert.equal(calls[1].body.text, input.message);
    assert.equal(calls[1].body.html, undefined);
});
test('kontakt: brak konfiguracji, fałszywa captcha i awaria poczty blokują wysyłkę', async () => {
    await assert.rejects(sendContact(input, { env: {} }), /niedostępny/);
    for (const result of [{ success: false }, { success: true, hostname: 'evil.test', action: 'contact' }, { success: true, hostname: 'game.test', action: 'other' }]) {
        let count = 0;
        await assert.rejects(sendContact(input, { env, hostname: 'game.test', fetcher: async () => { count++; return Response.json(result); } }), /antyspamowe/);
        assert.equal(count, 1);
    }
    await assert.rejects(sendContact(input, { env, hostname: 'game.test', fetcher: async url => url.includes('siteverify')
        ? Response.json({ success: true, hostname: 'game.test', action: 'contact' }) : new Response('', { status: 500 }) }), /Nie udało/);
});
test('kontakt API: CSRF, origin, limit współdzielony i sekrety', async () => {
    const counters = new Map();
    let mails = 0;
    const handler = createHandler({ env, clock: () => 1800000000000, transact: async work => work({ query: async (sql, params) => {
        if (sql.includes('INSERT INTO api_rate_limits')) {
            const count = (counters.get(params[0]) || 0) + 1;
            counters.set(params[0], count);
            return { rows: [{ requests: count }] };
        }
        if (sql.includes('SELECT id,csrf')) return { rows: [{ id: 'session', csrf: 'b'.repeat(64) }] };
        throw new Error('Unexpected SQL');
    } }), fetcher: async url => {
        if (url.includes('siteverify')) return Response.json({ success: true, hostname: 'game.test', action: 'contact' });
        mails++;
        return Response.json({ id: 'mail' });
    } });
    const request = (csrf = 'b'.repeat(64), origin = 'https://game.test') => new Request('https://game.test/api/ranking?action=contact', {
        method: 'POST', headers: { 'Content-Type': 'application/json', origin, cookie: 'FarmWarsSession=' + 'a'.repeat(64), 'x-csrf-token': csrf }, body: JSON.stringify(input)
    });
    assert.equal((await handler(request('', 'https://evil.test'), { ip: '1' })).status, 403);
    assert.equal((await handler(request(''), { ip: '2' })).status, 403);
    counters.clear();
    assert.equal((await handler(request(), { ip: '1' })).status, 200);
    assert.equal((await handler(request(), { ip: '1' })).status, 429);
    assert.equal(mails, 1);
    const config = await handler(new Request('https://game.test/api/ranking?action=contact-config'));
    assert.deepEqual(await config.json(), { enabled: true, siteKey: 'public' });
});
