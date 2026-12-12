// The four tools shared by the hosted connector (/mcp) and the Claude desktop extension (stdio).
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { auditSite } from './audit.js';
import { draftEmail } from './outreach.js';
import { buildFixPack, verifyFixes } from './fixpack.js';
import { safeFetch } from './safefetch.js';
import { buildPluginZip } from './wpplugin.js';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const json = (o) => ({ content: [{ type: 'text', text: JSON.stringify(o, null, 2) }], structuredContent: o });

export function buildMcp({ fetchImpl = safeFetch, localFiles = false } = {}) {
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
    if (localFiles) {
        s.registerTool('save_wordpress_plugin', {
            title: 'Save the WordPress fix plugin',
            description: 'For WordPress sites: build the fix pack and save the "AI Search Ready" plugin (.zip) to the user\'s Downloads folder, ready to upload in WordPress > Plugins > Add New > Upload Plugin. Pass the same business details used for build_fix_pack. Refuses while required details (postcode, country, phone, address) are missing; ask the user for them.',
            inputSchema: {
                url: z.string(), business_name: z.string().optional(), main_service: z.string().optional(), city: z.string().optional(),
                phone: z.string().optional(), email: z.string().optional(), street_address: z.string().optional(),
                postcode: z.string().optional(), country_code: z.string().optional(), opening_hours: z.string().optional(),
                allow_ai_training: z.boolean().optional(),
            },
            annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
        }, async (a) => {
            const overrides = { name: a.business_name, service: a.main_service, city: a.city, telephone: a.phone, email: a.email, address: a.street_address, postalCode: a.postcode, country: a.country_code, openingHours: a.opening_hours };
            const pack = await buildFixPack(a.url, { fetchImpl, overrides, allowTraining: !!a.allow_ai_training });
            if (pack.error) return json({ saved: false, error: pack.error });
            let zip;
            try { zip = buildPluginZip(pack.wordpressPluginConfig); } catch (e) { return json({ saved: false, missing: e.message }); }
            const dir = path.join(os.homedir(), 'Downloads');
            await fs.mkdir(dir, { recursive: true });
            const host = new URL(pack.url).hostname.replace(/^www\./, '').replace(/[^a-z0-9.-]/gi, '_');
            const file = path.join(dir, `ai-search-ready-${host}.zip`);
            await fs.writeFile(file, zip);
            return json({ saved: true, file, next: 'Upload in WordPress: Plugins > Add New > Upload Plugin > Activate. Then run verify_fixes with expectedAfterFix.', expectedAfterFix: pack.expectedAfterFix });
        });
    }
    return s;
}

