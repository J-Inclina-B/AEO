// Pull business facts out of a homepage (and a few inner pages) so the fix pack
// can be pre-filled. Everything found is labelled with where it came from;
// anything not found is left for the user to fill in, never guessed.
import * as cheerio from 'cheerio';

const SOCIAL = [
    [/facebook\.com\//i, 'Facebook'], [/instagram\.com\//i, 'Instagram'], [/linkedin\.com\//i, 'LinkedIn'],
    [/(twitter|x)\.com\//i, 'X'], [/youtube\.com\//i, 'YouTube'], [/tiktok\.com\//i, 'TikTok'],
    [/yelp\.[a-z.]+\/biz\//i, 'Yelp'], [/(maps\.app\.goo\.gl|google\.[a-z.]+\/maps|g\.page)\//i, 'Google Maps'],
    [/trustpilot\.com\/review\//i, 'Trustpilot'], [/checkatrade\.com\//i, 'Checkatrade'], [/houzz\.[a-z.]+\//i, 'Houzz'],
];

// keyword -> schema.org type and a plain service phrase
export const BUSINESS_TYPES = [
    [/plumb/i, 'Plumber', 'Plumbing'], [/electric/i, 'Electrician', 'Electrical services'],
    [/roof/i, 'RoofingContractor', 'Roofing'], [/\b(hvac|heating|air condition|boiler)/i, 'HVACBusiness', 'Heating and air conditioning'],
    [/locksmith/i, 'Locksmith', 'Locksmith services'], [/dentist|dental/i, 'Dentist', 'Dental care'],
    [/\b(vet|veterinar)/i, 'VeterinaryCare', 'Veterinary care'], [/law(yer| firm)|solicitor|attorney|legal/i, 'LegalService', 'Legal services'],
    [/account(ant|ing)|bookkeep|tax return/i, 'AccountingService', 'Accounting'], [/estate agent|real estate|realtor/i, 'RealEstateAgent', 'Real estate'],
    [/restaurant|bistro|dining/i, 'Restaurant', 'Restaurant'], [/caf[eé]|coffee/i, 'CafeOrCoffeeShop', 'Café'],
    [/bakery|bakers/i, 'Bakery', 'Bakery'], [/barber|hair ?salon|hairdress/i, 'HairSalon', 'Hair salon'],
    [/beauty|nail|lash|brow/i, 'BeautySalon', 'Beauty salon'], [/\bspa\b|massage/i, 'DaySpa', 'Spa and massage'],
    [/gym|fitness|personal train/i, 'HealthClub', 'Fitness'], [/garage|mechanic|auto repair|mot\b/i, 'AutoRepair', 'Car repair'],
    [/clean(ing|ers)/i, 'HomeAndConstructionBusiness', 'Cleaning services'], [/paint(er|ing) (and|&) decorat|house paint/i, 'HousePainter', 'Painting and decorating'],
    [/builder|construction|renovat|extension|loft/i, 'GeneralContractor', 'Building and renovation'], [/florist|flowers/i, 'Florist', 'Florist'],
    [/physio|chiropract|osteopath/i, 'MedicalBusiness', 'Physiotherapy'], [/photograph/i, 'ProfessionalService', 'Photography'],
    [/removal|moving company|movers/i, 'MovingCompany', 'Removals'], [/landscap|garden/i, 'HomeAndConstructionBusiness', 'Landscaping and gardening'],
    [/nursery|childcare|day ?care/i, 'ChildCare', 'Childcare'], [/hotel|b&b|guest ?house/i, 'LodgingBusiness', 'Accommodation'],
];

function cleanTitlePart(t) {
    return t.replace(/\s+/g, ' ').trim();
}

function walkLd(node, out) {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) return node.forEach((n) => walkLd(n, out));
    if (node['@type']) out.push(node);
    if (node['@graph']) walkLd(node['@graph'], out);
}

export function readLd($) {
    const nodes = [];
    $('script[type="application/ld+json"]').each((_, el) => {
        try { walkLd(JSON.parse($(el).contents().text()), nodes); } catch { /* ignore */ }
    });
    return nodes;
}

const UK_POSTCODE = /\b([A-Z]{1,2}\d[A-Z\d]? ?\d[A-Z]{2})\b/;
const US_ZIP_LINE = /\b([A-Z][a-zA-Z .'-]+),\s*([A-Z]{2})\s+(\d{5})(?:-\d{4})?\b/;

export function extractFacts(html, pageUrl) {
    const $ = cheerio.load(html);
    const origin = new URL(pageUrl).origin;
    const src = {}; // field -> where it came from
    const ld = readLd($);
    const org = ld.find((n) => [].concat(n['@type']).some((t) => /Business|Organization|Store|Restaurant|Service|Plumber|Dentist|Contractor|Agent|Salon|Shop|Clinic/i.test(String(t))));
    const site = ld.find((n) => [].concat(n['@type']).includes('WebSite'));

    // Name
    const ogSite = $('meta[property="og:site_name"]').attr('content');
    const title = $('head > title').first().text().trim();
    const titleParts = title.split(/\s[|\-–—:·]\s/).map(cleanTitlePart).filter(Boolean);
    let name = org?.name || ogSite || site?.name || null;
    if (name) src.name = org?.name ? 'existing schema' : 'site name tag';
    else if (titleParts.length > 1) {
        const root = new URL(pageUrl).hostname.replace(/^www\./, '').split('.')[0].replace(/[^a-z0-9]/g, '');
        const norm = (t) => t.toLowerCase().replace(/[^a-z0-9]/g, '');
        name = titleParts.find((t) => norm(t).includes(root) || (norm(t).length > 3 && root.includes(norm(t))))
            || [...titleParts].sort((x, y) => x.length - y.length)[0];
        name = name.replace(/\.(com|co\.uk|org|net|uk|io)$/i, '');
        src.name = 'page title (check)';
    }
    else if (titleParts[0]) { name = titleParts[0]; src.name = 'page title (check)'; }

    // Phone / email
    const telHref = $('a[href^="tel:"]').first().attr('href');
    let telephone = org?.telephone || (telHref ? decodeURIComponent(telHref.slice(4)).trim() : null);
    if (telephone) src.telephone = org?.telephone ? 'existing schema' : 'phone link';
    const mailHref = $('a[href^="mailto:"]').first().attr('href');
    const email = org?.email || (mailHref ? decodeURIComponent(mailHref.slice(7).split('?')[0]).trim() : null);
    if (email) src.email = org?.email ? 'existing schema' : 'email link';

    // Address
    let address = null;
    if (org?.address && typeof org.address === 'object') { address = { ...org.address }; delete address['@type']; src.address = 'existing schema'; }
    const bodyText = $('body').text().replace(/\s+/g, ' ');
    if (!address) {
        const addrEl = $('address').first().text().replace(/\s+/g, ' ').trim();
        const hay = addrEl || $('footer').text().replace(/\s+/g, ' ');
        const uk = hay.match(UK_POSTCODE);
        const us = hay.match(US_ZIP_LINE);
        if (us) { address = { addressLocality: us[1].trim().split(/\s{2,}|,/).pop().trim(), addressRegion: us[2], postalCode: us[3], addressCountry: 'US' }; src.address = 'footer text (check)'; }
        else if (uk) { address = { postalCode: uk[1], addressCountry: 'GB' }; src.address = 'footer postcode (check)'; }
        if (addrEl && address) address.rawText = addrEl.slice(0, 200);
    }

    // Social / profile links
    const sameAs = new Set([].concat(org?.sameAs || []));
    $('a[href]').each((_, el) => {
        const h = $(el).attr('href');
        if (SOCIAL.some(([re]) => re.test(h)) && !/sharer|share\?|intent\/tweet/i.test(h)) sameAs.add(h.split('#')[0]);
    });

    // Logo / image
    const iconHref = $('link[rel~="apple-touch-icon"]').attr('href') || $('link[rel~="icon"]').attr('href');
    const logo = (typeof org?.logo === 'string' ? org.logo : org?.logo?.url) || null;
    const image = $('meta[property="og:image"]').attr('content') || null;
    const abs = (u) => { try { return u ? new URL(u, origin).toString() : null; } catch { return null; } };

    // Business type and service
    const h1 = $('h1').first().text().replace(/\s+/g, ' ').trim();
    const desc = ($('meta[name="description" i]').attr('content') || '').trim();
    const typeHay = `${title} ${h1} ${desc} ${bodyText.slice(0, 3000)}`;
    let schemaType = org ? String([].concat(org['@type'])[0]) : null;
    let service = null;
    const match = BUSINESS_TYPES.find(([re]) => re.test(typeHay));
    if (match) { service = match[2]; if (!schemaType) { schemaType = match[1]; src.schemaType = 'guessed from page text (check)'; } }
    if (!schemaType) schemaType = 'LocalBusiness';

    // City
    let city = address?.addressLocality || null;
    if (city) src.city = src.address;
    else {
        const m = `${title} ${h1}`.match(/\b(?:in|near|across|serving)\s+([A-Z][a-zA-Z]+(?:[ -][A-Z][a-zA-Z]+)?)/);
        if (m) { city = m[1]; src.city = 'title/heading (check)'; }
    }

    // Opening hours (only if already in schema; never guessed)
    const openingHours = org?.openingHoursSpecification || org?.openingHours || null;

    // First meaningful paragraph as a summary candidate
    const firstPara = $('main p, article p, section p, p').map((_, el) => $(el).text().replace(/\s+/g, ' ').trim()).get().find((t) => t.length > 80 && t.length < 600) || null;

    // Internal nav links for llms.txt
    const links = [];
    const seen = new Set();
    $('nav a[href], header a[href], footer a[href]').each((_, el) => {
        const text = $(el).text().replace(/\s+/g, ' ').trim();
        const href = abs($(el).attr('href'));
        if (!href || !text || text.length > 60) return;
        const u = new URL(href);
        if (u.origin !== origin || /\.(jpg|png|pdf|zip)$/i.test(u.pathname) || /(login|log-in|sign[_-]?in|sign[_-]?up|register|cart|basket|checkout|account|dashboard|profile|wp-admin|privacy|cookie|terms)/i.test(u.pathname)) return;
        u.hash = '';
        const key = u.pathname.replace(/\/$/, '') || '/';
        if (seen.has(key) || key === '/') return;
        seen.add(key);
        links.push({ text, url: u.toString() });
    });

    return {
        name, schemaType, service, city, telephone, email, address,
        sameAs: [...sameAs].slice(0, 12),
        logo: abs(logo) || abs(iconHref), image: abs(image),
        openingHours, priceRange: org?.priceRange || null,
        title, h1, metaDescription: desc, summary: firstPara,
        links: links.slice(0, 25), sources: src,
        hasExistingBusinessSchema: !!org,
    };
}

/** Title + meta description for a set of inner pages (for llms.txt). */
export async function describePages(links, fetchImpl, { max = 10, timeoutMs = 10000 } = {}) {
    const picked = links.slice(0, max);
    const out = await Promise.all(picked.map(async (l) => {
        try {
            const res = await fetchImpl(l.url, { headers: { 'user-agent': 'Mozilla/5.0 (compatible; SEO-AI-Readiness-Audit/1.0)' }, signal: AbortSignal.timeout(timeoutMs) });
            if (!res.ok) return { ...l, description: null };
            const $ = cheerio.load(await res.text());
            const d = ($('meta[name="description" i]').attr('content') || '').trim()
                || $('main p, p').map((_, el) => $(el).text().replace(/\s+/g, ' ').trim()).get().find((t) => t.length > 60) || null;
            return { ...l, description: d ? d.slice(0, 160) : null };
        } catch { return { ...l, description: null }; }
    }));
    return out;
}
