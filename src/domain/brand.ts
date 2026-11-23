export const DEFAULT_APP_NAME = "Palace Desk";
export const DEFAULT_AGENCY_LABEL = "Premium Palace";
export const DEFAULT_PRIMARY = "#0a0a0a";
export const DEFAULT_ACCENT = "#d4af37";
export const ON_ACCENT = "#0a0a0a";
export const PAPER = "#f3efe6";
export const LOGO_MAX_BYTES = 512 * 1024;

export type PublicBrand = {
  appName: string;
  agencyLabel: string;
  primaryColor: string;
  accentColor: string;
  supportEmail: string;
  supportPhone: string;
  poweredBy: boolean;
  slug: string | null;
  logoUrl: string | null;
};

export type BrandInput = {
  appName: string;
  agencyLabel: string;
  primaryColor: string;
  accentColor: string;
  supportEmail: string;
  supportPhone: string;
  slug: string;
  poweredBy: boolean;
};

const RESERVED_SLUGS = new Set([
  "login",
  "signup",
  "api",
  "t",
  "book",
  "billing",
  "settings",
  "branding",
  "import",
  "alerts",
  "messages",
  "follow-ups",
  "at-risk",
  "pending",
  "icons",
  "assets",
  "admin",
  "join",
]);

export function defaultBrand(): PublicBrand {
  return {
    appName: DEFAULT_APP_NAME,
    agencyLabel: DEFAULT_AGENCY_LABEL,
    primaryColor: DEFAULT_PRIMARY,
    accentColor: DEFAULT_ACCENT,
    supportEmail: "",
    supportPhone: "",
    poweredBy: true,
    slug: null,
    logoUrl: null,
  };
}

export function isReservedSlug(slug: string): boolean {
  return RESERVED_SLUGS.has(slug);
}

export function slugify(value: string): string {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
}

export function parseHex(value: string): { r: number; g: number; b: number } | null {
  const trimmed = value.trim().toLowerCase();
  const match = /^#([0-9a-f]{3}|[0-9a-f]{6})$/.exec(trimmed);
  if (!match) return null;
  const raw = match[1] ?? "";
  const full = raw.length === 3 ? raw.split("").map((char) => char + char).join("") : raw;
  return {
    r: Number.parseInt(full.slice(0, 2), 16),
    g: Number.parseInt(full.slice(2, 4), 16),
    b: Number.parseInt(full.slice(4, 6), 16),
  };
}

export function normalizeHex(value: string): string | null {
  const rgb = parseHex(value);
  if (!rgb) return null;
  return `#${[rgb.r, rgb.g, rgb.b].map((channel) => channel.toString(16).padStart(2, "0")).join("")}`;
}

export function shadeHex(value: string, factor: number): string {
  const rgb = parseHex(value);
  if (!rgb) return value;
  const channel = (part: number) => Math.max(0, Math.min(255, Math.round(part * factor))).toString(16).padStart(2, "0");
  return `#${channel(rgb.r)}${channel(rgb.g)}${channel(rgb.b)}`;
}

function linear(channel: number): number {
  const value = channel / 255;
  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
}

function luminance(hex: string): number {
  const rgb = parseHex(hex);
  if (!rgb) return 0;
  return 0.2126 * linear(rgb.r) + 0.7152 * linear(rgb.g) + 0.0722 * linear(rgb.b);
}

export function contrastRatio(foreground: string, background: string): number {
  const lighter = Math.max(luminance(foreground), luminance(background));
  const darker = Math.min(luminance(foreground), luminance(background));
  return (lighter + 0.05) / (darker + 0.05);
}

export function validateBrandInput(input: {
  appName?: unknown;
  agencyLabel?: unknown;
  primaryColor?: unknown;
  accentColor?: unknown;
  supportEmail?: unknown;
  supportPhone?: unknown;
  slug?: unknown;
  poweredBy?: unknown;
}): { ok: true; value: BrandInput } | { ok: false; error: string } {
  const appName = cleanLine(input.appName);
  const agencyLabel = cleanLine(input.agencyLabel);
  const primaryColor = normalizeHex(typeof input.primaryColor === "string" ? input.primaryColor : "");
  const accentColor = normalizeHex(typeof input.accentColor === "string" ? input.accentColor : "");
  const supportEmail = cleanLine(input.supportEmail);
  const supportPhone = cleanLine(input.supportPhone);
  const slug = slugify(typeof input.slug === "string" ? input.slug : "");
  if (!appName || appName.length > 40) return { ok: false, error: "Enter an app name of 40 characters or fewer." };
  if (!agencyLabel || agencyLabel.length > 40) return { ok: false, error: "Enter an agency name of 40 characters or fewer." };
  if (!primaryColor) return { ok: false, error: "Primary color must be a hex value like #0a0a0a." };
  if (!accentColor) return { ok: false, error: "Accent color must be a hex value like #d4af37." };
  if (contrastRatio(PAPER, primaryColor) < 4.5) {
    return { ok: false, error: "Primary color is too light for the sidebar text. Choose a darker color." };
  }
  const onWhite = contrastRatio("#ffffff", accentColor);
  const onBlack = contrastRatio(ON_ACCENT, accentColor);
  if (onWhite < 1.2) {
    return { ok: false, error: "Accent color is too light for button text. Choose a darker color." };
  }
  if (onWhite < 4.5 && onBlack < 4.5) {
    return { ok: false, error: "Accent color needs stronger contrast for button text." };
  }
  if (supportEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(supportEmail)) {
    return { ok: false, error: "Support email is not valid." };
  }
  if (supportPhone.length > 40) return { ok: false, error: "Support phone is too long." };
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) || slug.length < 3) {
    return { ok: false, error: "Sign-in link must be at least 3 letters or numbers." };
  }
  if (RESERVED_SLUGS.has(slug)) return { ok: false, error: "That sign-in link is reserved." };
  return {
    ok: true,
    value: {
      appName,
      agencyLabel,
      primaryColor,
      accentColor,
      supportEmail,
      supportPhone,
      slug,
      poweredBy: input.poweredBy !== false && input.poweredBy !== "false" && input.poweredBy !== 0,
    },
  };
}

export function validateLogo(bytes: Uint8Array, mime: string): { ok: true; mime: string } | { ok: false; error: string } {
  const normalized = mime === "image/jpg" ? "image/jpeg" : mime.toLowerCase();
  if (!["image/png", "image/jpeg", "image/webp"].includes(normalized)) {
    return { ok: false, error: "Logo must be a PNG, JPG, or WebP file." };
  }
  if (bytes.byteLength === 0 || bytes.byteLength > LOGO_MAX_BYTES) {
    return { ok: false, error: "Logo must be 512KB or smaller." };
  }
  if (!magicMatches(bytes, normalized)) return { ok: false, error: "That file does not match the image type." };
  return { ok: true, mime: normalized };
}

export function buildManifest(brand: PublicBrand) {
  const icons = brand.logoUrl
    ? [
        { src: brand.logoUrl, sizes: "192x192", type: "image/png", purpose: "any" },
        { src: brand.logoUrl, sizes: "512x512", type: "image/png", purpose: "any" },
      ]
    : [
        { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
        { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any maskable" },
      ];
  return {
    name: brand.appName,
    short_name: brand.appName.slice(0, 12),
    description: `${brand.appName} helps life insurance agents keep policies in force.`,
    start_url: brand.slug ? `/t/${brand.slug}` : "/",
    scope: "/",
    display: "standalone",
    background_color: PAPER,
    theme_color: brand.primaryColor,
    icons,
  };
}

function cleanLine(value: unknown): string {
  if (typeof value !== "string") return "";
  return value.replace(/[\r\n\t]/g, " ").trim();
}

function magicMatches(bytes: Uint8Array, mime: string): boolean {
  if (mime === "image/png") return bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
  if (mime === "image/jpeg") return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  return (
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  );
}
