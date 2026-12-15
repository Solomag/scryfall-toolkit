'use strict';
// When the machine's DNS will not answer Chromium — a local resolver on the LAN that is down, or
// a browser policy that sends every lookup to a DNS-over-HTTPS server that cannot be reached —
// headless Chrome fails every outside request with ERR_NAME_NOT_RESOLVED while the internet is
// up. These look the hosts up through a public DNS and turn the answers into
// --host-resolver-rules, which Chromium applies before its own resolver and any policy.

const publicServers = [['1.1.1.1', '1.0.0.1'], ['8.8.8.8', '8.8.4.4']];

// The first address a public DNS gives for a host, or null when none of them answer.
async function resolvePublic(host) {
  const { Resolver } = require('node:dns').promises;
  for (const servers of publicServers) {
    for (const method of ['resolve4', 'resolve6']) {   // A first, then AAAA for an IPv6-only path
      try {
        const r = new Resolver();
        r.setServers(servers);
        const ips = await r[method](host);
        if (ips && ips.length) return ips[0];
      } catch { /* try the next method, then the next server */ }
    }
  }
  return null;
}

const toRule = (host, ip) => 'MAP ' + host + ' ' + (ip.includes(':') ? '[' + ip + ']' : ip);

// Rules for the hosts a public DNS can resolve, or null when it resolves none of them.
async function resolverRules(hosts) {
  const rules = [];
  for (const host of new Set(hosts)) {
    const ip = await resolvePublic(host);
    if (ip) rules.push(toRule(host, ip));
  }
  return rules.length ? rules.join(',') : null;
}

module.exports = { resolvePublic, toRule, resolverRules };
