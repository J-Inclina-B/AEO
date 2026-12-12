// Drafts a short, honest first-touch email from audit findings.
// Only states what the audit actually found. Never invents results or guarantees.

import { PLAIN } from './report.js';

const HOOK = {
    ai_search_blocked: 'your website is set to block ChatGPT, Claude or Perplexity from reading it, so they can\'t recommend you when someone asks for a business like yours',
    content_needs_js: 'AI assistants like ChatGPT see an almost blank page when they visit your site, because the text only loads through scripts',
    noindex: 'your homepage is telling Google not to list it',
    no_https: 'your site doesn\'t show the secure padlock, so browsers warn visitors',
    no_viewport: 'your site isn\'t set up for phones, where most local searches happen',
    no_structured_data: 'your site is missing the business "ID card" (schema) that Google and AI assistants read to learn your hours, location and services',
    missing_meta_description: 'Google has no description to show under your link, so it guesses one',
    no_sitemap: 'there\'s no sitemap to help Google and AI tools find all your pages',
    slow_response: 'your homepage is slow to load',
};
const HOOK_ORDER = Object.keys(HOOK);

/** How worth pitching a site is: urgent fixable problems, but not dead sites. 0-100. */
export function opportunityScore(r) {
    if (!r.reachable) return 0;
    const w = { critical: 30, high: 15, medium: 6, low: 1, info: 0 };
    return Math.min(100, (r.issues || []).reduce((s, i) => s + w[i.severity], 0));
}

export function draftEmail(r, { businessName, contactName, senderName = '[Your name]', senderBusiness = '', reportLink = '[link to report]', city = '' } = {}) {
    const host = new URL(r.url).hostname.replace(/^www\./, '');
    const name = businessName || host;
    const codes = (r.issues || []).map((i) => i.code);
    const hooks = HOOK_ORDER.filter((c) => codes.includes(c)).slice(0, 2).map((c) => HOOK[c]);
    if (hooks.length === 0) return null; // nothing compelling to say: don't email
    const greet = contactName ? `Hi ${contactName},` : 'Hi there,';
    const where = city ? ` in ${city}` : '';
    const subject = codes.includes('ai_search_blocked') || codes.includes('content_needs_js')
        ? `ChatGPT can't see ${name}'s website`
        : `Quick fix for ${name}'s website`;
    const findings = hooks.length === 2 ? `${hooks[0]}, and ${hooks[1]}` : hooks[0];
    const body = `${greet}

I ran a free check on ${host} while looking at local businesses${where}, and noticed that ${findings}.

More people now ask ChatGPT and Google's AI for recommendations, and those tools can only suggest businesses whose sites they can read. These are usually quick fixes.

Here's the one-page report (no sign-up needed): ${reportLink}

If it's useful, I can fix these for a flat fee, usually within a few days. Happy to answer questions either way.

${senderName}${senderBusiness ? `\n${senderBusiness}` : ''}

P.S. If you'd rather not hear from me again, just reply "no thanks" and I won't follow up.`;
    return { subject, body, topIssues: hooks.length, plain: (r.issues || []).slice(0, 3).map((i) => PLAIN[i.code] || i.message) };
}
