const ASSET_TYPES: Record<string, string> = {
  html: "text/html; charset=utf-8",
  css: "text/css; charset=utf-8",
  js: "text/javascript; charset=utf-8",
  mjs: "text/javascript; charset=utf-8",
  map: "application/json; charset=utf-8",
  json: "application/json; charset=utf-8",
  svg: "image/svg+xml",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  gif: "image/gif",
  ico: "image/x-icon",
  woff: "font/woff",
  woff2: "font/woff2",
  webmanifest: "application/manifest+json",
  txt: "text/plain; charset=utf-8",
  csv: "text/csv; charset=utf-8",
  xml: "application/xml",
};

const MISSING_TYPES = new Set(["", "unknown", "application/octet-stream"]);

export function contentTypeForPath(pathname: string): string | null {
  const path = pathname.split("?")[0]?.split("#")[0] ?? "";
  const base = path.slice(path.lastIndexOf("/") + 1);
  const dot = base.lastIndexOf(".");
  if (dot <= 0) return null;
  return ASSET_TYPES[base.slice(dot + 1).toLowerCase()] ?? null;
}

export function ensureAssetContentType(response: Response, pathname: string): Response {
  const current = response.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() ?? "";
  if (!MISSING_TYPES.has(current)) return response;
  const path = pathname.split("?")[0] ?? pathname;
  const file = path.slice(path.lastIndexOf("/") + 1);
  const type = contentTypeForPath(path) ?? (response.status === 200 && !file.includes(".") ? "text/html; charset=utf-8" : null);
  if (!type) return response;
  const headers = new Headers(response.headers);
  headers.set("content-type", type);
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}
