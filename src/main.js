import { Actor, log } from 'apify';
import { auditSite } from './audit.js';

// Pay-per-event: one "site-audit" event per successfully audited site.
// The event name and price are configured in Apify Console > Publication > Monetization.
const EVENT = 'site-audit';

await Actor.init();

const input = (await Actor.getInput()) || {};
const urls = [...new Set((input.urls || []).map((u) => (typeof u === 'string' ? u : u?.url)).filter(Boolean))];
const maxSites = Math.min(input.maxSites ?? 100, 1000);
const concurrency = Math.max(1, Math.min(input.concurrency ?? 5, 20));

if (urls.length === 0) {
    await Actor.fail('Provide at least one website in "urls".');
}

const queue = urls.slice(0, maxSites);
log.info(`Auditing ${queue.length} site(s) with concurrency ${concurrency}.`);

let charged = 0;
let stopForBudget = false;

async function worker() {
    while (queue.length && !stopForBudget) {
        const url = queue.shift();
        let row;
        try {
            row = await auditSite(url, { timeoutMs: (input.timeoutSecs ?? 20) * 1000 });
        } catch (err) {
            row = { url, reachable: false, error: err.message, score: 0, grade: 'F', issues: [] };
        }
        await Actor.pushData(row);
        // Only charge for sites we could actually audit.
        if (row.reachable) {
            const res = await Actor.charge({ eventName: EVENT });
            charged += 1;
            if (res?.eventChargeLimitReached) {
                log.warning('The run reached the spending limit the user set. Stopping.');
                stopForBudget = true;
            }
        }
        log.info(`${row.url} -> ${row.grade ?? '?'} (${row.score ?? 0})`);
    }
}

await Promise.all(Array.from({ length: concurrency }, worker));
log.info(`Done. Charged ${charged} audit(s).`);
await Actor.exit();
