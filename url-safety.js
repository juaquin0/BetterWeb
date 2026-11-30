// Keeps the scanner on the public web: http/https only, no localhost or private IPs.
const dns = require('dns');
const http = require('http');
const net = require('net');

class UserError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

const blocked = new net.BlockList();
[
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8],
  ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24],
  ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24],
  ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4]
].forEach(([ip, bits]) => blocked.addSubnet(ip, bits, 'ipv4'));
// Ranges inside global IPv6 space that are documentation or can tunnel to IPv4.
[['2001::', 32], ['2001:db8::', 32], ['2002::', 16]]
  .forEach(([ip, bits]) => blocked.addSubnet(ip, bits, 'ipv6'));

const globalV6 = new net.BlockList();
globalV6.addSubnet('2000::', 3, 'ipv6');

function isPublicIp(ip) {
  const family = net.isIP(ip);
  if (family === 4) return !blocked.check(ip, 'ipv4');
  // Anything outside 2000::/3 (loopback, link-local, IPv4-mapped...) is not public.
  if (family === 6) return globalV6.check(ip, 'ipv6') && !blocked.check(ip, 'ipv6');
  return false;
}

function cleanHost(hostname) {
  return hostname.replace(/^\[|\]$/g, '').replace(/\.$/, '').toLowerCase();
}

const PRIVATE_MESSAGE = 'That address is on a private or local network. Please enter a public website URL.';

// Resolve a host to public IP addresses only, or throw.
async function resolvePublic(hostname) {
  const host = cleanHost(hostname);
  if (host === 'localhost' || host.endsWith('.localhost')) throw new UserError(PRIVATE_MESSAGE);
  if (net.isIP(host)) {
    if (!isPublicIp(host)) throw new UserError(PRIVATE_MESSAGE);
    return [{ address: host, family: net.isIP(host) }];
  }
  let addresses;
  try {
    addresses = await dns.promises.lookup(host, { all: true });
  } catch {
    throw new UserError("We couldn't find that website. Check the address for typos.");
  }
  if (!addresses.length || !addresses.every(a => isPublicIp(a.address))) {
    throw new UserError(PRIVATE_MESSAGE);
  }
  return addresses;
}

async function validateUrl(input) {
  if (typeof input !== 'string' || !input.trim() || input.length > 2048) {
    throw new UserError('Please enter a website URL, such as https://example.com.');
  }
  let url;
  try {
    url = new URL(input.trim());
  } catch {
    throw new UserError("That doesn't look like a valid URL. Include https:// at the start.");
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new UserError('Only http and https URLs can be scanned.');
  }
  if (url.username || url.password) {
    throw new UserError('URLs containing a username or password are not allowed.');
  }
  await resolvePublic(url.hostname);
  return url.href;
}

// All browser traffic goes through this proxy. It connects only to IPs it has just
// checked, so redirects, page requests and DNS changes can't reach private networks.
async function startSafeProxy() {
  const sockets = new Set();

  async function connectPublic(host, port) {
    const addresses = await resolvePublic(host);
    return net.connect({
      host: cleanHost(host),
      port,
      lookup: (_h, opts, cb) => opts.all
        ? cb(null, addresses)
        : cb(null, addresses[0].address, addresses[0].family)
    });
  }

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url);
      if (url.protocol !== 'http:') throw new Error('unsupported');
      const upstreamSocket = await connectPublic(url.hostname, Number(url.port) || 80);
      const upstream = http.request({
        createConnection: () => upstreamSocket,
        method: req.method,
        path: url.pathname + url.search,
        headers: { ...req.headers, host: url.host, connection: 'close' }
      }, up => {
        up.on('error', () => res.destroy());
        try {
          res.writeHead(up.statusCode, up.headers);
        } catch {
          // A malformed status or header from the site must not crash the server.
          upstream.destroy();
          res.destroy();
          return;
        }
        up.pipe(res);
      });
      upstream.on('error', () => res.destroy());
      res.on('close', () => upstreamSocket.destroy());
      req.pipe(upstream);
    } catch {
      res.destroy();
    }
  });

  server.on('connect', async (req, client, head) => {
    client.on('error', () => client.destroy());
    try {
      const target = new URL(`http://${req.url}`);
      const upstream = await connectPublic(target.hostname, Number(target.port) || 80);
      upstream.on('error', () => client.destroy());
      upstream.on('close', () => client.destroy());
      client.on('close', () => upstream.destroy());
      upstream.on('connect', () => {
        client.write('HTTP/1.1 200 Connection Established\r\n\r\n');
        if (head.length) upstream.write(head);
        upstream.pipe(client);
        client.pipe(upstream);
      });
    } catch {
      client.end('HTTP/1.1 403 Forbidden\r\n\r\n');
    }
  });

  server.on('connection', socket => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
  });

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  return {
    server: `http://127.0.0.1:${server.address().port}`,
    close: () => {
      sockets.forEach(s => s.destroy());
      server.close();
    }
  };
}

module.exports = { UserError, isPublicIp, validateUrl, startSafeProxy };
