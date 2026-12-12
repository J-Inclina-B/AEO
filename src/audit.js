import * as cheerio from 'cheerio';
import { checkAiBots, AI_SEARCH_BOTS } from './robots.js';

const UA = 'Mozilla/5.0 (compatible; SEO-AI-Readiness-Audit/1.0; +https://apify.com)';

export function normalizeUrl(input) {
    let s = String(input || '').trim();
    if (!s) throw new Error('Empty URL');
    if (!/^https?:\/\//i.test(s)) s = `https://${s}`;
    const u = new URL(s);
    return u.toString();
}

async function fetchText(url, { timeoutMs, fetchImpl }) {
    const started = Date.now();
    try {
        const res = await fetchImpl(url, {
            redirect: 'follow',
            headers: { 'user-agent': UA, accept: 'text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.8' },
            signal: AbortSignal.timeout(timeoutMs),
        });
        const text = await res.text();
        return {
            ok: res.ok,
            status: res.status,
            finalUrl: res.url || url,
            contentType: res.headers.get('content-type') || '',
            text,
            bytes: Buffer.byteLength(text),
            ms: Date.now() - started,
        };
    } catch (err) {
        return { ok: false, status: 0, error: err.name === 'TimeoutError' ? 'timeout' : err.message, ms: Date.now() - started };
    }
}

// Many sites answer missing files with a 200 HTML page; treat those as missing.
function looksLikeRealTextFile(r) {
    if (!r.ok || !r.text) return false;
    if (/text\/html/i.test(r.contentType)) return false;
    return !/^\s*<(!doctype|html)/i.test(r.text);
}

function issue(list, severity, code, message, fix) {
    list.push({ severity, code, message, fix });
}

/**
 * Audit one site. Returns a flat-ish JSON object suitable for a dataset row
 * and for an LLM agent to read.
 */
export async function auditSite(inputUrl, { timeoutMs = 20000, fetchImpl = fetch, keepRaw = false } = {}) {
    const url = normalizeUrl(inputUrl);
    const origin = new URL(url).origin;
    const opts = { timeoutMs, fetchImpl };

    const [page, robots, llms, sitemap] = await Promise.all([
        fetchText(url, opts),
        fetchText(`${origin}/robots.txt`, opts),
        fetchText(`${origin}/llms.txt`, opts),
        fetchText(`${origin}/sitemap.xml`, opts),
    ]);

    const issues = [];
    const result = { url, auditedAt: new Date().toISOString() };

    if (!page.ok) {
        result.reachable = false;
        result.httpStatus = page.status;
        result.error = page.error || `HTTP ${page.status}`;
        result.score = 0;
        result.grade = 'F';
        issue(issues, 'critical', 'unreachable', `Homepage could not be loaded (${result.error}).`, 'Make sure the site is online and does not block normal crawlers.');
        result.issues = issues;
        return result;
    }

    result.reachable = true;
    result.httpStatus = page.status;
    result.finalUrl = page.finalUrl;
    result.https = page.finalUrl.startsWith('https://');
    result.responseTimeMs = page.ms;
    result.htmlKb = Math.round(page.bytes / 102.4) / 10;

    // ---------- On-page SEO ----------
    const $ = cheerio.load(page.text);
    const title = $('head > title').first().text().trim();
    const metaDesc = ($('meta[name="description" i]').attr('content') || '').trim();
    const robotsMeta = ($('meta[name="robots" i]').attr('content') || '').toLowerCase();
    const canonical = $('link[rel="canonical" i]').attr('href') || null;
    const h1s = $('h1').map((_, el) => $(el).text().trim()).get().filter(Boolean);
    const imgs = $('img');
    const imgsNoAlt = imgs.filter((_, el) => !($(el).attr('alt') || '').trim()).length;
    const ldTypes = [];
    $('script[type="application/ld+json"]').each((_, el) => {
        try {
            const data = JSON.parse($(el).contents().text());
            const walk = (n) => {
                if (!n || typeof n !== 'object') return;
                if (Array.isArray(n)) return n.forEach(walk);
                if (n['@type']) [].concat(n['@type']).forEach((t) => ldTypes.push(String(t)));
                if (n['@graph']) walk(n['@graph']);
            };
            walk(data);
        } catch { /* invalid JSON-LD */ ldTypes.push('INVALID_JSON'); }
    });
    $('script, style, noscript, svg').remove();
    const visibleText = $('body').text().replace(/\s+/g, ' ').trim();
    const wordCount = visibleText ? visibleText.split(' ').length : 0;

    result.seo = {
        title,
        titleLength: title.length,
        metaDescription: metaDesc,
        metaDescriptionLength: metaDesc.length,
        h1Count: h1s.length,
        h1: h1s[0] || null,
        canonical,
        lang: $('html').attr('lang') || null,
        hasViewport: $('meta[name="viewport" i]').length > 0,
        noindex: robotsMeta.includes('noindex'),
        openGraph: $('meta[property^="og:"]').length > 0,
        imageCount: imgs.length,
        imagesMissingAlt: imgsNoAlt,
        wordCountWithoutJs: wordCount,
    };
    result.structuredData = { types: [...new Set(ldTypes.filter((t) => t !== 'INVALID_JSON'))], hasInvalidJsonLd: ldTypes.includes('INVALID_JSON') };

    // ---------- AI readiness ----------
    const robotsFound = looksLikeRealTextFile(robots);
    const ai = checkAiBots(robotsFound ? robots.text : '');
    const llmsFound = looksLikeRealTextFile(llms) && /^\s*#/.test(llms.text);
    result.aiReadiness = {
        robotsTxtFound: robotsFound,
        llmsTxtFound: llmsFound,
        sitemapFound: (sitemap.ok && /<(urlset|sitemapindex)/i.test(sitemap.text || '')) || ai.sitemaps.length > 0,
        blockedAiBots: ai.bots.filter((b) => !b.allowed).map((b) => b.token),
        allowedAiBots: ai.bots.filter((b) => b.allowed).map((b) => b.token),
        contentVisibleWithoutJs: wordCount >= 150,
    };

    // ---------- Issues & scoring ----------
    const s = result.seo;
    const a = result.aiReadiness;
    if (s.noindex) issue(issues, 'critical', 'noindex', 'Homepage has a noindex robots meta tag, so search engines will drop it.', 'Remove "noindex" from the robots meta tag.');
    const blockedSearch = a.blockedAiBots.filter((t) => AI_SEARCH_BOTS.has(t));
    if (blockedSearch.length) issue(issues, 'critical', 'ai_search_blocked', `robots.txt blocks AI search/answer bots: ${blockedSearch.join(', ')}. The site cannot be cited in those AI answers.`, `Add "User-agent: ${blockedSearch[0]}" followed by "Allow: /" in robots.txt.`);
    const blockedTraining = a.blockedAiBots.filter((t) => !AI_SEARCH_BOTS.has(t));
    if (blockedTraining.length) issue(issues, 'info', 'ai_training_blocked', `robots.txt blocks AI training bots: ${blockedTraining.join(', ')}. This is a business choice, but it can reduce brand presence in AI models.`, 'Keep if intentional; otherwise allow them in robots.txt.');
    if (!result.https) issue(issues, 'high', 'no_https', 'Site does not end up on HTTPS.', 'Install a TLS certificate and redirect HTTP to HTTPS.');
    if (!s.title) issue(issues, 'high', 'missing_title', 'Page has no <title>.', 'Add a unique 30-60 character title.');
    else if (s.titleLength < 15 || s.titleLength > 65) issue(issues, 'medium', 'title_length', `Title is ${s.titleLength} characters.`, 'Aim for 30-60 characters with the main keyword first.');
    if (!s.metaDescription) issue(issues, 'medium', 'missing_meta_description', 'No meta description.', 'Add a 70-160 character description that sells the click.');
    else if (s.metaDescriptionLength < 50 || s.metaDescriptionLength > 170) issue(issues, 'low', 'meta_description_length', `Meta description is ${s.metaDescriptionLength} characters.`, 'Aim for 70-160 characters.');
    if (s.h1Count === 0) issue(issues, 'medium', 'missing_h1', 'No H1 heading.', 'Add one H1 that states what the page is about.');
    else if (s.h1Count > 1) issue(issues, 'low', 'multiple_h1', `${s.h1Count} H1 headings.`, 'Use a single H1.');
    if (!s.hasViewport) issue(issues, 'high', 'no_viewport', 'No mobile viewport meta tag.', 'Add <meta name="viewport" content="width=device-width, initial-scale=1">.');
    if (!s.canonical) issue(issues, 'low', 'no_canonical', 'No canonical link.', 'Add <link rel="canonical"> pointing to the preferred URL.');
    if (!s.lang) issue(issues, 'low', 'no_lang', 'The <html> tag has no lang attribute.', 'Add lang="en" (or the right language).');
    if (!s.openGraph) issue(issues, 'low', 'no_open_graph', 'No Open Graph tags, so shared links look bare.', 'Add og:title, og:description and og:image.');
    if (s.imagesMissingAlt > 0) issue(issues, 'low', 'images_missing_alt', `${s.imagesMissingAlt} of ${s.imageCount} images have no alt text.`, 'Describe each meaningful image in its alt attribute.');
    if (result.structuredData.types.length === 0) issue(issues, 'medium', 'no_structured_data', 'No schema.org structured data. AI assistants and Google use it to understand who you are.', 'Add JSON-LD for Organization or LocalBusiness, plus Product/FAQ where relevant.');
    if (result.structuredData.hasInvalidJsonLd) issue(issues, 'medium', 'invalid_json_ld', 'A JSON-LD block does not parse.', 'Fix the JSON syntax in the structured data script.');
    if (!a.contentVisibleWithoutJs) issue(issues, 'high', 'content_needs_js', `Only ${s.wordCountWithoutJs} words are visible without JavaScript. Most AI crawlers do not run JavaScript.`, 'Server-render or pre-render the main content.');
    if (!a.llmsTxtFound) issue(issues, 'low', 'no_llms_txt', 'No /llms.txt file.', 'Add an llms.txt that summarizes the site and links key pages for AI assistants.');
    if (!a.sitemapFound) issue(issues, 'medium', 'no_sitemap', 'No sitemap.xml found and none declared in robots.txt.', 'Publish a sitemap and reference it in robots.txt.');
    if (!a.robotsTxtFound) issue(issues, 'low', 'no_robots_txt', 'No robots.txt file.', 'Add a robots.txt that allows search and AI bots and lists your sitemap.');
    if (page.ms > 3000) issue(issues, 'medium', 'slow_response', `Homepage took ${(page.ms / 1000).toFixed(1)}s to download.`, 'Use caching/CDN and reduce server response time.');
    if (page.bytes > 500 * 1024) issue(issues, 'low', 'heavy_html', `HTML is ${result.htmlKb} KB.`, 'Trim inline scripts and markup.');

    const weights = { critical: 25, high: 12, medium: 6, low: 2, info: 0 };
    const score = Math.max(0, 100 - issues.reduce((sum, i) => sum + weights[i.severity], 0));
    result.score = score;
    result.grade = score >= 90 ? 'A' : score >= 75 ? 'B' : score >= 60 ? 'C' : score >= 40 ? 'D' : 'F';
    const order = ['critical', 'high', 'medium', 'low', 'info'];
    result.issues = issues.sort((x, y) => order.indexOf(x.severity) - order.indexOf(y.severity));
    if (keepRaw) {
        Object.defineProperty(result, '_raw', {
            enumerable: false,
            value: { html: page.text, robotsTxt: robotsFound ? robots.text : '', llmsTxt: llmsFound ? llms.text : '', sitemapOk: !!(sitemap.ok && /<(urlset|sitemapindex)/i.test(sitemap.text || '')) },
        });
    }
    result.summary = `${result.grade} (${score}/100): ${issues.filter((i) => i.severity !== 'info').length} issues` +
        (issues[0] ? `; top fix: ${issues[0].fix}` : '; no issues found');
    return result;
}
