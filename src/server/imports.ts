import { isStatus, type PolicyStatus } from "../domain/book";
import { IMPORT_FIELDS, suggestMapping, type ColumnMapping, type ImportField } from "../domain/csv";
import {
  AETNA_PRESET,
  aetnaColumnMapping,
  buildAetnaRows,
  classifyImport,
  headerSignature,
  isAetnaReport,
  mapGenericRows,
  withCarrierColumn,
  type BookSnapshot,
  type ImportChange,
} from "../domain/reports";
import { todayIso } from "../domain/values";
import { applyImport, HttpError } from "./repo";
import type { Sql } from "./sql";

export type ImportTable = { headers: string[]; rows: string[][] };

export type ImportPreview = {
  headers: string[];
  rowCount: number;
  sample: string[][];
  statuses: string[];
  mapping: ColumnMapping;
  fields: readonly string[];
  preset: { name: string; source: "builtin" | "saved" } | null;
  needsMapping: boolean;
  counts: { byStatus: Record<string, number>; created: number; updated: number; unchanged: number; changes: string[] } | null;
  note: string;
  errors: { row: number; message: string }[];
};

type PresetRow = { id: string; name: string; signature: string; mapping_json: string; status_map_json: string };

export async function previewCarrierImport(
  sql: Sql,
  agentId: string,
  table: ImportTable,
  options: { mapping?: ColumnMapping; statusMap?: Record<string, PolicyStatus>; carrierName?: string; now: string },
): Promise<ImportPreview> {
  const built = await interpret(sql, agentId, table, options);
  const book = await bookSnapshot(sql, agentId);
  const classified = built.ready ? classifyImport(built.imported, book) : null;
  return {
    headers: table.headers,
    rowCount: table.rows.length,
    sample: table.rows.slice(0, 5),
    statuses: built.statuses,
    mapping: built.mapping,
    fields: IMPORT_FIELDS,
    preset: built.preset,
    needsMapping: !built.ready,
    counts: classified
      ? {
          byStatus: classified.byStatus,
          created: classified.creates.length,
          updated: classified.updates.length,
          unchanged: classified.unchanged.length,
          changes: classified.changes.map((change) => `${change.policyNumber}: ${change.text}`),
        }
      : null,
    note: built.note,
    errors: built.errors,
  };
}

export async function commitCarrierImport(
  sql: Sql,
  agentId: string,
  table: ImportTable,
  options: { mapping?: ColumnMapping; statusMap?: Record<string, PolicyStatus>; carrierName?: string; carrierId?: string; presetName?: string; now: string },
): Promise<{ created: number; updated: number; unchanged: number; errors: { row: number; message: string }[]; changes: string[] }> {
  const built = await interpret(sql, agentId, table, options);
  if (!built.ready) throw new HttpError("Map client name, carrier, policy #, and status before import.", 400);
  const book = await bookSnapshot(sql, agentId);
  const classified = classifyImport(built.imported, book);
  const created = await applyImport(sql, agentId, classified.creates, "create", options.now);
  const updated = await applyImport(sql, agentId, classified.updates, "update", options.now);
  await recordChanges(sql, agentId, classified.changes, classified.creates.concat(classified.updates), options.now);
  await touchCarrier(sql, agentId, options.carrierId, classified.creates.concat(classified.updates).map((row) => row.carrier), options.now);
  if (options.presetName?.trim() && built.preset?.source !== "builtin") {
    await saveImportPreset(sql, agentId, {
      name: options.presetName.trim(),
      headers: table.headers,
      mapping: built.mapping,
      statusMap: options.statusMap ?? {},
      now: options.now,
    });
  }
  return {
    created,
    updated,
    unchanged: classified.unchanged.length,
    errors: built.errors,
    changes: classified.changes.map((change) => `${change.policyNumber}: ${change.text}`),
  };
}

export async function listImportPresets(sql: Sql, agentId: string) {
  const rows = await sql.all<PresetRow>("SELECT id, name, signature, mapping_json, status_map_json FROM import_presets WHERE agent_id = ? ORDER BY name", [agentId]);
  return rows.map(presentPreset);
}

export async function saveImportPreset(
  sql: Sql,
  agentId: string,
  input: { name: string; headers: string[]; mapping: ColumnMapping; statusMap: Record<string, PolicyStatus>; now: string },
) {
  const name = input.name.trim();
  if (!name) throw new HttpError("Name the preset before saving it.", 400);
  const existing = await sql.get<{ id: string }>("SELECT id FROM import_presets WHERE agent_id = ? AND name = ? COLLATE NOCASE", [agentId, name]);
  const signature = headerSignature(input.headers);
  const mapping = JSON.stringify(input.mapping);
  const statusMap = JSON.stringify(input.statusMap);
  if (existing) {
    await sql.run(
      "UPDATE import_presets SET signature = ?, mapping_json = ?, status_map_json = ?, updated_at = ? WHERE agent_id = ? AND id = ?",
      [signature, mapping, statusMap, input.now, agentId, existing.id],
    );
    return existing.id;
  }
  const id = crypto.randomUUID();
  await sql.run(
    `INSERT INTO import_presets (id, agent_id, name, signature, mapping_json, status_map_json, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [id, agentId, name, signature, mapping, statusMap, input.now, input.now],
  );
  return id;
}

async function interpret(
  sql: Sql,
  agentId: string,
  table: ImportTable,
  options: { mapping?: ColumnMapping; statusMap?: Record<string, PolicyStatus>; carrierName?: string; now: string },
) {
  const importDate = todayIso(new Date(options.now));
  if (isAetnaReport(table.headers)) {
    const built = buildAetnaRows({ headers: table.headers, rows: table.rows, importDate, carrierName: "Aetna" });
    return {
      ready: true,
      imported: built.imported,
      errors: built.errors,
      mapping: aetnaColumnMapping(table.headers),
      statuses: [...new Set(built.imported.map((row) => row.status))],
      preset: { name: AETNA_PRESET, source: "builtin" as const },
      note: "Aetna policySummary preset detected. Birth date and address columns are not stored. Writing agent uses the agent name and agent number.",
    };
  }
  const saved = await matchingPreset(sql, agentId, table.headers);
  const mapping = options.mapping ?? saved?.mapping ?? suggestMapping(table.headers);
  const statusMap = options.statusMap ?? saved?.statusMap ?? {};
  const shaped = options.carrierName ? withCarrierColumn(table.headers, table.rows, options.carrierName) : table;
  const usedMapping = options.carrierName && shaped.headers[0] === "Carrier" && shaped.headers.length !== table.headers.length
    ? { ...mapping, carrier: "Carrier" }
    : mapping;
  const generic = mapGenericRows({ headers: shaped.headers, rows: shaped.rows, mapping: usedMapping, statusMap });
  const ready = Boolean(usedMapping.clientName && usedMapping.policyNumber && (usedMapping.carrier || options.carrierName) && usedMapping.status);
  return {
    ready,
    imported: generic.imported,
    errors: generic.errors,
    mapping: usedMapping,
    statuses: statusValues(shaped, usedMapping),
    preset: saved ? { name: saved.name, source: "saved" as const } : null,
    note: saved ? `Using the saved preset ${saved.name}.` : "",
  };
}

async function matchingPreset(sql: Sql, agentId: string, headers: string[]) {
  const signature = headerSignature(headers);
  const row = await sql.get<PresetRow>(
    "SELECT id, name, signature, mapping_json, status_map_json FROM import_presets WHERE agent_id = ? AND signature = ? ORDER BY updated_at DESC LIMIT 1",
    [agentId, signature],
  );
  return row ? presentPreset(row) : null;
}

function presentPreset(row: PresetRow) {
  return {
    id: row.id,
    name: row.name,
    signature: row.signature,
    mapping: JSON.parse(row.mapping_json) as ColumnMapping,
    statusMap: JSON.parse(row.status_map_json) as Record<string, PolicyStatus>,
  };
}

function statusValues(table: ImportTable, mapping: ColumnMapping): string[] {
  const index = mapping.status ? table.headers.indexOf(mapping.status) : -1;
  if (index < 0) return [];
  return [...new Set(table.rows.map((row) => (row[index] ?? "").trim()).filter(Boolean))];
}

async function bookSnapshot(sql: Sql, agentId: string): Promise<BookSnapshot[]> {
  const rows = await sql.all<{ id: string; dedupe_key: string; status: string; paid_to_date: string | null; potential_lapse: number; past_due_flag: string }>(
    "SELECT id, dedupe_key, status, paid_to_date, potential_lapse, past_due_flag FROM policies WHERE agent_id = ?",
    [agentId],
  );
  return rows.map((row) => ({
    id: row.id,
    dedupeKey: row.dedupe_key,
    status: row.status,
    paidToDate: row.paid_to_date,
    potentialLapse: Boolean(row.potential_lapse),
    pastDueFlag: row.past_due_flag ?? "",
  }));
}

async function recordChanges(sql: Sql, agentId: string, changes: ImportChange[], rows: { policyNumber: string; carrier: string; dedupeKey: string }[], now: string) {
  for (const change of changes) {
    const match = rows.find((row) => row.policyNumber === change.policyNumber);
    const policy = change.policyId
      ? { id: change.policyId }
      : await sql.get<{ id: string }>("SELECT id FROM policies WHERE agent_id = ? AND dedupe_key = ?", [agentId, match?.dedupeKey ?? ""]);
    await sql.run(
      `INSERT INTO import_changes (id, agent_id, policy_id, carrier, policy_number, client_name, change_text, alerted_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?)`,
      [crypto.randomUUID(), agentId, policy?.id ?? null, match?.carrier ?? "", change.policyNumber, change.clientName, change.text, now],
    );
  }
}

async function touchCarrier(sql: Sql, agentId: string, carrierId: string | undefined, names: string[], now: string) {
  if (carrierId) {
    await sql.run("UPDATE agent_carriers SET last_import_at = ?, updated_at = ? WHERE agent_id = ? AND id = ?", [now, now, agentId, carrierId]);
  }
  const unique = [...new Set(names.map((name) => name.trim()).filter(Boolean))];
  for (const name of unique) {
    await sql.run(
      "UPDATE agent_carriers SET last_import_at = ?, updated_at = ? WHERE agent_id = ? AND name = ? COLLATE NOCASE",
      [now, now, agentId, name],
    );
  }
}

export function cleanMapping(value: unknown, headers: string[]): ColumnMapping {
  const mapping: ColumnMapping = {};
  const source = (value ?? {}) as Record<string, unknown>;
  const allowed = new Set(headers);
  if (headers.includes("Carrier") || source.carrier === "Carrier") allowed.add("Carrier");
  for (const field of IMPORT_FIELDS) {
    const column = source[field];
    mapping[field as ImportField] = typeof column === "string" && (headers.includes(column) || column === "Carrier") ? column : null;
  }
  return mapping;
}

export function cleanStatusMap(value: unknown): Record<string, PolicyStatus> {
  const map: Record<string, PolicyStatus> = {};
  if (!value || typeof value !== "object") return map;
  for (const [key, status] of Object.entries(value as Record<string, unknown>)) {
    if (typeof status === "string" && isStatus(status)) map[key] = status;
  }
  return map;
}
