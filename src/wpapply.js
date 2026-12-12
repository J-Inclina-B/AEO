// Optional auto-apply for WordPress sites that have the AI Search Ready plugin.
// Two steps, always: preview() shows exactly what will change; apply() only runs
// when the caller passes approved: true, then re-audits to verify.
import { verifyFixes, findPlaceholders } from './fixpack.js';

function authHeader(username, appPassword) {
    return 'Basic ' + Buffer.from(`${username}:${String(appPassword).replace(/\s+/g, '')}`).toString('base64');
}

async function wp(siteUrl, path, { username, appPassword, method = 'GET', body, fetchImpl = fetch }) {
    const base = new URL(siteUrl).origin;
    const res = await fetchImpl(`${base}/wp-json${path}`, {
        method,
        headers: { authorization: authHeader(username, appPassword), 'content-type': 'application/json', accept: 'application/json' },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(20000),
    });
    const text = await res.text();
    let json; try { json = JSON.parse(text); } catch { json = null; }
    if (!res.ok) {
        const msg = json?.message || `HTTP ${res.status}`;
        if (res.status === 404) throw new Error('The AI Search Ready plugin isn\'t installed or active on this site. Upload the plugin zip first.');
        if (res.status === 401 || res.status === 403) throw new Error(`WordPress refused the login (${msg}). Use an administrator username and an application password from Users > Profile > Application Passwords.`);
        throw new Error(`WordPress error: ${msg}`);
    }
    return json;
}

function diff(current, next) {
    const changes = [];
    for (const k of ['allow_ai_search', 'allow_ai_training', 'meta_description', 'llms_txt', 'schema']) {
        if (next[k] === undefined || next[k] === null) continue;
        const a = JSON.stringify(current?.[k] ?? null);
        const b = JSON.stringify(next[k]);
        if (a !== b) changes.push({ setting: k, from: current?.[k] ?? null, to: next[k] });
    }
    return changes;
}

export async function previewWordPress({ siteUrl, username, appPassword, config, fetchImpl }) {
    const current = await wp(siteUrl, '/ai-search-ready/v1/config', { username, appPassword, fetchImpl });
    const left = findPlaceholders(config.schema || {});
    return { changes: diff(current, config), blocked: left.length ? `Fill in these first: ${left.join(', ')}` : null };
}

export async function applyWordPress({ siteUrl, username, appPassword, config, approved, expectedCodes = [], fetchImpl }) {
    if (approved !== true) throw new Error('Not applied: approval is required. Review the preview, then confirm.');
    const left = findPlaceholders(config.schema || {});
    if (left.length) throw new Error(`Not applied: fill in ${left.join(', ')} first.`);
    const payload = Object.fromEntries(Object.entries(config).filter(([, v]) => v !== null && v !== undefined));
    const saved = await wp(siteUrl, '/ai-search-ready/v1/config', { username, appPassword, method: 'POST', body: payload, fetchImpl });
    const verify = await verifyFixes(siteUrl, expectedCodes, { fetchImpl });
    return { saved, verify };
}
