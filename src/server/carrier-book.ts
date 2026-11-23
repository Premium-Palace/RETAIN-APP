import { VERIFY_PORTAL, portalForCarrier, STARTER_CARRIERS } from "../domain/carriers";
import { HttpError } from "./repo";
import type { Sql } from "./sql";

export type CarrierInput = {
  name: string;
  writingNumber?: string;
  appointmentStatus?: string;
  portalUrl?: string;
  notes?: string;
};

const APPOINTMENTS = ["Appointed", "Pending", "Terminated"];

export async function listAgentCarriers(sql: Sql, agentId: string, now: string) {
  await seedStarterCarriers(sql, agentId, now);
  const rows = await sql.all<{
    id: string;
    name: string;
    writing_number: string;
    appointment_status: string;
    portal_url: string;
    notes: string;
    service_phone: string;
    service_hours: string;
    service_email: string;
    service_lines: string;
    last_import_at: string | null;
    policies: number;
    active: number;
    at_risk: number;
    pending: number;
  }>(
    `SELECT c.id, c.name, c.writing_number, c.appointment_status, c.portal_url, c.notes, c.service_phone, c.service_hours, c.service_email, c.service_lines, c.last_import_at,
        COUNT(p.id) AS policies,
        COALESCE(SUM(CASE WHEN p.status = 'Active' THEN 1 ELSE 0 END), 0) AS active,
        COALESCE(SUM(CASE WHEN p.status IN ('Initial premium failed', 'Lapsed') OR (p.status = 'Active' AND p.potential_lapse = 1) THEN 1 ELSE 0 END), 0) AS at_risk,
        COALESCE(SUM(CASE WHEN p.status IN ('Pending', 'Pending issuance') THEN 1 ELSE 0 END), 0) AS pending
     FROM agent_carriers c
     LEFT JOIN policies p ON p.agent_id = c.agent_id AND p.carrier = c.name COLLATE NOCASE
     WHERE c.agent_id = ?
     GROUP BY c.id
     ORDER BY c.name COLLATE NOCASE`,
    [agentId],
  );
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    writingNumber: row.writing_number,
    appointmentStatus: row.appointment_status,
    portalUrl: row.portal_url,
    notes: row.notes,
    servicePhone: row.service_phone,
    serviceHours: row.service_hours,
    serviceEmail: row.service_email,
    serviceLines: row.service_lines,
    lastImportAt: row.last_import_at,
    policies: Number(row.policies) || 0,
    active: Number(row.active) || 0,
    atRisk: Number(row.at_risk) || 0,
    pending: Number(row.pending) || 0,
    stale: isStale(row.last_import_at, now),
    verify: row.portal_url ? VERIFY_PORTAL : "",
  }));
}

export async function createAgentCarrier(sql: Sql, agentId: string, input: CarrierInput, now: string) {
  const name = cleanName(input.name);
  const id = crypto.randomUUID();
  try {
    await sql.run(
      `INSERT INTO agent_carriers (
        id, agent_id, name, writing_number, appointment_status, portal_url, notes, last_import_at, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)`,
      [id, agentId, name, input.writingNumber?.trim() ?? "", appointment(input.appointmentStatus), cleanUrl(input.portalUrl), input.notes?.trim() ?? "", now, now],
    );
  } catch (error) {
    if (String(error).includes("UNIQUE")) throw new HttpError("That carrier is already on your list.", 409);
    throw error;
  }
  return id;
}

export async function updateAgentCarrier(sql: Sql, agentId: string, id: string, input: CarrierInput, now: string) {
  const existing = await sql.get<{ id: string }>("SELECT id FROM agent_carriers WHERE agent_id = ? AND id = ?", [agentId, id]);
  if (!existing) throw new HttpError("That carrier was not found.", 404);
  const name = cleanName(input.name);
  try {
    await sql.run(
      `UPDATE agent_carriers SET name = ?, writing_number = ?, appointment_status = ?, portal_url = ?, notes = ?, updated_at = ?
       WHERE agent_id = ? AND id = ?`,
      [name, input.writingNumber?.trim() ?? "", appointment(input.appointmentStatus), cleanUrl(input.portalUrl), input.notes?.trim() ?? "", now, agentId, id],
    );
  } catch (error) {
    if (String(error).includes("UNIQUE")) throw new HttpError("That carrier is already on your list.", 409);
    throw error;
  }
}

export async function deleteAgentCarrier(sql: Sql, agentId: string, id: string) {
  const existing = await sql.get<{ id: string }>("SELECT id FROM agent_carriers WHERE agent_id = ? AND id = ?", [agentId, id]);
  if (!existing) throw new HttpError("That carrier was not found.", 404);
  await sql.run("DELETE FROM agent_carriers WHERE agent_id = ? AND id = ?", [agentId, id]);
}

export async function staleCarrierNames(sql: Sql, agentId: string, now: string): Promise<string[]> {
  const carriers = await listAgentCarriers(sql, agentId, now);
  return carriers.filter((carrier) => carrier.stale).map((carrier) => carrier.name);
}

async function seedStarterCarriers(sql: Sql, agentId: string, now: string) {
  const count = await sql.get<{ n: number }>("SELECT COUNT(*) AS n FROM agent_carriers WHERE agent_id = ?", [agentId]);
  if ((count?.n ?? 0) > 0) return;
  for (const carrier of STARTER_CARRIERS) {
    await sql.run(
      `INSERT INTO agent_carriers (
        id, agent_id, name, writing_number, appointment_status, portal_url, notes, last_import_at, created_at, updated_at
      ) VALUES (?, ?, ?, '', 'Appointed', ?, ?, NULL, ?, ?)`,
      [crypto.randomUUID(), agentId, carrier.name, portalForCarrier(carrier.name), "", now, now],
    );
  }
}

export function isStale(lastImportAt: string | null, now: string): boolean {
  if (!lastImportAt) return true;
  return new Date(now).getTime() - new Date(lastImportAt).getTime() > 7 * 86_400_000;
}

function cleanName(value: string | undefined): string {
  const name = value?.trim() ?? "";
  if (!name) throw new HttpError("Enter the carrier name.", 400);
  return name;
}

function appointment(value: string | undefined): string {
  const status = value?.trim() || "Appointed";
  if (!APPOINTMENTS.includes(status)) throw new HttpError("Choose an appointment status.", 400);
  return status;
}

function cleanUrl(value: string | undefined): string {
  const url = value?.trim() ?? "";
  if (!url) return "";
  if (!/^https:\/\//i.test(url)) throw new HttpError("Portal links have to start with https://.", 400);
  return url;
}
