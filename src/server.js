// Web app + Claude/ChatGPT connector (MCP) for the AI search audit and fix pack.
//   npm run web          -> http://localhost:8787  (paste a URL, get audit + fix pack)
//   MCP endpoint         -> http://localhost:8787/mcp (needs a public https URL for Claude/ChatGPT)
// Nothing here ever sends email. Drafts are returned for the user to edit and send themselves.
import express from 'express';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { z } from 'zod';
import { auditSite } from './audit.js';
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

const json = (o) => ({ content: [{ type: 'text', text: JSON.stringify(o, null, 2) }], structuredContent: o });

export function buildMcp({ fetchImpl = safeFetch } = {}) {
    const s = new McpServer({ name: 'ai-search-audit', version: '1.0.0' });
    const ro = { readOnlyHint: true, openWorldHint: true };

    s.registerTool('audit_website', {
        title: 'Audit a website for AI search',
        description: 'Check a website (just pass its URL or domain) for AI-search readiness and SEO basics: whether ChatGPT, Claude and Perplexity can read it, schema, llms.txt, sitemap, title, description, mobile, speed. Returns a 0-100 score, grade and ranked issues. Explain results in plain English.',
        inputSchema: { url: z.string().describe('Website URL or domain, e.g. joesplumbing.co.uk') },
        annotations: ro,
    }, async ({ url }) => {
        const r = await auditSite(url, { fetchImpl });
        return json(r);
    });

    s.registerTool('build_fix_pack', {
        title: 'Build the fix pack',
        description: 'Generate ready-to-apply fixes for a website: corrected robots.txt, LocalBusiness schema filled from the site, llms.txt, title/description/H1 options, platform-specific steps (WordPress, Wix, Squarespace, Shopify, Webflow), and a checklist. Facts found on the site are labelled by source; anything in [brackets] must be confirmed with the user before use. When polishing the copy, keep it factual: never invent awards, years in business, reviews or prices. Offer the user the WordPress plugin option at the web app if the site is WordPress.',
        inputSchema: {
            url: z.string(),
            business_name: z.string().optional(), main_service: z.string().optional(), city: z.string().optional(),
            phone: z.string().optional(), email: z.string().optional(), street_address: z.string().optional(),
            postcode: z.string().optional(), country_code: z.string().optional().describe('GB, US, IE, AU...'),
            opening_hours: z.string().optional().describe('schema.org format, e.g. "Mo-Fr 08:00-18:00, Sa 09:00-13:00"'),
            allow_ai_training: z.boolean().optional().describe('Also unblock AI training bots. Default false: only search bots are unblocked.'),
        },
        annotations: ro,
    }, async (a) => {
        const overrides = { name: a.business_name, service: a.main_service, city: a.city, telephone: a.phone, email: a.email, address: a.street_address, postalCode: a.postcode, country: a.country_code, openingHours: a.opening_hours };
        return json(await buildFixPack(a.url, { fetchImpl, overrides, allowTraining: !!a.allow_ai_training }));
    });

    s.registerTool('draft_outreach_email', {
        title: 'Draft an outreach email (not sent)',
        description: 'Draft a short first email to a business about real problems found on its website. This tool NEVER sends anything. Show the draft to the user, let them edit it, and only send if they explicitly ask and approve the final text.',
        inputSchema: {
            url: z.string(), business_name: z.string().optional(), contact_name: z.string().optional(),
            sender_name: z.string().optional(), sender_business_and_address: z.string().optional().describe('Required in UK/US cold email: your business name and postal address'),
            city: z.string().optional(),
        },
        annotations: ro,
    }, async (a) => {
        const r = await auditSite(a.url, { fetchImpl });
        if (!r.reachable) return json({ sent: false, error: r.error });
        const d = draftEmail(r, { businessName: a.business_name, contactName: a.contact_name, senderName: a.sender_name, senderBusiness: a.sender_business_and_address, city: a.city });
        return json(d ? { ...d, sent: false, note: 'Draft only. Not sent.' } : { sent: false, note: 'Nothing urgent found, so no pitch is suggested.' });
    });

    s.registerTool('verify_fixes', {
        title: 'Re-audit to verify fixes',
        description: 'Re-run the audit after fixes are applied and report which expected issues are now fixed and which still fail.',
        inputSchema: { url: z.string(), expected_fixed: z.array(z.string()).optional().describe('Issue codes the fix pack expected to fix (expectedAfterFix)') },
        annotations: ro,
    }, async ({ url, expected_fixed }) => {
        const v = await verifyFixes(url, expected_fixed || [], { fetchImpl });
        return json({ ...v, audit: undefined, issues: v.audit.issues });
    });
    return s;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
    const port = Number(process.env.PORT) || 8787;
    createApp().listen(port, () => console.log(`AI Search Audit running: http://localhost:${port}  (connector: /mcp)`));
}
