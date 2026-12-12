import { describe, expect, it, vi } from "vitest";
import {
  assertPublicHttpUrl,
  assertResolvedPublicHttpUrl,
  fetchRssItems,
  isBlockedIpAddress,
  parseRssOrAtom,
} from "../src/sources/rss.js";

const sampleRss = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0">
  <channel>
    <title>Example Feed</title>
    <item>
      <title>Inside the window</title>
      <link>https://example.com/posts/inside?utm_source=rss</link>
      <pubDate>Mon, 02 Mar 2026 10:00:00 GMT</pubDate>
      <description><![CDATA[A useful summary.]]></description>
    </item>
    <item>
      <title>Outside the window</title>
      <link>https://example.com/posts/outside</link>
      <pubDate>Mon, 01 Jan 2024 10:00:00 GMT</pubDate>
    </item>
  </channel>
</rss>`;

const sampleAtom = `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <title>Atom Example</title>
  <entry>
    <title>Atom inside</title>
    <link href="https://example.com/atom/inside"/>
    <updated>2026-03-03T12:00:00Z</updated>
    <summary>Atom summary</summary>
  </entry>
</feed>`;

describe("parseRssOrAtom", () => {
  const window = {
    since: new Date("2026-03-01T00:00:00.000Z"),
    until: new Date("2026-03-10T00:00:00.000Z"),
  };

  it("parses RSS items and filters by date window", () => {
    const items = parseRssOrAtom(
      sampleRss,
      { id: "example", name: "Example Feed", url: "https://example.com/rss.xml", tags: ["tech"] },
      window,
    );

    expect(items).toHaveLength(1);
    expect(items[0]?.title).toBe("Inside the window");
    expect(items[0]?.canonicalUrl).toBe("https://example.com/posts/inside");
    expect(items[0]?.summary).toContain("useful summary");
    expect(items[0]?.kind).toBe("rss");
  });

  it("parses Atom entries", () => {
    const items = parseRssOrAtom(
      sampleAtom,
      { id: "atom", name: "Atom Example", url: "https://example.com/atom.xml" },
      window,
    );

    expect(items).toHaveLength(1);
    expect(items[0]?.title).toBe("Atom inside");
    expect(items[0]?.canonicalUrl).toBe("https://example.com/atom/inside");
  });

  it("rejects private and non-http URLs", () => {
    expect(() => assertPublicHttpUrl("http://127.0.0.1/feed.xml")).toThrow(/loopback|private/i);
    expect(() => assertPublicHttpUrl("file:///etc/passwd")).toThrow(/non-http/i);
    expect(() => assertPublicHttpUrl("http://192.168.1.10/feed.xml")).toThrow(/private/i);
    expect(isBlockedIpAddress("169.254.169.254")).toBe(true);
    expect(isBlockedIpAddress("::1")).toBe(true);
  });

  it("resolves DNS and rejects hosts that map to private addresses", async () => {
    const lookup = vi.fn().mockResolvedValue([{ address: "10.0.0.5", family: 4 }]);
    await expect(
      assertResolvedPublicHttpUrl("https://evil.example/feed.xml", lookup),
    ).rejects.toThrow(/blocked address/i);
  });

  it("blocks redirects to private hosts after DNS checks", async () => {
    const lookup = vi
      .fn()
      .mockResolvedValueOnce([{ address: "93.184.216.34", family: 4 }])
      .mockResolvedValueOnce([{ address: "127.0.0.1", family: 4 }]);
    const fetchImpl = vi.fn().mockResolvedValueOnce(
      new Response(null, {
        status: 302,
        headers: { location: "http://metadata.example/secret.xml" },
      }),
    );

    const items = await fetchRssItems({
      feeds: [{ id: "safe", name: "Safe", url: "https://example.com/feed.xml" }],
      window: {
        since: new Date("2026-03-01T00:00:00.000Z"),
        until: new Date("2026-03-10T00:00:00.000Z"),
      },
      fetchImpl: fetchImpl as unknown as typeof fetch,
      dnsLookup: lookup,
    });

    expect(items).toEqual([]);
  });
});
