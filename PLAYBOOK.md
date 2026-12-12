# AI Search Fix: playbook for local businesses

The offer: *"ChatGPT and Google's AI can't properly read your website. I'll fix that for a flat fee."*
The audit tool finds the businesses, shows them the problem in plain English, and drafts the first email. You do the fixes, which are mostly 30–90 minutes of work per site.

## 1. Pricing (start here, adjust after 5 sales)

| Package | Price | What you do | Time |
|---|---|---|---|
| **Quick Fix** | $149 one-time | Fix robots.txt AI-bot blocks, add llms.txt, add LocalBusiness schema, fix title + meta description + H1, add sitemap. Send a before/after report. | ~1 hr |
| **Full Fix** | $349 one-time | Quick Fix, plus Open Graph, image alt text, schema on service pages, FAQ schema, mobile viewport/HTTPS help, and a 15-min call. | 2–3 hrs |
| **Monitor** | $49/month | Re-run the audit monthly, fix anything new, send the report. | 15 min/mo |

Where this sits in the market: Fiverr sellers do llms.txt plus one schema for about [$25](https://fiverr.com/jyoti___sidhu/do-geo-and-aeo-generative-engine-optimization-with-schema-and-llms-txt-setup), and consultants quote [$500–$1,500 for a GEO audit](https://alejandrorioja.com/geo-audit-pricing-what-to-charge-clients/) (Aug 2026). Local owners who've never heard of "GEO" will judge on the problem shown, not the term, so $149 is an easy yes and leaves room to upsell.

Get paid **before** you start: a Stripe Payment Link or PayPal invoice is fine. Ask for site access (WordPress login, Wix/Squarespace collaborator invite, or the web person's email).

## 2. Find prospects (free, ~30 min for 50 leads)

1. Pick one trade in one city (e.g. "plumbers in Austin"). A single niche makes your emails and your fix work repeatable.
2. Search Google Maps for it. For each business with a website, copy name, website and email (from their contact page) into `leads.csv`:
   ```
   website,business_name,contact_name,email,city
   joesplumbing.com,Joe's Plumbing,Joe,joe@joesplumbing.com,Austin
   ```
3. Run:
   ```
   npm install
   npm run prospect -- leads.csv out --sender "Your Name" --business "Your Business, 123 Main St, City"
   ```
4. Open `out/prospects.csv`. It's sorted by opportunity (worst fixable problems first). Rows marked **ready to review** have a drafted email; `out/reports/` has the one-page report for each.

Optional, costs money (ask before using): Apify's Google Maps scrapers can pull hundreds of leads at once for a per-result fee (check the current price first).

## 3. Send the first email

- Host the report so it opens from a link: upload the HTML file to any free static host or a shared Google Drive file, then pass `--report-base https://your-host/reports/` so links fill in automatically. Or attach the HTML/PDF.
- **Read every email before sending.** Fix the greeting, check the finding is real (open their site), and keep it under 120 words.
- Send 10–20 a day from your normal email, not a bulk tool. Personal 1:1 emails get replies and stay out of spam.
- Add each one to the **Client follow-up tracker** (the other plugin) so you follow up on day 3 and day 7. Most replies come from the follow-ups.

**Rules you must follow (US CAN-SPAM, and similar elsewhere):** honest subject line, your real name, your physical mailing address in the signature (that's what `--business` is for), and honor "no thanks" immediately. The draft already includes an opt-out line. **UK (PECR):** cold B2B email to *limited companies and LLPs* is allowed if you identify yourself and include an opt-out. Sole traders and partnerships count as individuals, so don't cold-email them without prior consent. Practical rule: email businesses with "Ltd"/"LLP" in their name. Check the rules before emailing other EU countries.

## 4. Do the fix (fulfillment checklist)

Fastest path: open the web app (`npm run web`), paste the client's URL, fill in the red boxes, and follow the fix pack. On WordPress, install the generated plugin and press Re-audit. Most Quick Fixes now take 20–30 minutes. The table below is the manual reference.

For each issue code in the report:

| Code | How to fix |
|---|---|
| `ai_search_blocked` | Edit robots.txt: add `User-agent: OAI-SearchBot` / `ChatGPT-User` / `Claude-SearchBot` / `Claude-User` / `PerplexityBot` each followed by `Allow: /`. On WordPress use Yoast/Rank Math's robots editor; on Wix/Squarespace check the SEO settings or "AI crawlers" toggle. Often caused by Cloudflare's "Block AI bots" setting: turn it off or allow search bots only. |
| `ai_training_blocked` | Ask the owner. Leave it if they want it. |
| `content_needs_js` | Hardest one. On Wix/Squarespace this is rare. On custom React sites, quote extra or refer to their developer. |
| `no_structured_data` | Add a JSON-LD `LocalBusiness` (or `Plumber`, `Dentist`, etc.) block with name, address, phone, hours, URL, and `sameAs` links to their Google/Facebook pages. Validate at validator.schema.org. Rank Math/Yoast or the platform's SEO panel can do this. |
| `no_llms_txt` | Upload `/llms.txt`: `# Business Name`, a one-line `> summary`, then a list of key pages with one-line descriptions. Wix/Squarespace may not allow root files: skip and say so. |
| `missing_title` / `title_length` | "Service in City | Business Name", 30–60 characters. |
| `missing_meta_description` | 70–160 characters: what you do, where, and a reason to click. |
| `missing_h1` / `multiple_h1` | One H1 stating service + city. |
| `no_sitemap` | WordPress: enable in Yoast/Rank Math. Others generate one automatically; add `Sitemap:` line to robots.txt and submit in Google Search Console. |
| `no_viewport` / `no_https` | Platform settings or the host's free SSL. If the theme isn't mobile-friendly, quote a redesign separately. |
| `no_open_graph`, `images_missing_alt`, `no_canonical`, `no_lang` | SEO plugin / page settings. |
| `slow_response` / `heavy_html` | Turn on caching, compress images. Quote extra if it needs real work. |

When done, re-run the audit on their site and send the new report next to the old one. The before/after grade is your proof and your testimonial request.

## 5. Honest math

These are targets, not data. Cold email reply rates to small local businesses are commonly low single digits.

- 20 personalized emails/day × 5 days = 100 emails/week
- At 2–3% becoming paid Quick Fixes: **2–3 sales/week ≈ $300–$450/week**
- First sale realistically lands in **week 1–2** if you send consistently. That's faster than any plugin marketplace route we found.
- Each happy client is a Monitor upsell ($49/mo) and a referral.

Never promise rankings or that ChatGPT *will* recommend them. Promise what you control: "AI assistants and Google will be able to read and understand your site."
