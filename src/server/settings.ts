import { HttpError } from "./repo";
import type { Sql } from "./sql";

export const SETTING_DEFAULTS = {
  default_theme: "dark",
  plan_display: "$20/month",
  invite_role: "agent",
  invite_comp: "none",
  approved_unpaid_days: "15",
  feature_assistant: "true",
  feature_documents: "true",
  feature_carrier_import: "true",
} as const;

export type SettingKey = keyof typeof SETTING_DEFAULTS;

export async function readSettings(sql: Sql): Promise<Record<SettingKey, string>> {
  const rows = await sql.all<{ key: string; value: string }>("SELECT key, value FROM platform_settings");
  const stored = new Map(rows.map((row) => [row.key, row.value]));
  return Object.fromEntries(
    Object.entries(SETTING_DEFAULTS).map(([key, value]) => [key, stored.get(key) ?? value]),
  ) as Record<SettingKey, string>;
}

export async function saveSettings(sql: Sql, input: Partial<Record<SettingKey, string>>, now: string) {
  const next: Partial<Record<SettingKey, string>> = {};
  for (const key of Object.keys(SETTING_DEFAULTS) as SettingKey[]) {
    if (input[key] == null) continue;
    const value = String(input[key]).trim().slice(0, 80);
    if (key === "default_theme" && !["light", "dark", "ocean"].includes(value)) throw new HttpError("Choose light, dark, or ocean.", 400);
    if (key === "approved_unpaid_days" && (!Number.isFinite(Number(value)) || Number(value) < 1 || Number(value) > 90)) {
      throw new HttpError("Approved-unpaid days must be between 1 and 90.", 400);
    }
    if (key.startsWith("feature_") && value !== "true" && value !== "false") throw new HttpError("Feature toggles are on or off.", 400);
    next[key] = value;
  }
  for (const [key, value] of Object.entries(next)) {
    await sql.run(
      `INSERT INTO platform_settings (key, value, updated_at) VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
      [key, value, now],
    );
  }
  return readSettings(sql);
}

export async function approvedUnpaidDays(sql: Sql): Promise<number> {
  const settings = await readSettings(sql);
  return Number(settings.approved_unpaid_days) || 15;
}
