import { parsePlainHttpUrl } from "@aa/core";
import { parseIpv4, parseIpv6 } from "#src/ip-address.ts";

/**
 * Where a model endpoint's host is. Only `hosted` counts as a hosted provider (Amendment A1):
 * the decision is made from the endpoint's host, never from the provider id.
 */
export type EndpointLocality = "loopback" | "private" | "link-local" | "hosted";

/** IPv4: 127/8 loopback; RFC 1918 private; 169.254/16 link-local; everything else hosted. */
function classifyIpv4([a, b]: readonly number[]): EndpointLocality {
  if (a === 127) return "loopback";
  if (a === 10 || (a === 172 && b !== undefined && b >= 16 && b <= 31)) return "private";
  if (a === 192 && b === 168) return "private";
  if (a === 169 && b === 254) return "link-local";
  return "hosted";
}

const isZero = (groups: readonly number[]) => groups.every((group) => group === 0);

/**
 * IPv6: `::1` loopback; fc00::/7 (unique local) private; fe80::/10 link-local; an IPv4-mapped
 * address (::ffff:0:0/96) as its IPv4 address. Everything else, including `::`, the deprecated
 * IPv4-compatible and site-local forms, NAT64 and 6to4, is hosted.
 */
function classifyIpv6(groups: readonly number[]): EndpointLocality {
  const first = groups[0] ?? 0;
  if (isZero(groups.slice(0, 7)) && groups[7] === 1) return "loopback";
  if ((first & 0xfe00) === 0xfc00) return "private";
  if ((first & 0xffc0) === 0xfe80) return "link-local";
  if (isZero(groups.slice(0, 5)) && groups[5] === 0xffff) {
    const [high = 0, low = 0] = groups.slice(6);
    return classifyIpv4([high >> 8, high & 0xff, low >> 8, low & 0xff]);
  }
  return "hosted";
}

/**
 * The name `localhost` (RFC 6761), with at most one trailing dot, is loopback. Every other name is
 * hosted, `.local`, `.internal` and `*.localhost` included: DNS could send it anywhere.
 */
function classifyName(hostname: string): EndpointLocality {
  const name = hostname.endsWith(".") ? hostname.slice(0, -1) : hostname;
  return name === "localhost" ? "loopback" : "hosted";
}

function classifyHost(hostname: string): EndpointLocality {
  if (hostname.startsWith("[") && hostname.endsWith("]")) {
    const groups = parseIpv6(hostname.slice(1, -1));
    return groups === null ? "hosted" : classifyIpv6(groups);
  }
  const octets = parseIpv4(hostname);
  return octets === null ? classifyName(hostname) : classifyIpv4(octets);
}

/**
 * Classifies a model endpoint's base URL by its host, read with the WHATWG URL parser (the parser
 * the HTTP client uses), so case, trailing dots, ports, IDN and the many IPv4 spellings
 * (`0x7f.1`, `2130706433`) resolve to the address that would be contacted. Anything ambiguous is
 * hosted: a URL that does not parse, is not http(s), or carries a user name, password, query or
 * fragment (which `ModelEndpointUrl` refuses anyway).
 */
export function classifyEndpoint(baseUrl: string): EndpointLocality {
  const url = parsePlainHttpUrl(baseUrl);
  return url === null ? "hosted" : classifyHost(url.hostname);
}

/** True when the endpoint is a hosted provider: its host is not loopback, private or link-local. */
export const isHostedEndpoint = (baseUrl: string): boolean =>
  classifyEndpoint(baseUrl) === "hosted";
