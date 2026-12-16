/**
 * The invented organisation behind the evaluation pack. Everything here is made up for testing:
 * the organisation, its people, systems and hosts. Addresses use reserved names and ranges only,
 * so nothing in the pack can point at a real party: e-mail and web names under `.example`
 * (RFC 2606), IPv4 addresses in the documentation ranges (RFC 5737) and telephone numbers in the
 * ranges ACMA sets aside for fiction. The pack is the only material ever sent to a hosted model
 * in evaluation runs, so synthetic.test.ts checks every file against these rules.
 */

export const ORG = "Quillfeather Synthetic Services";
export const ORG_SHORT = "QSS";
export const SYSTEM = "QSS Case Platform";
export const DOMAIN = "qss.example";

/** The first line of every document in the pack. */
export const BANNER =
  "SYNTHETIC EVALUATION DATA - fictional organisation, not real client information";

/** The date the synthetic assessment is run on; currency is judged against it (FR-41). */
export const ASSESSMENT_DATE = "2026-11-30";

export interface Person {
  readonly name: string;
  readonly role: string;
}

export const PEOPLE = {
  ciso: { name: "Morgan Ashdown", role: "Chief Information Security Officer" },
  owner: { name: "Riley Tanaka-Brooks", role: "System Owner" },
  opsManager: { name: "Sam Okonkwo-Vale", role: "IT Operations Manager" },
  seniorAdmin: { name: "Jamie Fairweather", role: "Senior Systems Administrator" },
  admin: { name: "Casey Lindqvist", role: "Systems Administrator" },
  network: { name: "Drew Moreau-Patel", role: "Network Engineer" },
  serviceDesk: { name: "Alex Rennick", role: "Service Desk Lead" },
  analyst: { name: "Taylor Brandvold", role: "Security Analyst" },
  hr: { name: "Jordan Whitlock", role: "People and Culture Manager" },
  risk: { name: "Quinn Halloran", role: "Risk Manager" },
} as const satisfies Record<string, Person>;

/** Staff named in tickets and registers beyond the key roles above. */
export const STAFF = [
  "Avery Calloway",
  "Blake Dunmore",
  "Cameron Ellery",
  "Dakota Fenwick",
  "Emerson Gale",
  "Finley Harrowgate",
  "Harper Ingleby",
  "Indigo Jarrow",
  "Kai Lockridge",
  "Logan Merriweather",
  "Marlowe Nettleford",
  "Noa Ormsby",
  "Oakley Pemberton",
  "Parker Quenby",
  "Reese Saltonstall",
  "Rowan Thistlewood",
  "Sage Underhill",
  "Skyler Vantongeren",
  "Tatum Wexcombe",
  "Wren Yarborough",
] as const;

/** `first.last@qss.example` for a person's name. */
export const emailOf = (name: string): string =>
  `${name
    .toLowerCase()
    .replace(/[^a-z ]/g, "")
    .replace(/ /g, ".")}@${DOMAIN}`;

/** An address in the RFC 5737 documentation range 198.51.100.0/24. */
export const internalIp = (host: number): string => `198.51.100.${host}`;

/** An address in the RFC 5737 documentation range 203.0.113.0/24, for internet-facing hosts. */
export const publicIp = (host: number): string => `203.0.113.${host}`;

/** A deterministic pseudo-random generator (mulberry32), so the pack is the same on every build. */
export function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** `date` (YYYY-MM-DD) moved by `days`. */
export const addDays = (date: string, days: number): string =>
  Temporal.PlainDate.from(date).add({ days }).toString();

/** Days from `from` to `to`, both YYYY-MM-DD. */
export const daysBetween = (from: string, to: string): number =>
  Temporal.PlainDate.from(from).until(Temporal.PlainDate.from(to), { largestUnit: "days" }).days;

/** A number with leading zeros, for ticket and host numbers. */
export const pad = (value: number, width: number): string => String(value).padStart(width, "0");
