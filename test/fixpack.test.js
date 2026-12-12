import { test } from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { buildRobotsTxt, buildSchema, findPlaceholders, detectPlatform, buildCopy, buildFixPack } from '../src/fixpack.js';
import { extractFacts } from '../src/extract.js';
import { buildPluginZip, pluginPhp } from '../src/wpplugin.js';
import { parseRobots, isAllowed } from '../src/robots.js';
import { applyWordPress } from '../src/wpapply.js';
import { assertPublicUrl } from '../src/safefetch.js';

test('robots: unblocks search bots, keeps training blocks and other rules', () => {
    const r = buildRobotsTxt('User-agent: OAI-SearchBot\nUser-agent: GPTBot\nDisallow: /\n\nUser-agent: *\nDisallow: /admin/\nSitemap: https://a.test/s.xml');
    const p = parseRobots(r.text);
    for (const b of ['OAI-SearchBot', 'ChatGPT-User', 'Claude-SearchBot', 'Claude-User', 'PerplexityBot']) assert.equal(isAllowed(p, b), true, b);
    assert.equal(isAllowed(p, 'GPTBot'), false);
    assert.equal(isAllowed(p, 'Googlebot', '/admin/x'), false);
    assert.match(r.text, /Sitemap: https:\/\/a\.test\/s\.xml/);
    assert.ok(r.changes.some((c) => c.includes('OAI-SearchBot')));
});
test('robots: wildcard block-all still lets search bots in', () => {
    const p = parseRobots(buildRobotsTxt('User-agent: *\nDisallow: /').text);
    assert.equal(isAllowed(p, 'Claude-SearchBot'), true);
    assert.equal(isAllowed(p, 'Googlebot'), false);
});
test('robots: allowTraining unblocks training bots', () => {
    const p = parseRobots(buildRobotsTxt('User-agent: GPTBot\nDisallow: /', { allowTraining: true }).text);
    assert.equal(isAllowed(p, 'GPTBot'), true);
});
test('placeholders ignore JSON arrays', () => {
    assert.deepEqual(findPlaceholders({ a: '[Postcode]', b: ['https://x'], c: [{ d: 1 }] }), ['[Postcode]']);
});
test('schema never invents hours and flags missing address parts', () => {
    const s = buildSchema({ name: 'Joe', schemaType: 'Plumber', telephone: '1', city: 'Leeds' }, 'https://joe.test');
    assert.equal(s.jsonld.openingHours, undefined);
    assert.equal(s.jsonld.openingHoursSpecification, undefined);
    assert.ok(s.placeholders.includes('[Postcode]'));
    assert.equal(s.jsonld.address.addressLocality, 'Leeds');
});
test('extract facts from a typical small-business page', () => {
    const html = `<html><head><title>Emergency Plumber in Leeds | Joe's Plumbing</title></head><body>
      <nav><a href="/services/">Services</a><a href="/contact">Contact</a><a href="/login">Login</a></nav>
      <h1>Plumbers in Leeds</h1><a href="tel:+441134960000">Call</a><a href="mailto:joe@joes.test">Email</a>
      <a href="https://www.facebook.com/joesplumbing">fb</a><a href="https://facebook.com/sharer?u=x">share</a>
      <footer>12 Kirkgate, Leeds LS1 6BW</footer></body></html>`;
    const f = extractFacts(html, 'https://joesplumbing.co.uk/');
    assert.equal(f.name, "Joe's Plumbing");
    assert.equal(f.schemaType, 'Plumber');
    assert.equal(f.city, 'Leeds');
    assert.equal(f.telephone, '+441134960000');
    assert.equal(f.email, 'joe@joes.test');
    assert.equal(f.address.postalCode, 'LS1 6BW');
    assert.deepEqual(f.sameAs, ['https://www.facebook.com/joesplumbing']);
    assert.deepEqual(f.links.map((l) => l.text), ['Services', 'Contact']);
});
test('platform detection', () => {
    assert.equal(detectPlatform('<link href="/wp-content/themes/x.css">'), 'wordpress');
    assert.equal(detectPlatform('<img src="https://static.wixstatic.com/a.png">'), 'wix');
    assert.equal(detectPlatform('<script src="https://static1.squarespace.com/x.js">'), 'squarespace');
    assert.equal(detectPlatform('<html></html>'), 'other');
});
test('copy options respect length limits when facts are known', () => {
    const c = buildCopy({ name: "Joe's Plumbing", service: 'Plumbing', city: 'Leeds', telephone: '0113 496 0000' });
    assert.ok(c.titles.every((t) => t.chars <= 60));
    assert.ok(c.descriptions.every((d) => d.chars <= 160 && d.chars >= 70));
    assert.deepEqual(c.missing, []);
});
test('plugin zip: refuses placeholders, otherwise valid zip with PHP inside', () => {
    assert.throws(() => buildPluginZip({ schema: { telephone: '[Phone]' } }), /Fill in/);
    const zip = buildPluginZip({ schema: { name: "Joe's" }, llms_txt: '# Joe', allow_ai_search: true });
    assert.equal(zip.readUInt32LE(0), 0x04034b50);
    assert.match(pluginPhp({ schema: { name: "Joe's" } }), /Plugin Name: AI Search Ready/);
});
test('WordPress apply refuses without explicit approval', async () => {
    let called = false;
    await assert.rejects(applyWordPress({ siteUrl: 'https://x.test', username: 'a', appPassword: 'b', config: {}, fetchImpl: async () => { called = true; } }), /approval is required/);
    assert.equal(called, false);
});
test('safe fetch blocks private addresses', async () => {
    for (const u of ['http://127.0.0.1/', 'http://10.1.2.3/', 'http://169.254.169.254/', 'http://[::1]/', 'file:///etc/passwd']) await assert.rejects(assertPublicUrl(u));
});
test('fix pack end to end with a fake site', async () => {
    const files = {
        '/': `<html lang="en"><head><title>Joe's Plumbing</title><meta name="viewport" content="width=device-width"></head><body><h1>Plumbers in Leeds</h1><nav><a href="/about">About</a></nav><p>${'word '.repeat(200)}</p><a href="tel:0113">c</a></body></html>`,
        '/robots.txt': 'User-agent: OAI-SearchBot\nDisallow: /',
        '/about': '<html><head><meta name="description" content="About Joe"></head></html>',
    };
    const fetchImpl = async (url) => {
        const p = new URL(url).pathname; const body = files[p];
        const r = new Response(body ?? 'nf', { status: body ? 200 : 404, headers: { 'content-type': p.endsWith('.txt') ? 'text/plain' : 'text/html' } });
        Object.defineProperty(r, 'url', { value: url }); return r;
    };
    const pack = await buildFixPack('https://joe.test', { fetchImpl, overrides: { postalCode: 'LS1 6BW', country: 'GB', address: '12 Kirkgate' } });
    assert.ok(pack.files['robots.txt'].includes('Allow: /'));
    assert.match(pack.files['llms.txt'], /\[About\]\(https:\/\/joe\.test\/about\): About Joe/);
    assert.ok(pack.expectedAfterFix.includes('ai_search_blocked'));
    assert.deepEqual(pack.toFillIn, []);
    assert.equal(pack.wordpressPluginConfig.allow_ai_search, true);
});
