let contactScriptPromise;

function loadContactChallenge() {
    if (window.turnstile) return Promise.resolve();
    if (!contactScriptPromise) contactScriptPromise = new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
        script.async = true;
        script.onload = resolve;
        script.onerror = () => { script.remove(); contactScriptPromise = null; reject(new Error('Nie udało się załadować zabezpieczenia. Otwórz formularz ponownie.')); };
        document.head.appendChild(script);
    });
    return contactScriptPromise;
}

async function contactRequest(action, input, csrf) {
    const response = await fetch('/api/ranking?action=' + action, {
        method: input === undefined ? 'GET' : 'POST', credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', ...(csrf ? { 'X-CSRF-Token': csrf } : {}) },
        ...(input === undefined ? {} : { body: JSON.stringify(input) }), signal: AbortSignal.timeout(30000)
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'Formularz jest chwilowo niedostępny.');
    return data;
}

async function openContactForm() {
    if (document.getElementById('contactDialog')) return;
    const previousFocus = document.activeElement;
    const dialog = document.createElement('dialog');
    dialog.id = 'contactDialog';
    dialog.className = 'contact-dialog';
    dialog.setAttribute('aria-labelledby', 'contactTitle');
    dialog.innerHTML = `
        <form class="contact-form">
            <header class="contact-form__header">
                <span class="contact-form__eyebrow">FARMWARS · POCZTA FARMY</span>
                <h2 id="contactTitle">Twoja wiadomość</h2>
                <p>Pomóż nam rozwijać FarmWars.</p>
            </header>
            <div class="contact-form__fields">
                <div class="contact-form__field">
                    <label for="contactCategory">W jakiej sprawie piszesz?</label>
                    <select id="contactCategory" name="category"><option value="bug">Błąd</option><option value="opinion">Opinia</option><option value="suggestion">Propozycja zmiany</option></select>
                </div>
                <div class="contact-form__field">
                    <label for="contactEmail">E-mail <span>(opcjonalnie)</span></label>
                    <input id="contactEmail" name="email" type="email" maxlength="254" autocomplete="email" placeholder="twoj@email.pl" aria-describedby="contactEmailHint">
                    <small id="contactEmailHint"><strong>Chcesz otrzymać odpowiedź?</strong> Podaj swój e-mail.</small>
                </div>
                <div class="contact-form__field contact-form__field--message">
                    <div class="contact-form__message-heading"><label for="contactMessage">Miejsce na Twoją wiadomość</label><small>10–2000 znaków</small></div>
                    <textarea id="contactMessage" name="message" minlength="10" maxlength="2000" rows="5" required placeholder="Co się wydarzyło? Co warto zmienić? Napisz nam o tym."></textarea>
                </div>
            </div>
            <div class="contact-form__trap" aria-hidden="true"><label>Strona internetowa<input name="website" tabindex="-1" autocomplete="off"></label></div>
            <details class="contact-form__privacy"><summary>Prywatność wiadomości i e-maila</summary><p>Twoja wiadomość trafia wyłącznie do obsługi FarmWars na farmwars.support@gmail.com. Inni gracze nie zobaczą jej treści ani Twojego adresu e-mail. Podanie e-maila jest dobrowolne — potrzebujemy go tylko wtedy, gdy chcesz otrzymać odpowiedź. Bez adresu również możesz wysłać zgłoszenie. Wiadomości i adresy nie są publikowane w grze ani w rankingu. Nie wpisuj haseł ani danych wrażliwych.</p></details>
            <div id="contactChallenge"></div>
            <p id="contactStatus" role="status" aria-live="polite">Ładowanie formularza…</p>
            <div class="contact-form__actions"><button type="submit" disabled>Wyślij wiadomość</button><button type="button" id="closeContact">Zamknij</button></div>
        </form>`;
    document.body.appendChild(dialog);
    const form = dialog.querySelector('form');
    const status = dialog.querySelector('#contactStatus');
    const submit = form.querySelector('[type="submit"]');
    let widget;
    let challengeObserver;
    let challengeSize;
    let token = '';
    let csrf;
    let busy = false;
    dialog.addEventListener('keydown', event => event.stopPropagation());
    dialog.addEventListener('close', () => {
        challengeObserver?.disconnect();
        if (widget !== undefined) window.turnstile?.remove(widget);
        dialog.remove();
        if (previousFocus?.isConnected) previousFocus.focus();
    });
    dialog.querySelector('#closeContact').onclick = () => dialog.close();
    dialog.showModal();
    form.onsubmit = async event => {
        event.preventDefault();
        if (busy || !token || !csrf) return;
        busy = true;
        submit.disabled = true;
        status.textContent = 'Wysyłanie wiadomości…';
        try {
            await contactRequest('contact', { category: form.elements.category.value, message: form.elements.message.value,
                email: form.elements.email.value, website: form.elements.website.value, token }, csrf);
            status.textContent = 'Dziękujemy! Wiadomość została wysłana do obsługi gry.';
            form.reset();
            for (const field of form.querySelectorAll('input, textarea, select')) field.disabled = true;
            challengeObserver?.disconnect();
            if (widget !== undefined) window.turnstile.remove(widget);
            widget = undefined;
        } catch (error) {
            status.textContent = error.message || 'Nie udało się wysłać wiadomości.';
            busy = false;
            token = '';
            if (widget !== undefined) window.turnstile.reset(widget);
        }
    };
    try {
        const config = await contactRequest('contact-config');
        if (!dialog.isConnected) return;
        if (!config.enabled) throw new Error('Formularz kontaktowy jest chwilowo niedostępny. Spróbuj później.');
        const session = await contactRequest('session', {});
        csrf = session.csrf;
        await loadContactChallenge();
        if (!dialog.isConnected) return;
        const renderChallenge = () => {
            if (busy || !dialog.isConnected) return;
            const size = form.clientWidth < 300 ? 'compact' : 'flexible';
            if (size === challengeSize) return;
            challengeSize = size;
            token = '';
            submit.disabled = true;
            if (widget !== undefined) window.turnstile.remove(widget);
            widget = window.turnstile.render(dialog.querySelector('#contactChallenge'), {
                sitekey: config.siteKey, action: 'contact', size, language: 'pl',
                callback: value => { token = value; submit.disabled = busy; },
                'expired-callback': () => { token = ''; submit.disabled = true; },
                'error-callback': () => { token = ''; submit.disabled = true; status.textContent = 'Nie udało się sprawdzić zabezpieczenia. Otwórz formularz ponownie.'; }
            });
        };
        renderChallenge();
        challengeObserver = new ResizeObserver(renderChallenge);
        challengeObserver.observe(form);
        status.textContent = 'Przed wysłaniem potwierdź zabezpieczenie antyspamowe. Prosimy o kulturalną wiadomość.';
    } catch (error) {
        status.textContent = error.message || 'Formularz jest chwilowo niedostępny.';
    }
}

document.getElementById('contactButton')?.addEventListener('click', openContactForm);
