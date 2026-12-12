# AI Search Audit & Fix

## Quick start (web app)
Needs Node.js 22 or newer (nodejs.org).
```
npm install
npm run web
```
Open http://localhost:8787 and paste a website address. It audits the site straight away, then builds the fix pack:
- **Fix pack:** corrected robots.txt (keeps the owner's own rules, unblocks ChatGPT/Claude/Perplexity search bots), LocalBusiness schema filled in from the site, llms.txt built from the site's own pages, title/description/H1 options, step-by-step instructions for WordPress, Wix, Squarespace, Shopify, Webflow or GoDaddy, and a re-audit button to verify each fix is live.
- **Outreach email:** editable draft. Nothing is ever sent by this tool: you copy it or open it in your own email app and press send yourself.
- **WordPress auto-fix:** download a small plugin ("AI Search Ready") with the fixes built in; upload it in Plugins > Add New > Upload Plugin. Optional: update it later with an application password. You always see a before/after preview and must tick "I approve" before anything is saved, then it re-audits.

Anything the tool couldn't find on the site shows as a red box / [placeholder]. The plugin download and auto-apply refuse to run until those are filled in, so a half-finished schema never goes live. Opening hours are only included if you enter them.

## Claude and ChatGPT connector
The same server exposes an MCP endpoint at `/mcp` with four tools: `audit_website`, `build_fix_pack`, `draft_outreach_email` (draft only, never sends), `verify_fixes`. Claude and ChatGPT need a public https address, so the server must be hosted first. Then:
- Claude: Settings > Connectors > Add custom connector > `https://YOUR-HOST/mcp`
- ChatGPT: Settings > Apps > Developer mode > Create app > `https://YOUR-HOST/mcp`

When hosted publicly, the server refuses to fetch private/internal addresses. Set `ALLOW_WP_APPLY=0` to turn off WordPress auto-apply on a public server if you'd rather passwords never pass through it.

## Tested
28 automated tests, plus an end-to-end run on a real WordPress install: AI bots blocked -> plugin installed -> robots.txt, schema, llms.txt and meta description live -> re-audit F (33) to C (72), with the remaining items being the manual ones (HTTPS, server-rendering). Screenshots in `examples/`.

---

# SEO & AI Search Readiness Audit (Apify Actor)

Checks a website's homepage for SEO basics and AI-search readiness, and returns a 0-100 score, a letter grade and a ranked fix list.

Checks: AI crawler access in robots.txt (GPTBot, OAI-SearchBot, ChatGPT-User, ClaudeBot, Claude-SearchBot, Claude-User, PerplexityBot, Google-Extended, Applebot-Extended, CCBot, meta-externalagent, Bytespider), llms.txt, sitemap, content visible without JavaScript, schema.org JSON-LD, title, meta description, H1, canonical, lang, viewport, Open Graph, image alt text, HTTPS, response time, HTML weight, noindex.

## Input
```json
{ "urls": ["example.com", "https://another.com"], "maxSites": 100 }
```

## Output (one row per site)
`url, grade, score, summary, seo{...}, structuredData{...}, aiReadiness{blockedAiBots, llmsTxtFound, ...}, issues[{severity, code, message, fix}]`

## Billing
Pay per event: `site-audit`, charged once per reachable site. Set the event and price in Apify Console > Publication > Monetization. Unreachable sites are not charged. The run stops when the user's spending limit is reached.

## Develop
```
npm install
npm test                # unit tests
npm start               # local run; put input in storage/key_value_stores/default/INPUT.json
apify push              # deploy (needs Apify CLI + account)
```

## Prospecting kit (sell fixes to local businesses)
```
npm run prospect -- leads.csv out --sender "Your Name" --business "Your Co, street address"
```
Audits every site in `leads.csv` (see `leads-template.csv`), writes a plain-English report per site to `out/reports/`, and a ranked `out/prospects.csv` with a drafted first email for each site worth pitching. See [PLAYBOOK.md](PLAYBOOK.md) for pricing, outreach rules and the fix checklist. Example report: `examples/sample-report.html`.
