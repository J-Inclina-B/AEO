import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { parseCsv, run } from '../src/cli.js';
import { draftEmail, opportunityScore } from '../src/outreach.js';
import { renderReport } from '../src/report.js';

const bad = { url: 'https://joes.test/', reachable: true, grade: 'D', score: 45, auditedAt: '2026-12-12T00:00:00Z',
    aiReadiness: { blockedAiBots: ['OAI-SearchBot'], contentVisibleWithoutJs: true, llmsTxtFound: false, sitemapFound: false },
    structuredData: { types: [] },
    issues: [{ severity: 'critical', code: 'ai_search_blocked', message: 'blocked <script>', fix: 'x' }, { severity: 'medium', code: 'no_structured_data', message: 'm', fix: 'y' }] };

test('csv parser handles quotes, commas and CRLF', () => {
    const rows = parseCsv('Website,Business Name\r\n"a.com","Joe, ""The"" Plumber"\r\nb.com,\r\n');
    assert.deepEqual(rows, [{ website: 'a.com', business_name: 'Joe, "The" Plumber' }, { website: 'b.com', business_name: '' }]);
});

test('email names only real findings and has opt-out', () => {
    const e = draftEmail(bad, { businessName: "Joe's Plumbing", contactName: 'Joe' });
    assert.match(e.subject, /ChatGPT can't see Joe's Plumbing/);
    assert.match(e.body, /block ChatGPT/);
    assert.match(e.body, /schema/);
    assert.match(e.body, /no thanks/);
    assert.equal(draftEmail({ ...bad, issues: [{ severity: 'low', code: 'no_lang' }] }), null);
});

test('opportunity ranks urgent problems higher; dead sites zero', () => {
    assert.ok(opportunityScore(bad) > opportunityScore({ reachable: true, issues: [{ severity: 'low' }] }));
    assert.equal(opportunityScore({ reachable: false }), 0);
});

test('report escapes HTML and is plain-English', () => {
    const html = renderReport(bad, { businessName: "Joe's" });
    assert.ok(!html.includes('<script>'));
    assert.match(html, /ChatGPT can read your site/);
    assert.match(html, /can't|cannot recommend/);
});

test('cli end to end with fake sites', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'kit-'));
    await fs.writeFile(path.join(dir, 'leads.csv'), 'website,business_name,email\njoes.test,Joe\'s,joe@joes.test\ndown.test,Down Co,\n');
    const fetchImpl = async (url) => {
        if (url.includes('down.test')) throw new Error('ENOTFOUND');
        const p = new URL(url).pathname;
        const body = p === '/robots.txt' ? 'User-agent: PerplexityBot\nDisallow: /' : '<html><head><title>Joe</title></head><body><h1>Joe</h1></body></html>';
        const r = new Response(body, { status: p === '/' || p === '/robots.txt' ? 200 : 404, headers: { 'content-type': p === '/robots.txt' ? 'text/plain' : 'text/html' } });
        Object.defineProperty(r, 'url', { value: url });
        return r;
    };
    const rows = await run([path.join(dir, 'leads.csv'), path.join(dir, 'out'), '--sender', 'Sam'], { fetchImpl, log: () => {} });
    assert.equal(rows[0].business_name, "Joe's");
    assert.equal(rows[0].status, 'ready to review');
    assert.equal(rows[1].status, 'skip: site down');
    const csv = await fs.readFile(path.join(dir, 'out', 'prospects.csv'), 'utf8');
    assert.match(csv, /^opportunity,business_name/);
    await fs.access(path.join(dir, 'out', 'reports', 'joes.test.html'));
});
