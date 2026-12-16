/**
 * Shared network & URL safety helpers for blocking cloud metadata endpoints,
 * loopback/private ranges, and IPv4-mapped IPv6 bypasses across browser
 * navigation, upstream proxy validation, load testing, and API fuzzing.
 */

function stripBrackets(hostname: string): string {
  const lower = hostname.trim().toLowerCase();
  return lower.startsWith('[') && lower.endsWith(']') ? lower.slice(1, -1) : lower;
}

/**
 * Checks whether an IPv4 dotted-quad string falls in a loopback, private,
 * CGNAT, unspecified, or link-local range.
 */
export function isPrivateOrBlockedIpv4(ip: string): boolean {
  const parts = ip.trim().split('.');
  if (parts.length !== 4) return false;
  const nums = parts.map((p) => (/^\d{1,3}$/.test(p) ? Number(p) : NaN));
  if (nums.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return false;
  }
  const [a, b] = nums;
  if (a === 0) return true; // 0.0.0.0/8 unspecified
  if (a === 10) return true; // 10.0.0.0/8 RFC1918
  if (a === 127) return true; // 127.0.0.0/8 loopback
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local & cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12 RFC1918
  if (a === 192 && b === 168) return true; // 192.168.0.0/16 RFC1918
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
  return false;
}

/**
 * Extracts an IPv4 dotted-quad string from an IPv4-mapped IPv6 address.
 * Handles both dotted form (`::ffff:127.0.0.1`) and URL-normalized hex form (`::ffff:7f00:1`).
 */
export function extractIpv4FromMappedIpv6(hostname: string): string | null {
  const bare = stripBrackets(hostname);
  if (!bare.startsWith('::ffff:')) return null;
  const tail = bare.slice('::ffff:'.length);
  if (tail.includes('.')) {
    return tail;
  }
  const hexMatch = tail.match(/^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
  if (!hexMatch) return null;
  const hi = parseInt(hexMatch[1], 16);
  const lo = parseInt(hexMatch[2], 16);
  return `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
}

/**
 * Returns true if the hostname points to a known cloud instance metadata endpoint
 * (AWS/GCP/Azure link-local IPv4, IPv4-mapped IPv6, GCP metadata hostname, or AWS IPv6 IMDS).
 */
export function isMetadataHost(hostname: string): boolean {
  const bare = stripBrackets(hostname);
  if (!bare) return false;
  if (
    bare === '169.254.169.254' ||
    bare === 'metadata.google.internal' ||
    bare === 'metadata.goog' ||
    bare === 'fd00:ec2::254'
  ) {
    return true;
  }
  const mappedV4 = extractIpv4FromMappedIpv6(bare);
  return mappedV4 === '169.254.169.254';
}

/**
 * Returns true if the hostname is a loopback, private RFC1918, link-local,
 * internal domain, IPv6 ULA/loopback, IPv4-mapped private IPv6, or cloud metadata address.
 */
export function isPrivateOrBlockedHost(hostname: string): boolean {
  const bare = stripBrackets(hostname);
  if (!bare) return true;

  if (isMetadataHost(bare)) return true;

  if (
    bare === 'localhost' ||
    bare.endsWith('.localhost') ||
    bare.endsWith('.internal') ||
    bare.endsWith('.local') ||
    bare === '::1' ||
    bare === '::' ||
    bare.startsWith('fe80:') ||
    bare.startsWith('fc') ||
    bare.startsWith('fd')
  ) {
    return true;
  }

  if (isPrivateOrBlockedIpv4(bare)) {
    return true;
  }

  const mappedV4 = extractIpv4FromMappedIpv6(bare);
  if (mappedV4 && isPrivateOrBlockedIpv4(mappedV4)) {
    return true;
  }

  return false;
}
