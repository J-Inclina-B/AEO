import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseRobots, isAllowed, checkAiBots } from '../src/robots.js';

test('specific group overrides wildcard', () => {
    const p = parseRobots('User-agent: *\nDisallow: /\n\nUser-agent: GPTBot\nAllow: /\n');
    assert.equal(isAllowed(p, 'GPTBot'), true);
    assert.equal(isAllowed(p, 'ClaudeBot'), false);
});
test('grouped user-agents share rules', () => {
    const p = parseRobots('User-agent: GPTBot\nUser-agent: CCBot\nDisallow: /\n');
    assert.equal(isAllowed(p, 'GPTBot'), false);
    assert.equal(isAllowed(p, 'CCBot'), false);
    assert.equal(isAllowed(p, 'PerplexityBot'), true);
});
test('empty disallow allows all; longest match wins', () => {
    assert.equal(isAllowed(parseRobots('User-agent: *\nDisallow:\n'), 'GPTBot'), true);
    const p = parseRobots('User-agent: *\nDisallow: /\nAllow: /$\n');
    assert.equal(isAllowed(p, 'GPTBot', '/'), true);
    assert.equal(isAllowed(p, 'GPTBot', '/blog'), false);
});
test('case-insensitive, comments, sitemaps', () => {
    const r = checkAiBots('# hi\nuser-agent: gptbot # x\ndisallow: /\nSitemap: https://e.com/s.xml');
    assert.equal(r.bots.find((b) => b.token === 'GPTBot').allowed, false);
    assert.deepEqual(r.sitemaps, ['https://e.com/s.xml']);
});
test('no robots.txt allows everything', () => {
    assert.ok(checkAiBots('').bots.every((b) => b.allowed));
});
