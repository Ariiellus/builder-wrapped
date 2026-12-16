import { gzipSync } from "node:zlib";
import { describe, expect, it, vi } from "vitest";
import { EXAMPLE_SCRIPT } from "../example-script";
import { clearShareUrl, createShareUrl, decodeShareHash } from "../export";

const base = "https://example.com/?lang=en&year=2025";
const script = { ...EXAMPLE_SCRIPT, creator: "Ártur · 改訂 🎉" };
const legacyHash = `#story=${Buffer.from(JSON.stringify(script)).toString("base64url")}`;

describe("story share URLs", () => {
  it("copies a shorter fragment and preserves edited Unicode when decoding it", async () => {
    const url = await createShareUrl(script, base);
    const hash = new URL(url).hash;
    expect(hash).toMatch(/^#story=gz\./);
    expect(hash.length).toBeLessThan(legacyHash.length);
    expect(url.split("#")[0]).toBe(base);
    await expect(decodeShareHash(hash)).resolves.toEqual(script);
  });

  it("supports previously copied links and browsers without compression", async () => {
    vi.stubGlobal("CompressionStream", undefined);
    try {
      await expect(createShareUrl(script, base)).resolves.toBe(base + legacyHash);
      await expect(decodeShareHash(legacyHash)).resolves.toEqual(script);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("rejects an oversized decoded story before parsing it", async () => {
    const payload = gzipSync(" ".repeat(150_001)).toString("base64url");
    await expect(decodeShareHash(`#story=gz.${payload}`)).rejects.toThrow("This story link is too large.");
  });

  it("reports unsupported compressed links but still opens legacy links", async () => {
    vi.stubGlobal("DecompressionStream", undefined);
    try {
      const payload = gzipSync(JSON.stringify(script)).toString("base64url");
      await expect(decodeShareHash(`#story=gz.${payload}`)).rejects.toThrow("This browser cannot open compressed story links.");
      await expect(decodeShareHash(legacyHash)).resolves.toEqual(script);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("does not open a private story in either link format", async () => {
    const privateScript = JSON.stringify({ ...script, containsPrivateActivity: true });
    await expect(decodeShareHash(`#story=${Buffer.from(privateScript).toString("base64url")}`)).resolves.toBeNull();
    await expect(decodeShareHash(`#story=gz.${gzipSync(privateScript).toString("base64url")}`)).resolves.toBeNull();
  });

  it("removes only the story parameter when starting again", () => {
    expect(clearShareUrl(base + legacyHash)).toBe(base);
    expect(clearShareUrl(`${base}${legacyHash}&other=1`)).toBe(`${base}#other=1`);
    expect(clearShareUrl(`${base}#form`)).toBe(`${base}#form`);
  });
});
