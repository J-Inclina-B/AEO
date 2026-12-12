// fetch() wrapper for public hosting: refuses private, loopback and link-local
// addresses so the server can't be used to probe internal networks.
import dns from 'node:dns/promises';
import net from 'node:net';

function isPrivate(ip) {
    if (net.isIPv4(ip)) {
        const [a, b] = ip.split('.').map(Number);
        return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31)
            || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
    }
    const v = ip.toLowerCase();
    if (v.startsWith('::ffff:')) return isPrivate(v.slice(7));
    return v === '::1' || v === '::' || v.startsWith('fc') || v.startsWith('fd') || v.startsWith('fe80');
}

export async function assertPublicUrl(url) {
    const u = new URL(url);
    if (!['http:', 'https:'].includes(u.protocol)) throw new Error('Only http and https URLs are allowed');
    if (u.port && !['80', '443'].includes(u.port)) throw new Error('Only standard web ports are allowed');
    const host = u.hostname.replace(/^\[|\]$/g, '');
    const addrs = net.isIP(host) ? [host] : (await dns.lookup(host, { all: true })).map((a) => a.address);
    if (!addrs.length || addrs.some(isPrivate)) throw new Error('That address is not a public website');
}

export async function safeFetch(url, opts = {}) {
    let current = String(url);
    for (let hop = 0; hop < 6; hop++) {
        await assertPublicUrl(current);
        const res = await fetch(current, { ...opts, redirect: 'manual' });
        if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
            current = new URL(res.headers.get('location'), current).toString();
            continue;
        }
        Object.defineProperty(res, 'url', { value: current });
        return res;
    }
    throw new Error('Too many redirects');
}
