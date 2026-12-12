#!/usr/bin/env node
// Prospecting kit: audit a list of local business websites, write a client
// report per site, and rank prospects with a drafted first email.
//
// Usage: node src/cli.js leads.csv [outDir] [--sender "Name"] [--business "Your Co"] [--report-base https://you.com/r/]
// leads.csv columns (header row; only "website" is required):
//   website, business_name, contact_name, email, city

import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { auditSite } from './audit.js';
import { renderReport } from './report.js';
import { draftEmail, opportunityScore } from './outreach.js';

export function parseCsv(text) {
    const rows = [];
    let row = [], field = '', q = false;
    for (let i = 0; i < text.length; i++) {
        const c = text[i];
        if (q) {
            if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
            else if (c === '"') q = false;
            else field += c;
        } else if (c === '"') q = true;
        else if (c === ',') { row.push(field); field = ''; }
        else if (c === '\n' || c === '\r') {
            if (c === '\r' && text[i + 1] === '\n') i++;
            row.push(field); field = '';
            if (row.some((f) => f.trim())) rows.push(row);
            row = [];
        } else field += c;
    }
    row.push(field);
    if (row.some((f) => f.trim())) rows.push(row);
    if (!rows.length) return [];
    const head = rows[0].map((h) => h.trim().toLowerCase().replace(/\s+/g, '_'));
    return rows.slice(1).map((r) => Object.fromEntries(head.map((h, i) => [h, (r[i] ?? '').trim()])));
}

const csvCell = (v) => {
    const s = String(v ?? '');
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

function args(argv) {
    const out = { positional: [] };
    for (let i = 0; i < argv.length; i++) {
        if (argv[i].startsWith('--')) out[argv[i].slice(2)] = argv[++i];
        else out.positional.push(argv[i]);
    }
    return out;
}

export async function run(argv, { fetchImpl = fetch, log = console.log } = {}) {
    const a = args(argv);
    const [input, outDir = 'prospects-out'] = a.positional;
    if (!input) throw new Error('Usage: node src/cli.js leads.csv [outDir] [--sender "Name"] [--business "Your Co"] [--report-base URL] [--concurrency 5]');
    const leads = parseCsv(await fs.readFile(input, 'utf8')).filter((l) => l.website);
    await fs.mkdir(path.join(outDir, 'reports'), { recursive: true });

    const results = [];
    const queue = leads.map((l, i) => ({ l, i }));
    const worker = async () => {
        while (queue.length) {
            const { l, i } = queue.shift();
            const r = await auditSite(l.website, { fetchImpl }).catch((e) => ({ url: l.website, reachable: false, error: e.message, issues: [], score: 0, grade: 'F' }));
            results[i] = { lead: l, r };
            log(`${String(i + 1).padStart(3)}/${leads.length}  ${r.grade ?? 'F'} ${String(r.score ?? 0).padStart(3)}  ${l.website}`);
        }
    };
    await Promise.all(Array.from({ length: Number(a.concurrency) || 5 }, worker));

    const rows = [];
    for (const { lead, r } of results) {
        let host;
        try { host = new URL(r.url.startsWith('http') ? r.url : `https://${r.url}`).hostname.replace(/^www\./, ''); } catch { host = lead.website; }
        const file = `${host.replace(/[^a-z0-9.-]/gi, '_')}.html`;
        if (r.reachable) {
            await fs.writeFile(path.join(outDir, 'reports', file), renderReport(r, { businessName: lead.business_name, senderName: a.sender, senderContact: a.business }));
        }
        const reportLink = a['report-base'] ? a['report-base'].replace(/\/?$/, '/') + file : '[link to report]';
        const opp = opportunityScore(r);
        // Only pitch sites with at least one serious problem (or several medium ones).
        const email = r.reachable && opp >= 12 ? draftEmail(r, { businessName: lead.business_name, contactName: lead.contact_name, city: lead.city, senderName: a.sender, senderBusiness: a.business, reportLink }) : null;
        rows.push({
            opportunity: opp,
            business_name: lead.business_name || host,
            website: lead.website,
            email: lead.email || '',
            contact_name: lead.contact_name || '',
            grade: r.grade,
            score: r.score,
            top_issue: r.issues?.[0]?.message || r.error || '',
            report_file: r.reachable ? `reports/${file}` : '',
            email_subject: email?.subject || '',
            email_body: email?.body || '',
            status: !r.reachable ? 'skip: site down' : email ? 'ready to review' : 'skip: nothing urgent',
        });
    }
    rows.sort((x, y) => y.opportunity - x.opportunity);
    const cols = Object.keys(rows[0] || { opportunity: 0 });
    await fs.writeFile(path.join(outDir, 'prospects.csv'), [cols.join(','), ...rows.map((r) => cols.map((c) => csvCell(r[c])).join(','))].join('\n') + '\n');
    await fs.writeFile(path.join(outDir, 'results.json'), JSON.stringify(results.map((x) => x.r), null, 2));
    const ready = rows.filter((r) => r.status === 'ready to review').length;
    log(`\nDone: ${rows.length} sites audited, ${ready} worth pitching. See ${path.join(outDir, 'prospects.csv')}`);
    return rows;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
    run(process.argv.slice(2)).catch((e) => { console.error(e.message); process.exit(1); });
}
