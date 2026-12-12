import { ApiError } from './engine.mjs';

export function contactConfig(env) {
    const enabled = Boolean(env.RESEND_API_KEY && env.CONTACT_FROM && env.TURNSTILE_SECRET_KEY && env.TURNSTILE_SITE_KEY);
    return { enabled, siteKey: enabled ? env.TURNSTILE_SITE_KEY : null };
}

export function validateContact(input) {
    if (!input || Object.keys(input).some(key => !['category', 'message', 'email', 'website', 'token'].includes(key)) ||
        !['bug', 'opinion', 'suggestion'].includes(input.category) || typeof input.message !== 'string' ||
        typeof input.email !== 'string' || typeof input.website !== 'string' || input.website ||
        typeof input.token !== 'string' || !input.token || input.token.length > 2048) {
        throw new ApiError(400, 'Sprawdź formularz i potwierdź zabezpieczenie antyspamowe.');
    }
    const message = input.message.trim();
    const email = input.email.trim();
    if (message.length < 10 || message.length > 2000) throw new ApiError(400, 'Wiadomość musi mieć od 10 do 2000 znaków.');
    if (email && (email.length > 254 || !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email))) throw new ApiError(400, 'Podaj poprawny adres e-mail lub pozostaw pole puste.');
    if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u202a-\u202e\u2066-\u2069]/u.test(message)) throw new ApiError(400, 'Wiadomość zawiera niedozwolone znaki.');
    // Normalizacja obejmuje diakrytykę, rozdzielanie liter i popularne zamienniki.
    const normalize = value => value.toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '').replace(/ł/g, 'l')
        .replace(/[013457@$!]/g, char => ({ 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't', '@': 'a', '$': 's', '!': 'i' })[char])
        .replace(/[^a-z]/g, '').replace(/([a-z])\1+/g, '$1');
    const prohibited = [
        'kurw', 'kurew', 'kvrw', 'chuj', 'huj', 'chvj', 'pierdol', 'pierd', 'pizd', 'jeb',
        'sukinsyn', 'sukin', 'suka', 'suki', 'cipka', 'cipa', 'dupa', 'dupie', 'dupek',
        'skurw', 'skurew', 'kutas', 'fiut', 'szmata', 'szmato', 'szmaty', 'gown',
        'debil', 'idiot', 'kretyn', 'imbecyl', 'pajac', 'frajer', 'tuman', 'matoł',
        'dureń', 'durni', 'głupek', 'głupc', 'głupol', 'śmieciu', 'śmieciem', 'ścierw',
        'fuck', 'shit', 'bitch', 'asshole', 'bastard', 'dickhead', 'cunt', 'moron',
        'retard', 'nigger', 'nigga', 'faggot', 'spedal', 'pedał', 'ciota', 'cioto'
    ];
    const content = normalize(message + ' ' + email.split('@')[0]);
    if (prohibited.some(word => content.includes(normalize(word)))) throw new ApiError(400, 'Usuń wulgaryzmy i wyzwiska z wiadomości lub adresu e-mail.');
    return { category: input.category, message, email };
}

export async function sendContact(input, { env, ip, hostname, fetcher = fetch }) {
    if (!contactConfig(env).enabled) throw new ApiError(503, 'Formularz kontaktowy jest chwilowo niedostępny. Spróbuj później.');
    const data = validateContact(input);
    try {
        const verification = await fetcher('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(10000),
            body: JSON.stringify({ secret: env.TURNSTILE_SECRET_KEY, response: input.token, remoteip: ip })
        });
        const result = await verification.json();
        if (!verification.ok || !result.success || result.hostname !== hostname || result.action !== 'contact') {
            throw new ApiError(400, 'Potwierdź ponownie zabezpieczenie antyspamowe.');
        }
        const response = await fetcher('https://api.resend.com/emails', {
            method: 'POST', signal: AbortSignal.timeout(10000),
            headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({ from: env.CONTACT_FROM, to: ['farmwars.support@gmail.com'],
                subject: { bug: 'FarmWars — Błąd', opinion: 'FarmWars — Opinia', suggestion: 'FarmWars — Propozycja zmiany' }[data.category],
                ...(data.email ? { reply_to: data.email } : {}), text: data.message })
        });
        if (!response.ok || !(await response.json()).id) throw new Error('Mail service unavailable');
        return { sent: true };
    } catch (error) {
        if (error instanceof ApiError) throw error;
        throw new ApiError(503, 'Nie udało się wysłać wiadomości. Spróbuj ponownie później.');
    }
}
