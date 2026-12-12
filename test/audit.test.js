import { test } from 'node:test';
import assert from 'node:assert/strict';
import { auditSite, normalizeUrl } from '../src/audit.js';

function fakeFetch(files) {
    return async (url) => {
        const path = new URL(url).pathname;
        const f = files[path];
        if (!f) return new Response('<html>Not found</html>', { status: 404, headers: { 'content-type': 'text/html' } });
        const r = new Response(f.body, { status: 200, headers: { 'content-type': f.type } });
        Object.defineProperty(r, 'url', { value: url });
        return r;
    };
}
const words = Array(200).fill('word').join(' ');
const goodHtml = `<!doctype html><html lang="en"><head><title>Acme Plumbing in Austin | Fast Repairs</title>
<meta name="description" content="Licensed Austin plumbers for leaks, water heaters and drains. Same-day service and upfront prices.">
<meta name="viewport" content="width=device-width"><link rel="canonical" href="https://acme.test/">
<meta property="og:title" content="Acme"><script type="application/ld+json">{"@context":"https://schema.org","@type":"Plumber","name":"Acme"}</script>
</head><body><h1>Austin plumbers</h1><img src="a.jpg" alt="van"><p>${words}</p></body></html>`;

test('normalizeUrl adds https', () => {
    assert.equal(normalizeUrl('example.com'), 'https://example.com/');
});

test('good site scores A', async () => {
    const r = await auditSite('https://acme.test', { fetchImpl: fakeFetch({
        '/': { body: goodHtml, type: 'text/html' },
        '/robots.txt': { body: 'User-agent: *\nAllow: /\nSitemap: https://acme.test/sitemap.xml', type: 'text/plain' },
        '/llms.txt': { body: '# Acme\n> Plumbers', type: 'text/plain' },
        '/sitemap.xml': { body: '<urlset></urlset>', type: 'application/xml' },
    }) });
    assert.equal(r.grade, 'A', JSON.stringify(r.issues));
    assert.deepEqual(r.structuredData.types, ['Plumber']);
    assert.equal(r.aiReadiness.llmsTxtFound, true);
});

test('blocked AI search bots and JS-only page are flagged', async () => {
    const r = await auditSite('https://bad.test', { fetchImpl: fakeFetch({
        '/': { body: '<html><head></head><body><div id="root"></div></body></html>', type: 'text/html' },
        '/robots.txt': { body: 'User-agent: OAI-SearchBot\nDisallow: /\nUser-agent: GPTBot\nDisallow: /', type: 'text/plain' },
    }) });
    const codes = r.issues.map((i) => i.code);
    assert.ok(codes.includes('ai_search_blocked'));
    assert.ok(codes.includes('ai_training_blocked'));
    assert.ok(codes.includes('content_needs_js'));
    assert.ok(codes.includes('no_llms_txt'));
    assert.ok(r.score < 40);
});

test('HTML soft-404 for llms.txt is not counted', async () => {
    const r = await auditSite('https://soft.test', { fetchImpl: async (url) => {
        const res = new Response(goodHtml, { status: 200, headers: { 'content-type': 'text/html' } });
        Object.defineProperty(res, 'url', { value: url });
        return res;
    } });
    assert.equal(r.aiReadiness.llmsTxtFound, false);
    assert.equal(r.aiReadiness.robotsTxtFound, false);
});

test('unreachable site', async () => {
    const r = await auditSite('https://down.test', { fetchImpl: async () => { throw new Error('ENOTFOUND'); } });
    assert.equal(r.reachable, false);
    assert.equal(r.grade, 'F');
});
