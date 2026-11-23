import { BLANK_DIRECTORY_CARRIERS, CARRIER_DIRECTORY_SEED } from "../domain/directory-seed";
import { LICENSE_SEED } from "../domain/licensing-seed";
import { rankByPremium } from "../domain/leaderboard";
import { inRange, timeframeRange, type Timeframe } from "../domain/pipeline";
import { HttpError } from "./repo";
import { downline } from "./agency";
import type { Sql } from "./sql";

export const CRM_STAGES = ["New Lead", "Attempting Contact", "Contacted", "Appointment Set", "Quoted", "Application Taken"] as const;
export const TASK_KINDS = ["Call/Follow Up", "Draft Check", "Policy Packet", "Annual Review", "Other"] as const;

const VERIFIED_ON = "2026-11-23";

export async function ensureLicenseRows(sql: Sql) {
  const flag = await sql.get("SELECT key FROM app_flags WHERE key = 'license_seed_v2'");
  if (flag) return;
  await sql.run("DELETE FROM license_rows");
  for (const row of LICENSE_SEED) {
    await sql.run(
      `INSERT INTO license_rows (
        id, state, regulator, prelicensing, exam, application_fee, renewal, link, source_url, last_verified, verify_note
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Please verify')`,
      [crypto.randomUUID(), row.state, row.regulator, row.prelicensing, row.exam, row.applicationFee, row.renewal, row.link, row.sourceUrl, VERIFIED_ON],
    );
  }
  await sql.run("INSERT INTO app_flags (key, value) VALUES ('license_seed_v2', ?)", [VERIFIED_ON]);
}

export async function ensureCarrierDirectory(sql: Sql) {
  const flag = await sql.get("SELECT key FROM app_flags WHERE key = 'directory_seed_v1'");
  if (flag) return;
  const rows = [
    ...CARRIER_DIRECTORY_SEED,
    ...BLANK_DIRECTORY_CARRIERS.map((name) => ({ name, phones: "", hours: "", emails: "", lines: "", })),
  ];
  for (const row of rows) {
    await sql.run(
      `INSERT INTO carrier_directory (id, name, phones, hours, emails, lines, last_verified, verify_note)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'Please verify')`,
      [crypto.randomUUID(), row.name, row.phones, row.hours, row.emails, row.lines, row.phones ? VERIFIED_ON : null],
    );
  }
  await sql.run("INSERT INTO app_flags (key, value) VALUES ('directory_seed_v1', ?)", [VERIFIED_ON]);
}

export async function listDirectory(sql: Sql) {
  await ensureCarrierDirectory(sql);
  return sql.all<{ id: string; name: string; phones: string; hours: string; emails: string; lines: string; last_verified: string | null; verify_note: string }>(
    "SELECT id, name, phones, hours, emails, lines, last_verified, verify_note FROM carrier_directory ORDER BY name",
  );
}

export async function updateDirectory(sql: Sql, id: string, input: { phones: string; hours: string; emails: string; lines: string; verifyNote: string }, now: string) {
  const existing = await sql.get("SELECT id FROM carrier_directory WHERE id = ?", [id]);
  if (!existing) throw new HttpError("That carrier was not found.", 404);
  await sql.run(
    "UPDATE carrier_directory SET phones = ?, hours = ?, emails = ?, lines = ?, verify_note = ?, last_verified = ? WHERE id = ?",
    [input.phones.trim(), input.hours.trim(), input.emails.trim(), input.lines.trim(), input.verifyNote.trim() || "Please verify", now.slice(0, 10), id],
  );
}

export async function updateLicenseRow(sql: Sql, id: string, input: { prelicensing: string; exam: string; applicationFee: string; renewal: string; link: string; verifyNote: string }, now: string) {
  const existing = await sql.get("SELECT id FROM license_rows WHERE id = ?", [id]);
  if (!existing) throw new HttpError("That state was not found.", 404);
  await sql.run(
    "UPDATE license_rows SET prelicensing = ?, exam = ?, application_fee = ?, renewal = ?, link = ?, verify_note = ?, last_verified = ? WHERE id = ?",
    [input.prelicensing.trim(), input.exam.trim(), input.applicationFee.trim(), input.renewal.trim(), input.link.trim(), input.verifyNote.trim() || "Please verify", now.slice(0, 10), id],
  );
}

export async function crmBoard(sql: Sql, agentId: string) {
  const tasks = await sql.all<{ id: string; title: string; client_name: string; due_date: string | null; done_at: string | null; kind: string; policy_id: string | null }>(
    "SELECT id, title, client_name, due_date, done_at, kind, policy_id FROM crm_tasks WHERE agent_id = ? ORDER BY due_date",
    [agentId],
  );
  const contacts = await sql.all("SELECT * FROM crm_contacts WHERE agent_id = ? ORDER BY created_at DESC", [agentId]);
  const clients = await sql.all<{ client_name: string; phone: string; carrier: string; annual_premium: number; sold_date: string | null; status: string; pipeline_status: string }>(
    "SELECT client_name, phone, carrier, annual_premium, sold_date, status, pipeline_status FROM policies WHERE agent_id = ?",
    [agentId],
  );
  return { tasks, contacts, clients };
}

export async function addContact(sql: Sql, agentId: string, input: { name: string; phone?: string; email?: string; state?: string; stage?: string }, now: string) {
  const name = input.name.trim();
  if (!name) throw new HttpError("Enter a contact name.", 400);
  const stage = CRM_STAGES.includes((input.stage || "New Lead") as (typeof CRM_STAGES)[number]) ? input.stage || "New Lead" : "New Lead";
  const id = crypto.randomUUID();
  await sql.run(
    "INSERT INTO crm_contacts (id, agent_id, name, phone, email, state, stage, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    [id, agentId, name, input.phone?.trim() ?? "", input.email?.trim() ?? "", input.state?.trim() ?? "", stage, now],
  );
  return id;
}

export async function addTask(sql: Sql, agentId: string, input: { title: string; clientName?: string; dueDate?: string; kind?: string }, now: string) {
  const title = input.title.trim();
  if (!title) throw new HttpError("Enter a task.", 400);
  const kind = TASK_KINDS.includes((input.kind || "Other") as (typeof TASK_KINDS)[number]) ? input.kind || "Other" : "Other";
  const id = crypto.randomUUID();
  await sql.run(
    "INSERT INTO crm_tasks (id, agent_id, policy_id, client_name, title, kind, due_date, done_at, created_at) VALUES (?, ?, NULL, ?, ?, ?, ?, NULL, ?)",
    [id, agentId, input.clientName?.trim() ?? "", title, kind, input.dueDate || null, now],
  );
  return id;
}

export async function toggleTask(sql: Sql, agentId: string, id: string, now: string) {
  const row = await sql.get<{ done_at: string | null }>("SELECT done_at FROM crm_tasks WHERE agent_id = ? AND id = ?", [agentId, id]);
  if (!row) throw new HttpError("That task was not found.", 404);
  await sql.run("UPDATE crm_tasks SET done_at = ? WHERE agent_id = ? AND id = ?", [row.done_at ? null : now, agentId, id]);
}

export async function leaderboard(sql: Sql, actorId: string, timeframe: Timeframe, today: string) {
  const people = await downline(sql, actorId);
  const range = timeframeRange(timeframe, today);
  const ids = people.map((person) => person.id);
  if (!ids.length) return [];
  const deals = await sql.all<{ agent_id: string; annual_premium: number; sold_date: string | null; created_at: string; pipeline_status: string }>(
    `SELECT agent_id, annual_premium, sold_date, created_at, pipeline_status FROM policies WHERE agent_id IN (${ids.map(() => "?").join(",")})`,
    ids,
  );
  const rows = people.map((person) => {
    const mine = deals.filter((row) => row.agent_id === person.id && row.pipeline_status !== "Cancelled" && inRange((row.sold_date || row.created_at).slice(0, 10), range));
    return {
      id: person.id,
      name: person.name,
      premium: mine.reduce((total, row) => total + Number(row.annual_premium || 0), 0),
      policies: mine.length,
      you: person.id === actorId,
    };
  });
  return rankByPremium(rows).map((row) => ({ ...row, you: rows.find((item) => item.id === row.id)?.you ?? false }));
}

export async function licenseTable(sql: Sql) {
  await ensureLicenseRows(sql);
  return sql.all<{ id: string; state: string; regulator: string; prelicensing: string; exam: string; application_fee: string; renewal: string; link: string; source_url: string; last_verified: string | null; verify_note: string }>(
    "SELECT id, state, regulator, prelicensing, exam, application_fee, renewal, link, source_url, last_verified, verify_note FROM license_rows ORDER BY state",
  );
}

export async function saveWorksheet(sql: Sql, agentId: string, input: { id?: string; clientName: string; body: string }, now: string) {
  const clientName = input.clientName.trim();
  if (!clientName) throw new HttpError("Enter the client name.", 400);
  if (input.id) {
    const existing = await sql.get("SELECT id FROM worksheets WHERE id = ? AND agent_id = ?", [input.id, agentId]);
    if (!existing) throw new HttpError("That worksheet was not found.", 404);
    await sql.run("UPDATE worksheets SET client_name = ?, body = ?, updated_at = ? WHERE agent_id = ? AND id = ?", [clientName, input.body, now, agentId, input.id]);
    return input.id;
  }
  const id = crypto.randomUUID();
  await sql.run("INSERT INTO worksheets (id, agent_id, client_name, body, updated_at) VALUES (?, ?, ?, ?, ?)", [id, agentId, clientName, input.body, now]);
  return id;
}

export async function listWorksheets(sql: Sql, agentId: string) {
  return sql.all<{ id: string; client_name: string; updated_at: string }>(
    "SELECT id, client_name, updated_at FROM worksheets WHERE agent_id = ? ORDER BY updated_at DESC",
    [agentId],
  );
}
