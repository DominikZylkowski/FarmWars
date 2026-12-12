import { chromium } from 'playwright-core';
import { createServer } from 'node:http';
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { resolve, sep, extname } from 'node:path';
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import { replayResult, rulesVersion } from '../server/engine.mjs';
import codec from '../js/replay_codec.js';
const { simulateBalance } = createRequire(import.meta.url)('./balance-simulation.cjs');
const fixture = simulateBalance(1, { strategy: 'mixed', captureReplay: true });
const root = resolve('dist');
const server = createServer((request, response) => {
    const path = new URL(request.url, 'http://localhost').pathname;
    const file = resolve(root, '.' + decodeURIComponent(path === '/' ? '/index.html' : path));
    if (!file.startsWith(root + sep)) { response.writeHead(404).end(); return; }
    try {
        response.setHeader('Content-Type', ({ '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css',
            '.png': 'image/png', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.ico': 'image/x-icon' })[extname(file)] || 'application/octet-stream');
        response.end(readFileSync(file));
    } catch { response.writeHead(404).end(); }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const executablePath = process.env.FARMWARS_BROWSER_PATH || [
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
].find(existsSync);
let browser;
const errors = [], rows = [];
mkdirSync('reports/verification-audit', { recursive: true });
try {
    browser = await chromium.launch({ executablePath, headless: true });
    for (const width of [844, 1920]) {
        const page = await browser.newPage({ viewport: { width, height: width === 844 ? 390 : 1080 } });
        page.on('pageerror', error => errors.push(error.message));
        await page.addInitScript(() => {
            window.verificationClock = 137.255;
            Object.defineProperty(performance, 'now', { value: () => window.verificationClock });
        });
        let attempts = 0, summary;
        await page.route('**/api/ranking?*', async route => {
            const action = new URL(route.request().url()).searchParams.get('action');
            let body = {};
            if (action === 'session') body = { csrf: 'test-csrf' };
            else if (action === 'start') body = { seed: 1, gameSpeed: 1, runId: 'a'.repeat(32), rulesVersion };
            else if (action === 'history' || action === 'leaderboard') body = { results: summary ? [{ ...summary,
                playerId: 'browser-qa', nickname: 'Browser QA', validationLevel: 'replay_verified' }] : [], nextOffset: null };
            else if (action === 'result') {
                const input = route.request().postDataJSON();
                if (++attempts === 1) {
                    await route.fulfill({ status: 503, json: { code: 'VERIFIER_UNAVAILABLE', error: 'Test awarii tymczasowej' } });
                    return;
                }
                summary = replayResult({ seed: 1, initial_speed: 1, client_run_id: 'balance', rules_version: rulesVersion,
                    created_at: new Date(Date.now() - 86400000) }, codec.unpack(input.replay));
                body = { saved: true };
            }
            await route.fulfill({ status: 200, json: body });
        });
        await page.goto(`http://127.0.0.1:${server.address().port}/`);
        await page.evaluate(async () => { await handleStartButton(); finishTutorial(); });
        const result = await page.evaluate(fixture => {
            for (const { at, ...action } of fixture.replay.events) {
                window.verificationClock = 137.255 + at;
                if (!handlePlayerAction(action)) throw new Error('Rejected browser action: ' + JSON.stringify(action));
            }
            window.verificationClock = 137.255 + fixture.replay.endMs + 1;
            advanceGameTo(performance.now()); renderGameState();
            return { status: scoreState.status, score: scoreState.totalScore, projectileLimit: gameState.geometry.projectileLimit };
        }, fixture);
        assert.equal(result.status, 'won');
        assert.equal(result.projectileLimit, 1000);
        await page.locator('#endScreen input').fill('Browser QA');
        await page.locator('#endScreen form button[type="submit"]').click();
        await page.waitForFunction(() => localStorage.getItem('farmwarsGameV2') === '');
        assert.equal(attempts, 2);
        assert.equal(summary.totalScore, result.score);
        await page.getByRole('button', { name: 'OTWÓRZ RANKING', exact: true }).click();
        await page.getByText('Browser QA', { exact: true }).waitFor();
        const displayedScore = await page.locator('#rankingDialog tbody tr').filter({ hasText: 'Browser QA' }).locator('td').nth(2).innerText();
        assert.equal(Number(displayedScore.replace(/[^0-9]/g, '')), result.score);
        await page.getByRole('button', { name: 'ZAMKNIJ', exact: true }).click();
        await page.getByRole('button', { name: 'OTWÓRZ RANKING', exact: true }).click();
        await page.getByText('Browser QA', { exact: true }).waitFor();
        await page.screenshot({ path: `reports/verification-audit/browser-${width}.png` });
        rows.push({ width, ...result, serverScore: summary.totalScore, attempts, rankingAfterSave: 'passed', rankingReopen: 'passed' });
        await page.close();
    }
    assert.deepEqual(errors, []);
    writeFileSync('reports/verification-audit/browser.json', JSON.stringify({ measuredAt: new Date().toISOString(),
        browser: browser.version(), methodology: 'Isolated headless Chromium, actual frontend and form, controlled monotonic clock, legal VM actions, native replay server; HTTP 503 injected once. Database covered separately by D1 HTTP tests.', errors, rows }, null, 2) + '\n');
    console.log(JSON.stringify(rows));
} finally {
    if (browser) await browser.close();
    await new Promise(resolve => server.close(resolve));
}
