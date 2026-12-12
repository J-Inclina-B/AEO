// Plain-English, one-page HTML report for a business owner.

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

// Owner-friendly wording for each issue code: why it costs them customers.
export const PLAIN = {
    unreachable: 'Your website could not be loaded when we checked it.',
    noindex: 'Your homepage tells Google not to list it. Customers searching for you may not find it.',
    ai_search_blocked: 'Your site blocks ChatGPT, Claude or Perplexity from reading it, so they cannot recommend you when people ask for a business like yours.',
    ai_training_blocked: 'Some AI companies are blocked from learning about your business. This is optional, but it can make AI assistants less aware of you.',
    no_https: 'Your site is not fully secure (no padlock). Browsers warn visitors and Google ranks it lower.',
    missing_title: 'Your homepage has no title, which is the headline Google shows in search results.',
    title_length: 'Your search-result headline is too short or gets cut off.',
    missing_meta_description: 'There is no short description under your link in Google, so Google guesses one.',
    meta_description_length: 'The description under your Google link is too short or gets cut off.',
    missing_h1: 'Your homepage has no main heading saying what you do.',
    multiple_h1: 'Your homepage has several main headings, which blurs what the page is about.',
    no_viewport: 'Your site is not set up for phones, where most local customers search.',
    no_canonical: 'Search engines may see duplicate copies of your homepage.',
    no_lang: 'Your site does not say what language it is in.',
    no_open_graph: 'Links to your site look plain when shared on Facebook, WhatsApp or text.',
    images_missing_alt: 'Some images have no description, which helps Google, AI tools and visually impaired visitors.',
    no_structured_data: 'Your site lacks the business "ID card" (schema) that Google and AI assistants read to learn your name, hours, location and services.',
    invalid_json_ld: 'Your business "ID card" (schema) is broken, so Google and AI tools ignore it.',
    content_needs_js: 'Most of your text only appears after scripts run. AI assistants and some crawlers see an almost blank page.',
    no_llms_txt: 'There is no llms.txt, a short summary file that newer AI assistants look for.',
    no_sitemap: 'There is no sitemap, the list of pages that helps Google and AI tools find everything.',
    no_robots_txt: 'There is no robots.txt file telling crawlers what they may read.',
    slow_response: 'Your homepage loads slowly, and visitors leave slow sites.',
    heavy_html: 'Your homepage code is heavy, which slows it down on phones.',
};

const COLORS = { critical: '#b42318', high: '#c4320a', medium: '#b54708', low: '#475467', info: '#475467' };
const LABEL = { critical: 'Urgent', high: 'High', medium: 'Medium', low: 'Low', info: 'Note' };

export function renderReport(r, { businessName, senderName = '', senderContact = '' } = {}) {
    const name = businessName || new URL(r.url).hostname.replace(/^www\./, '');
    const issues = (r.issues || []).filter((i) => i.severity !== 'info');
    const notes = (r.issues || []).filter((i) => i.severity === 'info');
    const ai = r.aiReadiness || {};
    const aiRows = [
        ['ChatGPT can read your site', ai.blockedAiBots ? !ai.blockedAiBots.some((b) => ['OAI-SearchBot', 'ChatGPT-User'].includes(b)) : null],
        ['Claude can read your site', ai.blockedAiBots ? !ai.blockedAiBots.some((b) => ['Claude-SearchBot', 'Claude-User'].includes(b)) : null],
        ['Perplexity can read your site', ai.blockedAiBots ? !ai.blockedAiBots.includes('PerplexityBot') : null],
        ['Text visible without scripts', ai.contentVisibleWithoutJs],
        ['Business "ID card" (schema)', r.structuredData ? r.structuredData.types.length > 0 : null],
        ['llms.txt summary file', ai.llmsTxtFound],
        ['Sitemap', ai.sitemapFound],
    ];
    const mark = (v) => (v === null || v === undefined ? '<span style="color:#667085">n/a</span>' : v ? '<span style="color:#067647">✔ Yes</span>' : '<span style="color:#b42318">✘ No</span>');
    const date = new Date(r.auditedAt || Date.now()).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });

    return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Website check: ${esc(name)}</title>
<style>
body{font:16px/1.5 -apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#101828;max-width:760px;margin:32px auto;padding:0 20px}
h1{font-size:26px;margin:0 0 4px}h2{font-size:19px;margin:28px 0 10px}.muted{color:#667085}
.score{display:flex;gap:20px;align-items:center;border:1px solid #eaecf0;border-radius:12px;padding:18px 20px;margin:20px 0}
.grade{font-size:44px;font-weight:700;width:72px;height:72px;border-radius:50%;display:flex;align-items:center;justify-content:center;background:#f2f4f7}
table{width:100%;border-collapse:collapse}td{padding:8px 0;border-bottom:1px solid #f2f4f7}
.issue{border-left:4px solid;padding:8px 14px;margin:10px 0;background:#fcfcfd}.sev{font-size:12px;font-weight:600;text-transform:uppercase;letter-spacing:.04em}
footer{margin-top:36px;padding-top:16px;border-top:1px solid #eaecf0;font-size:14px}
@media print{body{margin:0}}
</style></head><body>
<h1>Website check: ${esc(name)}</h1>
<div class="muted">${esc(r.finalUrl || r.url)} · checked ${esc(date)}</div>
<div class="score"><div class="grade">${esc(r.grade)}</div><div><strong>${esc(r.score)}/100</strong> for search and AI-assistant readiness<br>
<span class="muted">${issues.length} thing${issues.length === 1 ? '' : 's'} to fix${issues.filter((i) => ['critical', 'high'].includes(i.severity)).length ? `, ${issues.filter((i) => ['critical', 'high'].includes(i.severity)).length} of them important` : ''}.</span></div></div>
<h2>Can AI assistants find and recommend you?</h2>
<p class="muted">More customers now ask ChatGPT, Claude or Perplexity things like "best plumber near me". These tools can only recommend businesses whose websites they can read.</p>
<table>${aiRows.map(([k, v]) => `<tr><td>${esc(k)}</td><td style="text-align:right">${mark(v)}</td></tr>`).join('')}</table>
<h2>What to fix, most important first</h2>
${issues.length ? issues.map((i) => `<div class="issue" style="border-color:${COLORS[i.severity]}"><div class="sev" style="color:${COLORS[i.severity]}">${LABEL[i.severity]}</div>
<div>${esc(PLAIN[i.code] || i.message)}</div><div class="muted" style="font-size:14px">Technical detail: ${esc(i.message)}</div></div>`).join('') : '<p>No problems found. Nice work.</p>'}
${notes.length ? `<h2>Notes</h2>${notes.map((i) => `<p class="muted">${esc(PLAIN[i.code] || i.message)}</p>`).join('')}` : ''}
<footer>${senderName ? `Prepared by ${esc(senderName)}${senderContact ? ` · ${esc(senderContact)}` : ''}. ` : ''}This check looks at your homepage only and is a snapshot from the date above.</footer>
</body></html>`;
}
