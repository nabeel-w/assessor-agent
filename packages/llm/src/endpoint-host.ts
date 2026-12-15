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

/** The literal `localhost` stands for, so the adapter never asks a resolver (or DNS) for it. */
export const LOCALHOST_ADDRESS = "127.0.0.1";

/** A host's class and, when local, the IP literal it stands for. */
interface HostClass {
  readonly locality: EndpointLocality;
  readonly address: string;
}

const HOSTED: HostClass = { locality: "hosted", address: "" };

/**
 * Only the exact name `localhost` (the URL parser has already lowercased it) is loopback, and it
 * stands for 127.0.0.1. `localhost.` is hosted: the fully qualified name misses the hosts file
 * and is sent to the network's DNS server, which decides where it goes. Every other name is hosted
 * too, `.local`, `.internal` and `*.localhost` included.
 */
const classifyName = (hostname: string): HostClass =>
  hostname === "localhost" ? { locality: "loopback", address: LOCALHOST_ADDRESS } : HOSTED;

function classifyHost(hostname: string): HostClass {
  if (hostname.startsWith("[") && hostname.endsWith("]")) {
    const address = hostname.slice(1, -1);
    const groups = parseIpv6(address);
    return groups === null ? HOSTED : { locality: classifyIpv6(groups), address };
  }
  const octets = parseIpv4(hostname);
  return octets === null
    ? classifyName(hostname)
    : { locality: classifyIpv4(octets), address: hostname };
}

/**
 * A classified model endpoint. A local one (loopback, private or link-local) carries `address`,
 * the IP literal the adapter must connect to (`127.0.0.1` for `localhost`, `::1` style text for
 * IPv6), and `connectUrl`, the base URL with its host replaced by that literal. The adapter
 * (A1-T2) sends requests to `connectUrl` and never resolves the configured name, so neither the
 * hosts file nor DNS can move a local endpoint off the machine or the LAN.
 */
export type EndpointTarget =
  | { readonly locality: "hosted" }
  | {
      readonly locality: Exclude<EndpointLocality, "hosted">;
      readonly address: string;
      readonly connectUrl: string;
    };

/**
 * Classifies a model endpoint's base URL by its host, read with the WHATWG URL parser (the parser
 * the HTTP client uses), so case, ports, IDN and the many IPv4 spellings (`0x7f.1`, `2130706433`)
 * resolve to the address that would be contacted. Only IP literals in the loopback, private and
 * link-local ranges and the exact name `localhost` are local; anything else, or anything
 * ambiguous, is hosted: a URL that does not parse, is not http(s), or carries a user name,
 * password, query or fragment (which `ModelEndpointUrl` refuses anyway).
 */
export function describeEndpoint(baseUrl: string): EndpointTarget {
  const url = parsePlainHttpUrl(baseUrl);
  const host = url === null ? HOSTED : classifyHost(url.hostname);
  if (url === null || host.locality === "hosted") return { locality: "hosted" };
  url.hostname = host.address.includes(":") ? `[${host.address}]` : host.address;
  return { locality: host.locality, address: host.address, connectUrl: url.href };
}

/** The endpoint's class alone; see `describeEndpoint`. */
export const classifyEndpoint = (baseUrl: string): EndpointLocality =>
  describeEndpoint(baseUrl).locality;

/** True when the endpoint is a hosted provider: its host is not loopback, private or link-local. */
export const isHostedEndpoint = (baseUrl: string): boolean =>
  classifyEndpoint(baseUrl) === "hosted";
