import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

import * as metadata from "../app/api/_lib/videoLinkMetadata.ts";

const root = process.cwd();
const read = (p: string) => fs.readFileSync(path.join(root, p), "utf8");

const VIDEO = "https://www.tiktok.com/@scout2015/video/6718335390845095173";

/** Fake fetch: a map of URL → redirect target (or a status), recording every request. */
function fakeFetch(routes: Record<string, string | number>) {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const impl = async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    const target = routes[url];
    if (target === undefined) return new Response("not found", { status: 404 });
    if (typeof target === "number") return new Response("", { status: target });
    return new Response("<html>redirect</html>", { status: 302, headers: { location: target } });
  };
  return { impl, calls };
}

test("vm.tiktok.com short link → /@user/video/<id>", async () => {
  const { impl, calls } = fakeFetch({ "https://vm.tiktok.com/ZMabc123/": `${VIDEO}?_r=1&u_code=x` });
  assert.equal(await metadata.resolveTikTokShortLink("https://vm.tiktok.com/ZMabc123/", { fetchImpl: impl }), VIDEO);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].init.redirect, "manual", "redirects are followed manually");
});

test("vt.tiktok.com short link → /t/ hop → video (relative Location)", async () => {
  const { impl, calls } = fakeFetch({
    "https://vt.tiktok.com/ZSxyz789/": "https://www.tiktok.com/t/ZTqwe456/",
    "https://www.tiktok.com/t/ZTqwe456/": "/@scout2015/video/6718335390845095173?is_from_webapp=1",
  });
  assert.equal(await metadata.resolveTikTokShortLink(" https://vt.tiktok.com/ZSxyz789/ ", { fetchImpl: impl }), VIDEO);
  assert.equal(calls.length, 2);
});

test("www.tiktok.com/t/<code> short link → video (m.tiktok.com target normalized)", async () => {
  const { impl } = fakeFetch({ "https://www.tiktok.com/t/ZTabc999/": "https://m.tiktok.com/@scout2015/video/6718335390845095173" });
  assert.equal(await metadata.resolveTikTokShortLink("https://www.tiktok.com/t/ZTabc999/", { fetchImpl: impl }), VIDEO);
  const parsed = await metadata.parseVideoUrlResolvingTikTokShortLinks("https://www.tiktok.com/t/ZTabc999/", { fetchImpl: impl });
  assert.ok(parsed && !("shortLinkUnresolved" in parsed));
  assert.equal(parsed.provider, "tiktok");
  assert.equal(parsed.videoId, "6718335390845095173");
});

test("too many redirects (> 3 hops) → rejected", async () => {
  const { impl, calls } = fakeFetch({
    "https://vt.tiktok.com/AAAA1111/": "https://vt.tiktok.com/BBBB2222/",
    "https://vt.tiktok.com/BBBB2222/": "https://vt.tiktok.com/CCCC3333/",
    "https://vt.tiktok.com/CCCC3333/": "https://vt.tiktok.com/DDDD4444/",
    "https://vt.tiktok.com/DDDD4444/": VIDEO,
  });
  assert.equal(await metadata.resolveTikTokShortLink("https://vt.tiktok.com/AAAA1111/", { fetchImpl: impl }), null);
  assert.equal(calls.length, 3, "never more than 3 requests");
});

test("redirect to a non-TikTok host (or http / port / credentials) → rejected, never fetched", async () => {
  for (const evil of [
    "https://evil.com/@scout2015/video/6718335390845095173",
    "https://tiktok.com.evil.com/@a/video/123",
    "https://eviltiktok.com/@a/video/123",
    "http://www.tiktok.com/@scout2015/video/6718335390845095173",
    "https://www.tiktok.com:8443/@scout2015/video/6718335390845095173",
    "https://user:pw@www.tiktok.com/@scout2015/video/6718335390845095173",
    "https://169.254.169.254/latest/meta-data/",
    "javascript:alert(1)",
  ]) {
    const { impl, calls } = fakeFetch({ "https://vm.tiktok.com/ZMabc123/": evil });
    assert.equal(await metadata.resolveTikTokShortLink("https://vm.tiktok.com/ZMabc123/", { fetchImpl: impl }), null, evil);
    assert.equal(calls.length, 1, `only the short link itself was fetched (${evil})`);
  }
});

test("redirect to TikTok home page / photo post / login → rejected (no video)", async () => {
  for (const target of [
    "https://www.tiktok.com/?_r=1",
    "https://www.tiktok.com/@scout2015/photo/6718335390845095173",
    "https://www.tiktok.com/login",
    "https://www.tiktok.com/@scout2015",
  ]) {
    const { impl, calls } = fakeFetch({ "https://vm.tiktok.com/ZMabc123/": target });
    assert.equal(await metadata.resolveTikTokShortLink("https://vm.tiktok.com/ZMabc123/", { fetchImpl: impl }), null, target);
    assert.equal(calls.length, 1, `no further fetch (${target})`);
  }
  const { impl } = fakeFetch({ "https://vm.tiktok.com/ZMabc123/": "https://www.tiktok.com/?_r=1" });
  assert.deepEqual(
    await metadata.parseVideoUrlResolvingTikTokShortLinks("https://vm.tiktok.com/ZMabc123/", { fetchImpl: impl }),
    { shortLinkUnresolved: true }
  );
});

test("non-redirect answers, missing Location, network error and timeout → rejected", async () => {
  for (const status of [200, 404, 500]) {
    const { impl } = fakeFetch({ "https://vm.tiktok.com/ZMabc123/": status });
    assert.equal(await metadata.resolveTikTokShortLink("https://vm.tiktok.com/ZMabc123/", { fetchImpl: impl }), null, String(status));
  }
  const noLocation = async () => new Response("", { status: 302 });
  assert.equal(await metadata.resolveTikTokShortLink("https://vm.tiktok.com/ZMabc123/", { fetchImpl: noLocation }), null);

  const failing = async () => {
    throw new TypeError("fetch failed");
  };
  assert.equal(await metadata.resolveTikTokShortLink("https://vm.tiktok.com/ZMabc123/", { fetchImpl: failing }), null);

  // Hangs until aborted: the timeout must abort it and resolve to null.
  let aborted = false;
  const hanging = (_url: string, init: RequestInit) =>
    new Promise<Response>((_, reject) => {
      init.signal?.addEventListener("abort", () => {
        aborted = true;
        reject(new DOMException("aborted", "AbortError"));
      });
    });
  const started = Date.now();
  assert.equal(await metadata.resolveTikTokShortLink("https://vm.tiktok.com/ZMabc123/", { fetchImpl: hanging, timeoutMs: 50 }), null);
  assert.equal(aborted, true);
  assert.ok(Date.now() - started < 2000);
  assert.equal(metadata.TIKTOK_SHORT_LINK_TIMEOUT_MS, 5000);
  assert.equal(metadata.TIKTOK_SHORT_LINK_MAX_HOPS, 3);
});

/** Throws a network error for the first `failures` calls, then behaves like fakeFetch(routes). */
function flakyFetch(failures: number, routes: Record<string, string | number>) {
  const inner = fakeFetch(routes);
  let attempts = 0;
  const impl = async (url: string, init: RequestInit) => {
    attempts += 1;
    if (attempts <= failures) throw new TypeError("fetch failed (ECONNRESET)");
    return inner.impl(url, init);
  };
  return { impl, attempts: () => attempts };
}

test("retry: one transient network failure is retried once, then resolves", async () => {
  const { impl, attempts } = flakyFetch(1, { "https://www.tiktok.com/t/ZPNCcwnA3/": `${VIDEO}?_r=1&_t=x` });
  assert.equal(await metadata.resolveTikTokShortLink("https://www.tiktok.com/t/ZPNCcwnA3/", { fetchImpl: impl }), VIDEO);
  assert.equal(attempts(), 2);
});

test("retry: at most once per resolution (two failures → rejected; second-hop failure after a retry → rejected)", async () => {
  const twice = flakyFetch(2, { "https://vm.tiktok.com/ZMabc123/": VIDEO });
  assert.equal(await metadata.resolveTikTokShortLink("https://vm.tiktok.com/ZMabc123/", { fetchImpl: twice.impl }), null);
  assert.equal(twice.attempts(), 2, "never a third attempt");

  // The retry is spent on hop 1; a failure on hop 2 is final.
  let attempts = 0;
  const impl = async (url: string) => {
    attempts += 1;
    if (attempts === 1 || attempts === 3) throw new TypeError("fetch failed");
    return new Response("", { status: 302, headers: { location: url.includes("vt.") ? "https://www.tiktok.com/t/ZTqwe456/" : VIDEO } });
  };
  assert.equal(await metadata.resolveTikTokShortLink("https://vt.tiktok.com/ZSxyz789/", { fetchImpl: impl }), null);
  assert.equal(attempts, 3);
});

test("retry: never for answers from TikTok (non-TikTok host, home page, 404/500, missing Location, too many hops)", async () => {
  const cases: Array<[string, string | number]> = [
    ["non-TikTok host", "https://evil.com/@scout2015/video/6718335390845095173"],
    ["http scheme", "http://www.tiktok.com/@scout2015/video/6718335390845095173"],
    ["port", "https://www.tiktok.com:8443/@scout2015/video/6718335390845095173"],
    ["login info", "https://u:p@www.tiktok.com/@scout2015/video/6718335390845095173"],
    ["home page", "https://www.tiktok.com/?_r=1"],
    ["profile", "https://www.tiktok.com/@scout2015"],
    ["photo", "https://www.tiktok.com/@scout2015/photo/6718335390845095173"],
    ["login page", "https://www.tiktok.com/login"],
    ["empty username", "https://www.tiktok.com/@/video/7626236331462495510?_r=1"],
    ["404", 404],
    ["500", 500],
  ];
  for (const [name, target] of cases) {
    const { impl, calls } = fakeFetch({ "https://vm.tiktok.com/ZMabc123/": target });
    assert.equal(await metadata.resolveTikTokShortLink("https://vm.tiktok.com/ZMabc123/", { fetchImpl: impl }), null, name);
    assert.equal(calls.length, 1, `no retry: ${name}`);
  }
  const noLocation = fakeFetch({});
  const impl = async (url: string, init: RequestInit) => {
    noLocation.calls.push({ url, init });
    return new Response("", { status: 302 });
  };
  assert.equal(await metadata.resolveTikTokShortLink("https://vm.tiktok.com/ZMabc123/", { fetchImpl: impl }), null);
  assert.equal(noLocation.calls.length, 1, "no retry: missing Location");
});

test("retry: never after the shared 5 s budget is used up (timeout is final)", async () => {
  let attempts = 0;
  const hanging = (_url: string, init: RequestInit) =>
    new Promise<Response>((_, reject) => {
      attempts += 1;
      init.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
    });
  assert.equal(await metadata.resolveTikTokShortLink("https://vm.tiktok.com/ZMabc123/", { fetchImpl: hanging, timeoutMs: 50 }), null);
  assert.equal(attempts, 1);
});

test("only the three short-link shapes are ever fetched", async () => {
  for (const link of [
    "https://vm.tiktok.com/ZMabc123/",
    "https://vt.tiktok.com/ZSabc123",
    "https://www.tiktok.com/t/ZTabc123/",
    "https://tiktok.com/t/ZTabc123",
  ]) {
    assert.equal(metadata.isTikTokShortLink(link), true, link);
  }
  for (const link of [
    "http://vm.tiktok.com/ZMabc123/",
    "https://vm.tiktok.com:444/ZMabc123/",
    "https://vm.tiktok.com/ZMabc123/extra",
    "https://vm.tiktok.com/",
    "https://evil.tiktok.com/ZMabc123/",
    "https://www.tiktok.com/@scout2015/video/6718335390845095173",
    "https://vm.tiktok.com.evil.com/ZMabc123/",
    "https://example.com/t/ZTabc123/",
    "https://youtu.be/dQw4w9WgXcQ",
    "",
    null,
  ]) {
    assert.equal(metadata.isTikTokShortLink(link), false, String(link));
  }
  const { impl, calls } = fakeFetch({});
  assert.equal(await metadata.resolveTikTokShortLink("https://example.com/t/ZTabc123/", { fetchImpl: impl }), null);
  assert.equal(calls.length, 0);
});

test("full TikTok, YouTube and Facebook links are unchanged and never fetched by the resolver", async () => {
  const { impl, calls } = fakeFetch({});
  for (const link of [
    VIDEO,
    "https://tiktok.com/@scout2015/video/6718335390845095173?is_from_webapp=1",
    "https://m.tiktok.com/@scout2015/video/6718335390845095173",
    "https://youtu.be/dQw4w9WgXcQ",
    "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
    "https://www.facebook.com/watch/?v=1234567890",
    "https://www.tiktok.com/@scout2015/photo/6718335390845095173",
    "https://example.com/v/1",
  ]) {
    assert.deepEqual(
      await metadata.parseVideoUrlResolvingTikTokShortLinks(link, { fetchImpl: impl }),
      metadata.parseVideoUrl(link),
      link
    );
  }
  assert.equal(calls.length, 0);
  assert.equal(metadata.parseVideoUrl(VIDEO)?.url.toString(), VIDEO);
});

test("Church Video Links route uses the resolver; System Admin route is unchanged", () => {
  const church = read("app/api/church/video-links/route.ts");
  assert.match(church, /await parseVideoUrlResolvingTikTokShortLinks\(body\?\.url\)/);
  assert.match(church, /shortLinkUnresolved/);
  const admin = read("app/api/system-admin/video-links/metadata/route.ts");
  assert.match(admin, /parseVideoUrl\(body\?\.url\)/);
  assert.doesNotMatch(admin, /ResolvingTikTokShortLinks/);
});
