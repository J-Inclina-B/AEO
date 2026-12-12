// Builds a ready-to-apply fix pack from an audit: robots.txt, schema, llms.txt,
// rewritten title/description/H1 options, and platform-specific steps.
import { auditSite } from './audit.js';
import { extractFacts, describePages } from './extract.js';
import { parseRobots, AI_SEARCH_BOTS } from './robots.js';

const SEARCH_BOTS = [...AI_SEARCH_BOTS];

/** "[Street address]"-style placeholders still waiting to be filled in (ignores JSON arrays). */
export function findPlaceholders(value) {
    const text = typeof value === 'string' ? value : JSON.stringify(value ?? '');
    return [...new Set(text.match(/\[[A-Za-z0-9][^\][{}"]*\]/g) || [])];
}
const TRAINING_BOTS = ['GPTBot', 'ClaudeBot', 'Google-Extended', 'Applebot-Extended', 'CCBot', 'meta-externalagent'];

// ---------- platform ----------
export function detectPlatform(html = '', headers = {}) {
    const h = html.slice(0, 200000);
    if (/wp-content|wp-includes|<meta name="generator" content="WordPress/i.test(h)) return 'wordpress';
    if (/static\.wixstatic\.com|wix-warmup-data|<meta name="generator" content="Wix/i.test(h)) return 'wix';
    if (/squarespace\.com|static1\.squarespace|Squarespace\./i.test(h)) return 'squarespace';
    if (/cdn\.shopify\.com|Shopify\.theme/i.test(h)) return 'shopify';
    if (/webflow\.(js|com)|data-wf-site/i.test(h)) return 'webflow';
    if (/img1\.wsimg\.com|godaddy/i.test(h)) return 'godaddy';
    if (headers.server && /cloudflare/i.test(headers.server)) return 'other';
    return 'other';
}

// ---------- robots.txt ----------
/**
 * Keep the owner's existing rules, but make sure AI *search* bots can read the
 * site. Training bots are left as they were unless allowTraining is true.
 */
export function buildRobotsTxt(existing, { sitemapUrl, allowTraining = false } = {}) {
    const parsed = parseRobots(existing || '');
    const unblock = new Set([...SEARCH_BOTS, ...(allowTraining ? TRAINING_BOTS : [])].map((b) => b.toLowerCase()));
    const changes = [];
    const kept = [];
    for (const g of parsed.groups) {
        const disallowsAll = g.rules.some((r) => r.type === 'disallow' && r.path === '/');
        const agents = g.agents.filter((a) => {
            if (disallowsAll && unblock.has(a)) { changes.push(`Removed the block on ${[...SEARCH_BOTS, ...TRAINING_BOTS].find((b) => b.toLowerCase() === a) || a}`); return false; }
            return true;
        });
        if (agents.length) kept.push({ agents, rules: g.rules });
    }
    const out = [];
    out.push('# Allow AI search assistants to read and cite this site');
    for (const b of SEARCH_BOTS) out.push(`User-agent: ${b}`);
    out.push('Allow: /', '');
    if (allowTraining) {
        out.push('# Allow AI models to learn about this business');
        for (const b of TRAINING_BOTS) out.push(`User-agent: ${b}`);
        out.push('Allow: /', '');
    }
    for (const g of kept) {
        // drop explicit groups that only re-state the search bots we already added
        if (g.agents.every((a) => unblock.has(a))) continue;
        for (const a of g.agents) out.push(`User-agent: ${a === '*' ? '*' : a}`);
        for (const r of g.rules) out.push(`${r.type === 'allow' ? 'Allow' : 'Disallow'}: ${r.path}`);
        out.push('');
    }
    if (!kept.some((g) => g.agents.includes('*'))) out.push('User-agent: *', 'Allow: /', '');
    const sitemaps = new Set(parsed.sitemaps);
    if (sitemapUrl && sitemaps.size === 0) sitemaps.add(sitemapUrl);
    for (const s of sitemaps) out.push(`Sitemap: ${s}`);
    if (!existing) changes.push('Created a new robots.txt');
    changes.push('Added an explicit Allow for ChatGPT, Claude and Perplexity search bots');
    // restore original agent casing for known bots
    const casing = new Map([...SEARCH_BOTS, ...TRAINING_BOTS, 'Bytespider'].map((b) => [b.toLowerCase(), b]));
    const text = out.join('\n').replace(/^User-agent: (.+)$/gm, (_, a) => `User-agent: ${casing.get(a) || a}`).trim() + '\n';
    return { text, changes };
}

// ---------- schema ----------
export function buildSchema(f, url) {
    const origin = new URL(url).origin;
    const s = {
        '@context': 'https://schema.org',
        '@type': f.schemaType || 'LocalBusiness',
        '@id': `${origin}/#business`,
        name: f.name || '[Business name]',
        url: `${origin}/`,
    };
    if (f.summary || f.metaDescription) s.description = (f.metaDescription || f.summary).slice(0, 300);
    if (f.telephone) s.telephone = f.telephone; else s.telephone = '[Phone, e.g. +44 20 1234 5678]';
    if (f.email) s.email = f.email;
    const a = f.address || {};
    s.address = {
        '@type': 'PostalAddress',
        streetAddress: a.streetAddress || '[Street address]',
        addressLocality: a.addressLocality || f.city || '[Town or city]',
        ...(a.addressRegion ? { addressRegion: a.addressRegion } : {}),
        postalCode: f.postalCode || a.postalCode || '[Postcode]',
        addressCountry: f.country || a.addressCountry || '[Country code, e.g. GB or US]',
    };
    if (f.city) s.areaServed = f.city;
    if (f.logo) s.logo = f.logo;
    if (f.image) s.image = f.image;
    if (f.sameAs?.length) s.sameAs = f.sameAs;
    // Hours are only included when known (from the site or the user); never guessed.
    if (typeof f.openingHours === 'string') s.openingHours = f.openingHours;
    else if (f.openingHours) s.openingHoursSpecification = f.openingHours;
    if (f.priceRange) s.priceRange = f.priceRange;
    return { jsonld: s, html: `<script type="application/ld+json">\n${JSON.stringify(s, null, 2)}\n</script>`, placeholders: findPlaceholders(s) };
}

// ---------- llms.txt ----------
export function buildLlmsTxt(f, url, pages) {
    const origin = new URL(url).origin;
    const name = f.name || new URL(url).hostname;
    const what = [f.service, f.city ? `in ${f.city}` : ''].filter(Boolean).join(' ');
    const lines = [`# ${name}`, ''];
    lines.push(`> ${(f.metaDescription || f.summary || `${name}${what ? `: ${what}` : ''}.`).replace(/\s+/g, ' ').slice(0, 300)}`, '');
    const facts = [];
    if (what) facts.push(`- Service: ${what}`);
    if (f.telephone) facts.push(`- Phone: ${f.telephone}`);
    if (f.email) facts.push(`- Email: ${f.email}`);
    if (f.address?.rawText) facts.push(`- Address: ${f.address.rawText}`);
    else if (f.address?.postalCode) facts.push(`- Location: ${[f.address.addressLocality, f.address.postalCode].filter(Boolean).join(', ')}`);
    if (facts.length) lines.push('## Key facts', '', ...facts, '');
    lines.push('## Pages', '', `- [Home](${origin}/)${f.metaDescription ? `: ${f.metaDescription.slice(0, 140)}` : ''}`);
    for (const p of pages) lines.push(`- [${p.text}](${p.url})${p.description ? `: ${p.description}` : ''}`);
    return lines.join('\n') + '\n';
}

// ---------- copy ----------
const fit = (s, max) => (s.length <= max ? s : `${s.slice(0, max - 1).replace(/[\s,.;:–-]+\S*$/, '')}…`);

export function buildCopy(f) {
    const name = f.name || '[Business name]';
    const service = f.service || '[Main service]';
    const city = f.city || '[Town or city]';
    const titles = [
        `${service} in ${city} | ${name}`,
        `${name}: ${service} in ${city}`,
        `${city} ${service} | ${name}`,
    ].map((t) => ({ text: t, chars: t.length, ok: t.length >= 30 && t.length <= 60 }));
    const phone = f.telephone ? ` Call ${f.telephone}.` : '';
    const descriptions = [
        fit(`${name} provides ${service.toLowerCase()} in ${city} and nearby areas. Friendly, reliable service with clear prices.${phone}`, 158),
        fit(`Looking for ${service.toLowerCase()} in ${city}? ${name} is a trusted local choice. Get in touch today for a quote.${phone}`, 158),
    ].map((t) => ({ text: t, chars: t.length, ok: t.length >= 70 && t.length <= 160 }));
    const h1s = [`${service} in ${city}`, `Trusted ${service.toLowerCase()} in ${city} and nearby`];
    const missing = [!f.name && 'business name', !f.service && 'main service', !f.city && 'town or city'].filter(Boolean);
    return {
        titles, descriptions, h1s, missing,
        note: 'Pick one of each, or ask Claude/ChatGPT to polish them with the business\'s real selling points. Don\'t add claims (awards, years, "best") the business can\'t back up.',
    };
}

// ---------- platform steps ----------
export function platformSteps(platform, ctx) {
    const { robotsChanged, needsSchema, needsLlms, needsSitemap, needsCopy } = ctx;
    const S = {
        wordpress: {
            name: 'WordPress',
            robots: 'Easiest: install the generated "AI Search Ready" plugin below: it adds the AI-bot rules automatically. Or with Yoast: SEO > Tools > File editor; Rank Math: General Settings > Edit robots.txt. If the site uses Cloudflare, also check Security > Bots: "Block AI bots" must be off (or set to block training only).',
            schema: 'The "AI Search Ready" plugin adds it. Or paste into Rank Math > Schema, or a header-code plugin (e.g. WPCode) on the homepage only.',
            llms: 'The "AI Search Ready" plugin serves /llms.txt. Or upload llms.txt to the site root via the host\'s file manager.',
            sitemap: 'Yoast and Rank Math create /sitemap_index.xml automatically: make sure it is switched on, then submit it in Google Search Console. WordPress 5.5+ also has /wp-sitemap.xml built in.',
            copy: 'Edit the homepage, open the Yoast/Rank Math box, set the SEO title and meta description. Change the main heading block to the new H1.',
        },
        wix: {
            name: 'Wix',
            robots: 'Dashboard > SEO & GEO > Tools and settings > Robots.txt Editor > View File. Remove any Disallow lines for GPTBot, ChatGPT-User, OAI-SearchBot, ClaudeBot or PerplexityBot, paste the new file, Save.',
            schema: 'Editor > Pages & Menu > Home > ⋯ > SEO basics > Advanced SEO > Structured data markup > Add new markup > paste the JSON (without the <script> tags).',
            llms: 'Dashboard > SEO & GEO > Tools and settings > Go to llms.txt > More Actions > Edit file. Wix auto-generates one on upgraded sites with a custom domain; replace it with this one.',
            sitemap: 'Wix creates /sitemap.xml automatically on published sites with a custom domain. Connect Google Search Console in SEO & GEO.',
            copy: 'Editor > Pages & Menu > Home > ⋯ > SEO basics: set Title tag and Meta description. Edit the main heading text on the page.',
        },
        squarespace: {
            name: 'Squarespace',
            robots: 'Squarespace doesn\'t let you edit robots.txt. Go to Settings > Website > Crawlers and make sure "Artificial Intelligence Crawlers" is NOT blocked. Then check robots.txt again with the re-audit.',
            schema: 'Pages > Home > ⚙ > Advanced > Page Header Code Injection > paste the <script> block. (Code injection needs a Core/Business plan or higher.)',
            llms: 'Squarespace can\'t host files at the site root, so /llms.txt isn\'t possible. Skip this: it\'s a minor item.',
            sitemap: 'Automatic at /sitemap.xml. Submit it in Google Search Console.',
            copy: 'Pages > Home > ⚙ > SEO: set SEO title and description. Settings > Marketing > SEO for site-wide defaults. Edit the main heading on the page.',
        },
        shopify: {
            name: 'Shopify',
            robots: 'Online Store > Themes > ⋯ > Edit code > Templates > Add a new template > robots.txt. Add the AI bot Allow lines to robots.txt.liquid above the default rules.',
            schema: 'Online Store > Themes > Edit code > layout/theme.liquid: paste the <script> block before </head>, wrapped in {% if template == \'index\' %} … {% endif %}.',
            llms: 'Shopify can\'t host root files directly; use an llms.txt app from the Shopify App Store, or skip.',
            sitemap: 'Automatic at /sitemap.xml. Submit in Google Search Console.',
            copy: 'Online Store > Preferences: Homepage title and Homepage meta description.',
        },
        webflow: {
            name: 'Webflow',
            robots: 'Site settings > SEO > Indexing > robots.txt: paste the new file. Publish.',
            schema: 'Page settings (Home) > Custom code > Inside <head> tag: paste the <script> block. Publish.',
            llms: 'Check Site settings > SEO for an llms.txt option; otherwise skip.',
            sitemap: 'Site settings > SEO > Auto-generate sitemap: on.',
            copy: 'Page settings (Home) > SEO settings: Title tag and Meta description.',
        },
        godaddy: {
            name: 'GoDaddy Website Builder',
            robots: 'GoDaddy\'s builder doesn\'t allow editing robots.txt. Check Settings for any AI-crawler or search-visibility option.',
            schema: 'Add a "HTML" section to the homepage and paste the <script> block, or skip if your plan doesn\'t allow custom code.',
            llms: 'Not possible on this builder: skip.',
            sitemap: 'Automatic. Connect Google Search Console in Settings.',
            copy: 'Settings > Search engine optimisation (SEO): set title and description.',
        },
        other: {
            name: 'Custom site / unknown platform',
            robots: 'Upload robots.txt to the site root (same folder as the homepage). If behind Cloudflare, check Security > Bots: "Block AI bots" must be off or set to training-only.',
            schema: 'Paste the <script> block inside <head> on the homepage template.',
            llms: 'Upload llms.txt to the site root.',
            sitemap: 'Generate a sitemap (most frameworks have a plugin) at /sitemap.xml and add a Sitemap: line to robots.txt.',
            copy: 'Edit the homepage <title>, <meta name="description"> and main <h1>.',
        },
    }[platform] || null;
    const steps = [];
    if (robotsChanged) steps.push({ item: 'robots.txt', how: S.robots });
    if (needsSchema) steps.push({ item: 'Business schema', how: S.schema });
    if (needsLlms) steps.push({ item: 'llms.txt', how: S.llms });
    if (needsSitemap) steps.push({ item: 'Sitemap', how: S.sitemap });
    if (needsCopy) steps.push({ item: 'Title, description and heading', how: S.copy });
    steps.push({ item: 'Verify', how: 'Run the audit again on the same URL. The fix pack lists what should now pass.' });
    return { platform: S.name, steps };
}

// ---------- whole pack ----------
export async function buildFixPack(inputUrl, { fetchImpl = fetch, overrides = {}, allowTraining = false } = {}) {
    const audit = await auditSite(inputUrl, { fetchImpl, keepRaw: true });
    if (!audit.reachable) return { audit, error: audit.error };
    const raw = audit._raw;
    const facts = { ...extractFacts(raw.html, audit.finalUrl || audit.url) };
    for (const [k, v] of Object.entries(overrides || {})) if (v) { facts[k] = v; facts.sources[k] = 'entered by you'; }
    if (overrides?.address && typeof overrides.address === 'string') facts.address = { rawText: overrides.address, streetAddress: overrides.address };

    const codes = new Set(audit.issues.map((i) => i.code));
    const origin = new URL(audit.finalUrl || audit.url).origin;
    const sitemapUrl = raw.sitemapOk ? `${origin}/sitemap.xml` : null;
    const robots = buildRobotsTxt(raw.robotsTxt, { sitemapUrl, allowTraining });
    const robotsChanged = codes.has('ai_search_blocked') || codes.has('no_robots_txt') || (allowTraining && codes.has('ai_training_blocked'));
    const schema = buildSchema(facts, origin);
    const pages = await describePages(facts.links, fetchImpl);
    const llms = buildLlmsTxt(facts, origin, pages);
    const copy = buildCopy(facts);
    const platform = detectPlatform(raw.html);
    const needs = {
        robotsChanged,
        needsSchema: codes.has('no_structured_data') || codes.has('invalid_json_ld') || !facts.hasExistingBusinessSchema,
        needsLlms: codes.has('no_llms_txt'),
        needsSitemap: codes.has('no_sitemap'),
        needsCopy: ['missing_title', 'title_length', 'missing_meta_description', 'meta_description_length', 'missing_h1', 'multiple_h1'].some((c) => codes.has(c)),
    };
    const steps = platformSteps(platform, needs);

    // What the fix pack covers vs what still needs a human.
    const covered = {
        ai_search_blocked: 'robots.txt', no_robots_txt: 'robots.txt', ai_training_blocked: allowTraining ? 'robots.txt' : null,
        no_structured_data: 'schema', invalid_json_ld: 'schema', no_llms_txt: 'llms.txt',
        missing_title: 'copy', title_length: 'copy', missing_meta_description: 'copy', meta_description_length: 'copy', missing_h1: 'copy', multiple_h1: 'copy',
        no_sitemap: 'steps',
    };
    const manual = {
        content_needs_js: 'Needs a developer: the site must server-render its text. Quote this separately.',
        no_https: 'Turn on the free SSL certificate in the host or builder settings.',
        no_viewport: 'Theme is not mobile-ready: switch to a responsive theme or quote a redesign.',
        slow_response: 'Turn on caching/CDN and compress images.',
        heavy_html: 'Remove unused plugins/scripts.',
        noindex: 'Remove "noindex": WordPress: Settings > Reading > untick "Discourage search engines"; other builders: page SEO settings.',
        images_missing_alt: 'Add alt text to each image in the editor.',
        no_open_graph: 'Set a social sharing image and title in the SEO settings.',
        no_canonical: 'SEO plugins/builders add this automatically when enabled.',
        no_lang: 'Set the site language in general settings.',
    };
    const plan = audit.issues.filter((i) => i.severity !== 'info' || allowTraining).map((i) => ({
        severity: i.severity, code: i.code, problem: i.message,
        fix: covered[i.code] ? `Covered by this fix pack (${covered[i.code]})` : manual[i.code] || i.fix,
        automated: !!covered[i.code],
    }));

    return {
        url: audit.url,
        audit: { grade: audit.grade, score: audit.score, summary: audit.summary, issues: audit.issues },
        platform: steps.platform,
        facts: { ...facts, links: undefined },
        toFillIn: findPlaceholders([schema.jsonld, copy.titles.map((t) => t.text)]),
        files: {
            'robots.txt': robotsChanged ? robots.text : null,
            'llms.txt': needs.needsLlms ? llms : null,
            'schema.html': needs.needsSchema ? schema.html : null,
        },
        robotsChanges: robotsChanged ? robots.changes : [],
        copy: needs.needsCopy ? copy : { ...copy, note: 'Current title, description and heading are fine. Options shown in case you want them.' },
        steps: steps.steps,
        plan,
        expectedAfterFix: plan.filter((p) => p.automated).map((p) => p.code),
        wordpressPluginConfig: {
            schema: needs.needsSchema ? schema.jsonld : null,
            llms_txt: needs.needsLlms ? llms : null,
            allow_ai_search: true, // desired state, even if already fixed
            allow_ai_training: allowTraining,
            meta_description: codes.has('missing_meta_description') ? copy.descriptions[0].text : null,
        },
    };
}

/** Compare a fresh audit against the fix pack's expectations. */
export async function verifyFixes(url, expectedCodes = [], { fetchImpl = fetch } = {}) {
    const after = await auditSite(url, { fetchImpl });
    const still = new Set((after.issues || []).map((i) => i.code));
    return {
        grade: after.grade, score: after.score,
        fixed: expectedCodes.filter((c) => !still.has(c)),
        stillFailing: expectedCodes.filter((c) => still.has(c)),
        otherIssues: (after.issues || []).filter((i) => !expectedCodes.includes(i.code)).map((i) => i.code),
        audit: after,
    };
}
