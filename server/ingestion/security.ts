import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

export class SsrfBlockedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SsrfBlockedError";
  }
}

const BLOCKED_HOSTNAMES = new Set([
  "localhost",
  "localhost.localdomain",
  "metadata.google.internal",
  "metadata",
  "169.254.169.254",
  "0.0.0.0",
]);

export function isPrivateOrReservedIp(ip: string): boolean {
  const normalized = ip.trim().toLowerCase();
  const v4Mapped = normalized.startsWith("::ffff:") ? normalized.slice(7) : normalized;
  const version = isIP(v4Mapped);
  if (version === 4) {
    const parts = v4Mapped.split(".").map((n) => Number(n));
    if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
      return true;
    }
    const [a, b] = parts;
    if (a === 0) return true; // 0.0.0.0/8
    if (a === 10) return true; // 10.0.0.0/8
    if (a === 127) return true; // 127.0.0.0/8 loopback
    if (a === 169 && b === 254) return true; // link-local / cloud metadata
    if (a === 172 && b !== undefined && b >= 16 && b <= 31) return true; // 172.16.0.0/12
    if (a === 192 && b === 168) return true; // 192.168.0.0/16
    if (a === 100 && b !== undefined && b >= 64 && b <= 127) return true; // CGNAT 100.64.0.0/10
    if (a >= 224) return true; // multicast/reserved
    return false;
  }

  if (version === 6) {
    if (normalized === "::" || normalized === "::1") return true;
    if (normalized.startsWith("fc") || normalized.startsWith("fd")) return true; // ULA fc00::/7
    if (normalized.startsWith("fe8") || normalized.startsWith("fe9") || normalized.startsWith("fea") || normalized.startsWith("feb")) {
      return true; // link-local fe80::/10
    }
    if (normalized.startsWith("ff")) return true; // multicast
    return false;
  }

  return true;
}

export async function validateOutboundUrl(
  rawUrl: string,
  options: {
    allowDemoLocalHost?: boolean;
    dnsLookup?: (hostname: string) => Promise<Array<{ address: string }>>;
  } = {},
): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new SsrfBlockedError(`Invalid URL: ${rawUrl}`);
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new SsrfBlockedError(`Blocked non-HTTP(S) protocol: ${parsed.protocol}`);
  }

  const host = parsed.hostname.toLowerCase();
  if (!host) {
    throw new SsrfBlockedError("URL missing hostname");
  }

  if (options.allowDemoLocalHost && host === "demo.signalbrief.local") {
    return parsed;
  }

  if (BLOCKED_HOSTNAMES.has(host) || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal")) {
    throw new SsrfBlockedError(`Blocked internal or localhost hostname: ${host}`);
  }

  if (isIP(host) !== 0) {
    if (isPrivateOrReservedIp(host)) {
      throw new SsrfBlockedError(`Blocked private or reserved IP address: ${host}`);
    }
    return parsed;
  }

  const resolver =
    options.dnsLookup ??
    (async (hostname: string) => {
      const results = await lookup(hostname, { all: true });
      return results.map((r) => ({ address: r.address }));
    });

  let records: Array<{ address: string }>;
  try {
    records = await resolver(host);
  } catch (err) {
    throw new SsrfBlockedError(`DNS resolution failed for ${host}: ${err instanceof Error ? err.message : String(err)}`);
  }

  if (!records.length) {
    throw new SsrfBlockedError(`No DNS records resolved for ${host}`);
  }

  for (const rec of records) {
    if (isPrivateOrReservedIp(rec.address)) {
      throw new SsrfBlockedError(`DNS resolved ${host} to blocked private/reserved IP ${rec.address}`);
    }
  }

  return parsed;
}

export interface SafeFetchOptions {
  readonly headers?: Record<string, string>;
  readonly timeoutMs?: number;
  readonly maxBytes?: number;
  readonly maxRedirects?: number;
  readonly fetchImpl?: typeof fetch;
  readonly dnsLookup?: (hostname: string) => Promise<Array<{ address: string }>>;
}

export interface SafeFetchResult {
  readonly status: number;
  readonly finalUrl: string;
  readonly headers: Headers;
  readonly body: Uint8Array;
  readonly notModified: boolean;
}

export async function safeFetch(rawUrl: string, options: SafeFetchOptions = {}): Promise<SafeFetchResult> {
  const timeoutMs = options.timeoutMs ?? 10_000;
  const maxBytes = options.maxBytes ?? 5 * 1024 * 1024;
  const maxRedirects = options.maxRedirects ?? 5;
  const fetchImpl = options.fetchImpl ?? fetch;

  let currentUrl = rawUrl;
  let redirects = 0;

  while (true) {
    const validated = await validateOutboundUrl(currentUrl, { dnsLookup: options.dnsLookup });
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(new Error("Request timed out")), timeoutMs);

    try {
      const response = await fetchImpl(validated.toString(), {
        method: "GET",
        redirect: "manual",
        signal: controller.signal,
        headers: {
          "User-Agent":
            "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
          Accept: "text/html,application/xhtml+xml,application/rss+xml,application/atom+xml,application/xml;q=0.9,*/*;q=0.8",
          "Accept-Language": "en-US,en;q=0.9",
          ...(options.headers ?? {}),
        },
      });

      if (response.status === 304) {
        return {
          status: 304,
          finalUrl: validated.toString(),
          headers: response.headers,
          body: new Uint8Array(),
          notModified: true,
        };
      }

      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get("location");
        if (!location) {
          throw new SsrfBlockedError(`Redirect status ${response.status} missing Location header`);
        }
        redirects++;
        if (redirects > maxRedirects) {
          throw new SsrfBlockedError(`Exceeded maximum redirect count (${maxRedirects})`);
        }
        currentUrl = new URL(location, validated).toString();
        continue;
      }

      const contentLength = response.headers.get("content-length");
      if (contentLength && Number(contentLength) > maxBytes) {
        throw new Error(`Response Content-Length (${contentLength}) exceeds max allowed ${maxBytes} bytes`);
      }

      const reader = response.body?.getReader();
      if (!reader) {
        const buf = new Uint8Array(await response.arrayBuffer());
        if (buf.byteLength > maxBytes) {
          throw new Error(`Response body (${buf.byteLength} bytes) exceeds max allowed ${maxBytes} bytes`);
        }
        return {
          status: response.status,
          finalUrl: validated.toString(),
          headers: response.headers,
          body: buf,
          notModified: false,
        };
      }

      const chunks: Uint8Array[] = [];
      let total = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          total += value.byteLength;
          if (total > maxBytes) {
            await reader.cancel();
            throw new Error(`Response exceeded max allowed ${maxBytes} bytes`);
          }
          chunks.push(value);
        }
      }

      const merged = new Uint8Array(total);
      let offset = 0;
      for (const c of chunks) {
        merged.set(c, offset);
        offset += c.byteLength;
      }

      return {
        status: response.status,
        finalUrl: validated.toString(),
        headers: response.headers,
        body: merged,
        notModified: false,
      };
    } finally {
      clearTimeout(timer);
    }
  }
}
