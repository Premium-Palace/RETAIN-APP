import { useEffect, type CSSProperties } from "react";
import { ON_ACCENT, contrastRatio, type PublicBrand } from "../../domain/brand";

export function useDocumentBrand(brand: PublicBrand | null | undefined) {
  useEffect(() => {
    if (!brand) return;
    document.title = brand.appName;
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", brand.primaryColor);
    document.querySelector('meta[name="apple-mobile-web-app-title"]')?.setAttribute("content", brand.appName);
    const link = document.querySelector('link[rel="manifest"]');
    if (link) {
      const slug = brand.slug ? `?slug=${encodeURIComponent(brand.slug)}` : "";
      link.setAttribute("href", `/api/manifest.webmanifest${slug}`);
    }
  }, [brand]);
}

export function brandStyle(brand: PublicBrand, theme: "light" | "dark" | "ocean" = "dark"): CSSProperties {
  if (theme === "ocean") return {};
  const onAccent = contrastRatio(ON_ACCENT, brand.accentColor) >= 4.5 ? ON_ACCENT : "#ffffff";
  return {
    ["--color-teal" as string]: brand.accentColor,
    ["--color-teal-dark" as string]: shade(brand.accentColor, 0.85),
    ["--color-on-accent" as string]: onAccent,
  };
}

function shade(hex: string, factor: number): string {
  const match = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!match?.[1]) return hex;
  const raw = match[1];
  const channel = (start: number) =>
    Math.max(0, Math.min(255, Math.round(Number.parseInt(raw.slice(start, start + 2), 16) * factor)))
      .toString(16)
      .padStart(2, "0");
  return `#${channel(0)}${channel(2)}${channel(4)}`;
}
