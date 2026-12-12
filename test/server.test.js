import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { createApp } from '../src/server.js';

const fetchImpl = async (url) => {
    const p = new URL(url).pathname;
    const body = p === '/' ? '<html><head><title>Joe</title></head><body><h1>Plumbers in Leeds</h1></body></html>' : p === '/robots.txt' ? 'User-agent: PerplexityBot\nDisallow: /' : null;
    const r = new Response(body ?? 'nf', { status: body ? 200 : 404, headers: { 'content-type': p === '/robots.txt' ? 'text/plain' : 'text/html' } });
    Object.defineProperty(r, 'url', { value: url }); return r;
};

test('web API and MCP connector', async (t) => {
    const server = createApp({ fetchImpl }).listen(0);
    t.after(() => server.close());
    const base = `http://127.0.0.1:${server.address().port}`;
    const post = (p, b) => fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) }).then((r) => r.json());

    const a = await post('/api/audit', { url: 'joe.test' });
    assert.equal(a.reachable, true);
    assert.match(a.reportHtml, /Website check/);
    const e = await post('/api/email', { url: 'joe.test', businessName: 'Joe' });
    assert.equal(e.sent, false);
    assert.match(e.body, /no thanks/);
    const page = await (await fetch(base + '/')).text();
    assert.match(page, /Nothing is ever sent from here/);

    const client = new Client({ name: 't', version: '1' });
    await client.connect(new StreamableHTTPClientTransport(new URL(base + '/mcp')));
    const tools = (await client.listTools()).tools.map((x) => x.name).sort();
    assert.deepEqual(tools, ['audit_website', 'build_fix_pack', 'draft_outreach_email', 'verify_fixes']);
    const r = await client.callTool({ name: 'audit_website', arguments: { url: 'joe.test' } });
    assert.ok(r.structuredContent.issues.some((i) => i.code === 'ai_search_blocked'));
    const d = await client.callTool({ name: 'draft_outreach_email', arguments: { url: 'joe.test' } });
    assert.equal(d.structuredContent.sent, false);
    const fp = await client.callTool({ name: 'build_fix_pack', arguments: { url: 'joe.test', postcode: 'LS1 6BW' } });
    assert.ok(fp.structuredContent.files['robots.txt']);
    await client.close();
});
