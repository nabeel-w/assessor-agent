/**
 * Parsers for the IP literals the WHATWG URL parser serialises: IPv4 as four decimal octets
 * (`127.0.0.1`, already normalised from forms like `0x7f.1` or `2130706433`) and IPv6 as lowercase
 * hex groups with at most one `::` and no dotted tail (`::ffff:7f00:1`). Anything else is null.
 */

const IPV4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;
const IPV6_GROUP = /^[0-9a-f]{1,4}$/;
const IPV6_GROUPS = 8;

/** The four octets of a dotted-quad IPv4 address. */
export function parseIpv4(text: string): readonly number[] | null {
  const match = IPV4.exec(text);
  if (match === null) return null;
  const octets = match.slice(1).map(Number);
  return octets.every((octet) => octet <= 255) ? octets : null;
}

function parseGroups(part: string): number[] | null {
  if (part === "") return [];
  const groups = part.split(":");
  if (!groups.every((group) => IPV6_GROUP.test(group))) return null;
  return groups.map((group) => Number.parseInt(group, 16));
}

/** The eight 16-bit groups of an IPv6 address written in hex groups, with `::` expanded. */
export function parseIpv6(text: string): readonly number[] | null {
  const halves = text.split("::");
  if (halves.length > 2) return null;
  const head = parseGroups(halves[0] ?? "");
  const tail = halves.length === 2 ? parseGroups(halves[1] ?? "") : [];
  if (head === null || tail === null) return null;
  const missing = IPV6_GROUPS - head.length - tail.length;
  if (halves.length === 2 ? missing < 1 : missing !== 0) return null;
  return [...head, ...Array<number>(missing).fill(0), ...tail];
}
