import { describe, expect, test } from "bun:test";
import fc from "fast-check";
import {
  classifyEndpoint,
  describeEndpoint,
  type EndpointLocality,
  isHostedEndpoint,
  LOCALHOST_ADDRESS,
} from "#src/endpoint-host.ts";
import { parseIpv4, parseIpv6 } from "#src/ip-address.ts";

const CASES: ReadonlyArray<readonly [string, EndpointLocality]> = [
  // IPv4 loopback, including the spellings the URL parser normalises.
  ["http://127.0.0.1:8080/v1", "loopback"],
  ["http://127.255.255.254/", "loopback"],
  ["http://127.1/", "loopback"],
  ["http://0x7f.1/", "loopback"],
  ["http://0177.0.0.1/", "loopback"],
  ["http://2130706433/", "loopback"],
  ["http://127.0.0.1./v1", "loopback"],
  ["http://１２７.０.０.１/", "loopback"],
  // RFC 1918 and its edges.
  ["http://10.0.0.1/", "private"],
  ["http://10.255.255.255/", "private"],
  ["http://172.16.0.1/", "private"],
  ["http://172.31.255.255/", "private"],
  ["http://172.15.255.255/", "hosted"],
  ["http://172.32.0.1/", "hosted"],
  ["http://192.168.1.20:11434/v1", "private"],
  ["http://192.169.0.1/", "hosted"],
  ["http://11.0.0.1/", "hosted"],
  // IPv4 link-local, and ranges that are neither (ambiguous counts as hosted).
  ["http://169.254.1.1/", "link-local"],
  ["http://169.253.1.1/", "hosted"],
  ["http://0.0.0.0/", "hosted"],
  ["http://0/", "hosted"],
  ["http://100.64.0.1/", "hosted"],
  ["http://255.255.255.255/", "hosted"],
  ["http://8.8.8.8/", "hosted"],
  // IPv6 loopback, link-local and unique local.
  ["http://[::1]:8080/v1", "loopback"],
  ["http://[0:0:0:0:0:0:0:1]/", "loopback"],
  ["http://[::]/", "hosted"],
  ["http://[::2]/", "hosted"],
  ["http://[fe80::1]/", "link-local"],
  ["http://[FEBF::1]/", "link-local"],
  ["http://[fec0::1]/", "hosted"],
  ["http://[fc00::1]/", "private"],
  ["http://[fd12:3456:789a::1]/", "private"],
  ["http://[fe00::1]/", "hosted"],
  ["http://[2001:db8::1]/", "hosted"],
  ["http://[2606:4700::1111]/", "hosted"],
  // IPv4-mapped IPv6 takes the IPv4 address's class; other embeddings stay hosted.
  ["http://[::ffff:127.0.0.1]/", "loopback"],
  ["http://[::FFFF:7f00:1]/", "loopback"],
  ["http://[::ffff:10.0.0.1]/", "private"],
  ["http://[::ffff:192.168.0.1]/", "private"],
  ["http://[::ffff:169.254.0.1]/", "link-local"],
  ["http://[::ffff:8.8.8.8]/", "hosted"],
  ["http://[::127.0.0.1]/", "hosted"],
  ["http://[64:ff9b::7f00:1]/", "hosted"],
  ["http://[2002:7f00:1::]/", "hosted"],
  ["http://[::ffff:0:7f00:1]/", "hosted"],
  // Names: only `localhost` itself, any case. `localhost.` misses the hosts file and goes to DNS.
  ["http://localhost:11434/v1", "loopback"],
  ["http://LOCALHOST/", "loopback"],
  ["http://ｌｏｃａｌｈｏｓｔ/", "loopback"],
  ["http://localhost./", "hosted"],
  ["http://LocalHost.:8080/", "hosted"],
  ["http://localhost%2e/", "hosted"],
  ["http://localhost../", "hosted"],
  ["http://api.localhost/", "hosted"],
  ["http://localhost.example.com/", "hosted"],
  ["http://localhost-1/", "hosted"],
  ["http://printer.local/", "hosted"],
  ["http://llm.internal/", "hosted"],
  ["http://xn--lcalhost-ova/", "hosted"],
  ["https://api.openai.com/v1", "hosted"],
  ["https://openrouter.ai/api/v1", "hosted"],
  // Userinfo, query, fragment, other schemes and junk are ambiguous: hosted.
  ["http://evil.example@127.0.0.1/", "hosted"],
  ["http://127.0.0.1@evil.example/", "hosted"],
  ["http://user:pass@localhost/", "hosted"],
  ["http://127.0.0.1/?x=1", "hosted"],
  ["http://127.0.0.1/#x", "hosted"],
  ["ftp://127.0.0.1/", "hosted"],
  ["ws://127.0.0.1/", "hosted"],
  ["file:///tmp/x", "hosted"],
  ["127.0.0.1:8080", "hosted"],
  ["localhost", "hosted"],
  ["", "hosted"],
  ["http://[::1/", "hosted"],
  ["http://127.0.0.1:99999/", "hosted"],
  ["http://256.0.0.1/", "hosted"],
];

describe("classifyEndpoint", () => {
  test.each(CASES)("%p is %p", (url, locality) => {
    expect(classifyEndpoint(url)).toBe(locality);
    expect(isHostedEndpoint(url)).toBe(locality === "hosted");
  });

  test("ports do not change the class", () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 65535 }), (port) => {
        expect(classifyEndpoint(`http://127.0.0.1:${port}/v1`)).toBe("loopback");
        expect(classifyEndpoint(`https://api.openai.com:${port}/v1`)).toBe("hosted");
      }),
    );
  });

  const octet = fc.integer({ min: 0, max: 255 });
  const isLocal = ([a, b]: number[]) =>
    a === 127 ||
    a === 10 ||
    (a === 172 && (b ?? 0) >= 16 && (b ?? 0) <= 31) ||
    (a === 192 && b === 168) ||
    (a === 169 && b === 254);

  test("an IPv4 address is local exactly in the loopback, RFC 1918 and link-local ranges", () => {
    fc.assert(
      fc.property(fc.array(octet, { minLength: 4, maxLength: 4 }), (octets) => {
        const dotted = octets.join(".");
        const hosted = !isLocal(octets);
        expect(isHostedEndpoint(`http://${dotted}/`)).toBe(hosted);
        const [a = 0, b = 0, c = 0, d = 0] = octets;
        const mapped = `::ffff:${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`;
        expect(classifyEndpoint(`http://[${mapped}]/`)).toBe(classifyEndpoint(`http://${dotted}/`));
        expect(
          isHostedEndpoint(`http://${(a * 2 ** 24 + b * 2 ** 16 + c * 256 + d).toString()}/`),
        ).toBe(hosted);
      }),
    );
  });

  test("a DNS name other than localhost is always hosted", () => {
    const label = fc.stringMatching(/^[a-z0-9]([a-z0-9-]{0,10}[a-z0-9])?$/);
    fc.assert(
      fc.property(fc.array(label, { minLength: 1, maxLength: 4 }), (labels) => {
        const name = labels.join(".");
        fc.pre(name !== "localhost" && !/^[0-9.]+$/.test(name) && !/^0x/.test(labels.at(-1) ?? ""));
        fc.pre(!/^\d+$/.test(labels.at(-1) ?? ""));
        expect(classifyEndpoint(`https://${name}/v1`)).toBe("hosted");
      }),
    );
  });
});

describe("describeEndpoint", () => {
  test.each([
    ["http://localhost:11434/v1", "127.0.0.1", "http://127.0.0.1:11434/v1"],
    ["http://LOCALHOST/", "127.0.0.1", "http://127.0.0.1/"],
    ["http://0x7f.1:8080/v1", "127.0.0.1", "http://127.0.0.1:8080/v1"],
    ["http://[::1]:8080/v1", "::1", "http://[::1]:8080/v1"],
    ["http://[0:0:0:0:0:0:0:1]/", "::1", "http://[::1]/"],
    ["http://192.168.1.20:8000/v1", "192.168.1.20", "http://192.168.1.20:8000/v1"],
    ["http://[fe80::1]/v1", "fe80::1", "http://[fe80::1]/v1"],
  ])("%p connects to the literal %p", (url, address, connectUrl) => {
    expect(describeEndpoint(url)).toMatchObject({ address, connectUrl });
  });

  test("localhost stands for the IPv4 loopback literal", () => {
    expect(LOCALHOST_ADDRESS).toBe("127.0.0.1");
  });

  test("a hosted endpoint carries no address", () => {
    for (const url of ["https://api.openai.com/v1", "http://localhost./", "not a url"]) {
      expect(describeEndpoint(url)).toEqual({ locality: "hosted" });
    }
  });

  test.each(CASES.filter(([, locality]) => locality !== "hosted"))(
    "%p: the connect URL's host is an IP literal of the same class, so nothing is resolved",
    (url, locality) => {
      const target = describeEndpoint(url);
      if (target.locality === "hosted") throw new Error("expected a local endpoint");
      const host = new URL(target.connectUrl).hostname;
      const literal = host.startsWith("[") ? parseIpv6(host.slice(1, -1)) : parseIpv4(host);
      expect(literal).not.toBeNull();
      expect(describeEndpoint(target.connectUrl)).toEqual({ ...target, locality });
      expect(new URL(target.connectUrl).pathname).toBe(new URL(url).pathname);
    },
  );
});

describe("IP literal parsers", () => {
  test.each([
    ["127.0.0.1", [127, 0, 0, 1]],
    ["255.255.255.255", [255, 255, 255, 255]],
  ])("parseIpv4(%p)", (text, octets) => {
    expect(parseIpv4(text)).toEqual(octets);
  });

  test.each(["256.0.0.1", "1.2.3", "1.2.3.4.5", "a.b.c.d", "1.2.3.4 ", "1234.0.0.1"])(
    "parseIpv4 refuses %p",
    (text) => expect(parseIpv4(text)).toBeNull(),
  );

  test.each([
    ["::", [0, 0, 0, 0, 0, 0, 0, 0]],
    ["::1", [0, 0, 0, 0, 0, 0, 0, 1]],
    ["fe80::", [0xfe80, 0, 0, 0, 0, 0, 0, 0]],
    ["1:2:3:4:5:6:7:8", [1, 2, 3, 4, 5, 6, 7, 8]],
    ["::ffff:7f00:1", [0, 0, 0, 0, 0, 0xffff, 0x7f00, 1]],
  ])("parseIpv6(%p)", (text, groups) => {
    expect(parseIpv6(text)).toEqual(groups);
  });

  test.each([
    "",
    ":1",
    "1:",
    "1::2::3",
    "1:2:3:4:5:6:7",
    "1:2:3:4:5:6:7:8:9",
    "1:2:3:4::5:6:7:8",
    "12345::",
    "g::",
    "::1.2.3.4",
  ])("parseIpv6 refuses %p", (text) => expect(parseIpv6(text)).toBeNull());
});
