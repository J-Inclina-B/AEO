// Web app + Claude/ChatGPT connector (MCP) for the AI search audit and fix pack.
//   npm run web          -> http://localhost:8787  (paste a URL, get audit + fix pack)
//   MCP endpoint         -> http://localhost:8787/mcp (needs a public https URL for Claude/ChatGPT)
// Nothing here ever sends email. Drafts are returned for the user to edit and send themselves.
import express from 'express';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { auditSite } from './audit.js';
import { buildMcp } from './mcp.js';
import { renderReport } from './report.js';
import { draftEmail } from './outreach.js';
import { buildFixPack, verifyFixes } from './fixpack.js';
import { buildPluginZip } from './wpplugin.js';
import { previewWordPress, applyWordPress } from './wpapply.js';
import { safeFetch } from './safefetch.js';

const here = path.dirname(fileURLToPath(import.meta.url));

export function createApp({ fetchImpl = safeFetch, allowWpApply = process.env.ALLOW_WP_APPLY !== '0' } = {}) {
    const app = express();
    app.use(express.json({ limit: '1mb' }));
    app.use(express.static(path.join(here, '..', 'public')));

    const wrap = (fn) => async (req, res) => {
        try { await fn(req, res); } catch (e) { res.status(400).json({ error: e.message }); }
    };

    app.post('/api/audit', wrap(async (req, res) => {
        const r = await auditSite(req.body.url, { fetchImpl });
        res.json({ ...r, reportHtml: r.reachable ? renderReport(r, { businessName: req.body.businessName }) : null });
    }));
    app.post('/api/fixpack', wrap(async (req, res) => {
        res.json(await buildFixPack(req.body.url, { fetchImpl, overrides: req.body.overrides || {}, allowTraining: !!req.body.allowTraining }));
    }));
    app.post('/api/email', wrap(async (req, res) => {
        const r = await auditSite(req.body.url, { fetchImpl });
        if (!r.reachable) throw new Error(`Couldn't load the site: ${r.error}`);
        const d = draftEmail(r, req.body);
        res.json(d ? { ...d, sent: false } : { subject: '', body: '', sent: false, note: 'Nothing urgent found on this site, so no pitch is suggested.' });
    }));
    app.post('/api/verify', wrap(async (req, res) => {
        const v = await verifyFixes(req.body.url, req.body.expected || [], { fetchImpl });
        res.json({ ...v, audit: undefined });
    }));
    app.post('/api/wp/plugin', wrap(async (req, res) => {
        const zip = buildPluginZip(req.body.config || {});
        res.set({ 'content-type': 'application/zip', 'content-disposition': 'attachment; filename="ai-search-ready.zip"' }).send(zip);
    }));
    app.post('/api/wp/preview', wrap(async (req, res) => {
        if (!allowWpApply) throw new Error('WordPress auto-apply is turned off on this server.');
        res.json(await previewWordPress({ ...req.body, fetchImpl }));
    }));
    app.post('/api/wp/apply', wrap(async (req, res) => {
        if (!allowWpApply) throw new Error('WordPress auto-apply is turned off on this server.');
        const out = await applyWordPress({ ...req.body, fetchImpl });
        res.json({ saved: out.saved, verify: { ...out.verify, audit: undefined } });
    }));

    // ---- MCP connector (stateless) ----
    app.post('/mcp', async (req, res) => {
        const server = buildMcp({ fetchImpl });
        const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
        res.on('close', () => { transport.close(); server.close(); });
        try {
            await server.connect(transport);
            await transport.handleRequest(req, res, req.body);
        } catch (e) {
            if (!res.headersSent) res.status(500).json({ jsonrpc: '2.0', error: { code: -32603, message: 'Internal error' }, id: null });
        }
    });
    const no = (_q, res) => res.status(405).set('Allow', 'POST').json({ jsonrpc: '2.0', error: { code: -32000, message: 'Method not allowed' }, id: null });
    app.get('/mcp', no);
    app.delete('/mcp', no);
    app.get('/healthz', (_q, res) => res.json({ ok: true }));
    return app;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
    const port = Number(process.env.PORT) || 8787;
    createApp().listen(port, () => console.log(`AI Search Audit running: http://localhost:${port}  (connector: /mcp)`));
}
