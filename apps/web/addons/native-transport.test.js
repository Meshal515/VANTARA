import { createStremioAdapter } from "./adapters/stremio.js";
import { it, expect } from "vitest";
import { createNativeTransport } from "./native-transport.js";
it("uses only the native bridge and cancels the actual request on playback abort", async () => {
  let args, cancelled, finish;
  const plugin = {
    request: (a) => {
      args = a;
      return new Promise((r) => (finish = r));
    },
    cancel: async (a) => {
      cancelled = a.requestId;
    },
  };
  const transport = createNativeTransport(plugin),
    c = new AbortController();
  const done = transport
    .json("https://addon.test/config/manifest.json", { signal: c.signal })
    .catch((e) => e.name);
  await Promise.resolve();
  c.abort();
  finish({ text: "{}" });
  expect(await done).toBe("AbortError");
  expect(cancelled).toBe(args.requestId);
  expect(args.url).toContain("/config/");
});
it("never falls back to browser fetch if the native plugin is absent", () =>
  expect(() => createNativeTransport(null)).toThrow());
it("tells a removed addon, a busy site and a deadline apart, as the web transport does", async () => {
  const failing = (error) => createNativeTransport({ request: async () => { throw error; }, cancel: async () => {} }).json("https://addon.test/manifest.json").catch((e) => e);
  const native = (code, data) => Object.assign(new Error("تعذّر طلب الإضافة"), { code, data });
  expect(await failing(native("ADDON_HTTP", { status: 404, retryAfter: null }))).toMatchObject({ status: 404 });
  expect(await failing(native("ADDON_HTTP", { status: 429, retryAfter: "120" }))).toMatchObject({ status: 429, retryAfter: "120" });
  expect((await failing(native("ADDON_TIMEOUT"))).name).toBe("TimeoutError");
  const older = await failing(new Error("تعذّر طلب الإضافة"));
  expect(older.status).toBeUndefined();
  expect(older.name).toBe("Error");
});
it("a site that waits for the user keeps its name all the way to the screen", async () => {
  const refused = Object.assign(new Error("x"), { code: "VERIFICATION_REQUIRED", data: { needsHuman: true, verificationHost: "addon.test" } });
  const transport = createNativeTransport({ request: async () => { throw refused; }, cancel: async () => {} });
  const adapter = createStremioAdapter({ manifest: { key: "x", types: ["movie"], resources: ["stream"], catalogs: [] }, manifestUrl: "https://addon.test/manifest.json", transport });
  expect(await adapter.streams({ type: "movie", videoId: "tt1" }).catch((e) => e)).toMatchObject({ code: "VERIFICATION_REQUIRED", needsHuman: true, verificationHost: "addon.test" });
});
