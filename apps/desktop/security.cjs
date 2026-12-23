const path = require('node:path');

function isAppFrame(value) {
  try {
    const u = new URL(value);
    return u.protocol === 'vantara:' && u.hostname === 'app' && !u.username && !u.password && !u.port;
  } catch { return false; }
}

function assetPath(root, value) {
  if (!isAppFrame(value)) throw new Error('أصل الأصول المحلية غير مسموح');
  const u = new URL(value);
  const relative = decodeURIComponent(u.pathname).replaceAll('\\', '/');
  if (relative.includes('\0') || relative.split('/').includes('..')) throw new Error('مسار ملف غير مسموح');
  const base = path.resolve(root);
  const result = path.resolve(base, `.${relative === '/' ? '/index.html' : relative}`);
  const norm = (p) => (process.platform === 'win32' ? p.toLowerCase() : p);
  if (!norm(result).startsWith(norm(base + path.sep))) throw new Error('مسار خارج الحزمة');
  return result;
}

function isPrivateHost(host) {
  const h = String(host ?? '').trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!h || h === 'localhost' || h === '0.0.0.0' || h === '::' || h === '::1') return true;
  if (/(?:^|\.)(localhost|local|internal|lan|home|arpa)$/i.test(h)) return true;
  // IPv4 private / loopback / link-local / CGNAT / reserved
  const ipv4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(h);
  if (ipv4) {
    const [a, b, c] = [Number(ipv4[1]), Number(ipv4[2]), Number(ipv4[3])];
    if (a === 0 || a === 10 || a === 127 || a >= 240) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 192 && b === 0 && c === 0) return true;
    if (a === 198 && (b === 18 || b === 19)) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
  }
  // IPv6 ULA (fc00::/7), link-local وsite-local القديم (fe80::/9)، multicast (ff00::/8)، discard (100::/64)، توثيق (2001:db8::/32)، IPv4-mapped (::ffff:), IPv4-compatible (::a.b.c.d / ::xxxx:yyyy), NAT64 (64:ff9b::)
  if (h.includes(':')) {
    if (/^(?:fc|fd|fe[89a-f]|ff|100::|2001:0?db8:|::ffff:|::[0-9a-f]{1,4}:[0-9a-f]{1,4}$|::\d+\.\d+\.\d+\.\d+$|64:ff9b:|0*:0*:0*:0*:0*:0*:0*:0*1?$)/i.test(h)) return true;
  }
  return false;
}

function assertPublicHttpsUrl(value) {
  const u = new URL(value);
  if (u.protocol !== 'https:' || u.username || u.password || isPrivateHost(u.hostname)) {
    throw new Error('إعداد الإضافة يحتاج رابط HTTPS عامًا وصالحًا');
  }
  return u;
}

function configuredAddonUrl(value) {
  if (typeof value !== 'string' || value.length > 16000 || !/^stremio:\/\//i.test(value)) throw new Error('رابط إعداد غير صالح');
  const u = new URL(value.replace(/^stremio:/i, 'https:'));
  if (u.username || u.password || u.port || !/^([a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z][a-z0-9-]*$/i.test(u.hostname) || isPrivateHost(u.hostname) || !/\/manifest\.json\/?$/.test(u.pathname)) throw new Error('رابط إضافة غير مسموح');
  u.hash = '';
  return u.href;
}

module.exports = { assetPath, isAppFrame, configuredAddonUrl, assertPublicHttpsUrl, isPrivateHost };
