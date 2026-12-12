// Minimal robots.txt parser focused on answering:
// "Is bot X blocked from the whole site / the homepage?"

export const AI_BOTS = [
    { token: 'GPTBot', owner: 'OpenAI', purpose: 'model training' },
    { token: 'OAI-SearchBot', owner: 'OpenAI', purpose: 'ChatGPT search results' },
    { token: 'ChatGPT-User', owner: 'OpenAI', purpose: 'ChatGPT browsing on user request' },
    { token: 'ClaudeBot', owner: 'Anthropic', purpose: 'model training' },
    { token: 'Claude-SearchBot', owner: 'Anthropic', purpose: 'Claude search results' },
    { token: 'Claude-User', owner: 'Anthropic', purpose: 'Claude browsing on user request' },
    { token: 'PerplexityBot', owner: 'Perplexity', purpose: 'Perplexity search results' },
    { token: 'Google-Extended', owner: 'Google', purpose: 'Gemini training and grounding' },
    { token: 'Applebot-Extended', owner: 'Apple', purpose: 'Apple Intelligence training' },
    { token: 'CCBot', owner: 'Common Crawl', purpose: 'open dataset used by many models' },
    { token: 'meta-externalagent', owner: 'Meta', purpose: 'Meta AI training' },
    { token: 'Bytespider', owner: 'ByteDance', purpose: 'model training' },
];

// Bots whose blocking hides a site from AI *answers* (not just training).
export const AI_SEARCH_BOTS = new Set(['OAI-SearchBot', 'ChatGPT-User', 'Claude-SearchBot', 'Claude-User', 'PerplexityBot']);

/** Parse robots.txt into groups: [{ agents: [lowercased], rules: [{type, path}] }] and sitemaps. */
export function parseRobots(text) {
    const groups = [];
    const sitemaps = [];
    let current = null;
    let lastWasAgent = false;
    for (const rawLine of String(text || '').split(/\r?\n/)) {
        const line = rawLine.replace(/#.*$/, '').trim();
        if (!line) continue;
        const idx = line.indexOf(':');
        if (idx === -1) continue;
        const key = line.slice(0, idx).trim().toLowerCase();
        const value = line.slice(idx + 1).trim();
        if (key === 'user-agent') {
            if (!current || !lastWasAgent) {
                current = { agents: [], rules: [] };
                groups.push(current);
            }
            current.agents.push(value.toLowerCase());
            lastWasAgent = true;
        } else if (key === 'allow' || key === 'disallow') {
            lastWasAgent = false;
            if (current) current.rules.push({ type: key, path: value });
        } else if (key === 'sitemap') {
            sitemaps.push(value);
        } else {
            lastWasAgent = false;
        }
    }
    return { groups, sitemaps };
}

function patternToRegex(path) {
    const anchored = path.endsWith('$');
    const body = (anchored ? path.slice(0, -1) : path)
        .replace(/[.+?^${}()|[\]\\]/g, '\\$&')
        .replace(/\*/g, '.*');
    return new RegExp(`^${body}${anchored ? '$' : ''}`);
}

/** Longest-match rule evaluation (Google/RFC 9309 semantics). Returns true if allowed. */
export function isAllowed(parsed, botToken, path = '/') {
    const token = botToken.toLowerCase();
    let groups = parsed.groups.filter((g) => g.agents.includes(token));
    if (groups.length === 0) groups = parsed.groups.filter((g) => g.agents.includes('*'));
    const rules = groups.flatMap((g) => g.rules);
    let best = null;
    for (const r of rules) {
        if (r.path === '') continue; // empty Disallow = allow everything
        if (!patternToRegex(r.path).test(path)) continue;
        const len = r.path.length;
        if (!best || len > best.len || (len === best.len && r.type === 'allow')) best = { len, type: r.type };
    }
    return !best || best.type === 'allow';
}

/** Returns per-bot access status for the homepage. */
export function checkAiBots(robotsText) {
    const parsed = parseRobots(robotsText);
    return {
        sitemaps: parsed.sitemaps,
        bots: AI_BOTS.map((b) => ({ ...b, allowed: isAllowed(parsed, b.token, '/') })),
    };
}
