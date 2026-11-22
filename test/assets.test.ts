import { describe, expect, it } from "vitest";
import { contentTypeForPath, ensureAssetContentType } from "../src/server/assets";

describe("asset content type", () => {
  it("fills a missing or generic content type from the file extension", async () => {
    expect(contentTypeForPath("/assets/index-abc.js")).toBe("text/javascript; charset=utf-8");
    expect(contentTypeForPath("/book")).toBeNull();

    const bare = new Response("console.log(1)", { status: 200, headers: { ETag: '"abc"' } });
    bare.headers.delete("content-type");
    const missing = ensureAssetContentType(bare, "/assets/app.js");
    expect(missing.headers.get("content-type")).toBe("text/javascript; charset=utf-8");
    expect(missing.headers.get("etag")).toBe('"abc"');
    expect(await missing.text()).toBe("console.log(1)");

    const generic = ensureAssetContentType(
      new Response("body{color:red}", { headers: { "content-type": "application/octet-stream" } }),
      "/assets/app.css",
    );
    expect(generic.headers.get("content-type")).toBe("text/css; charset=utf-8");

    const known = ensureAssetContentType(new Response("<svg></svg>", { headers: { "content-type": "image/svg+xml" } }), "/favicon.svg");
    expect(known.headers.get("content-type")).toBe("image/svg+xml");

    const html = new Response("<html></html>", { status: 200 });
    html.headers.delete("content-type");
    const page = ensureAssetContentType(html, "/book");
    expect(page.headers.get("content-type")).toBe("text/html; charset=utf-8");
  });
});