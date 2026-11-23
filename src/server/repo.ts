import { dedupeKey, isStatus, parseDir, parseSort, type PolicyView } from "../domain/book";
import { classifyInbound } from "../domain/messaging";
import { phoneDigits } from "../domain/values";
import type { ImportedPolicy } from "../domain/csv";
import type { Sql } from "./sql";

export class HttpError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

export type AgentRow = {
  id: string;
  email: string;
  password_hash: string;
  name: string;
  phone: string;
  agency_name: string;
  stripe_customer_id: string | null;
  stripe_subscription_id: string | null;
  subscription_status: string;
  trial_ends_at: string | null;
  twilio_account_sid: string | null;
  twilio_auth_token_enc: string | null;
  twilio_from_number: string | null;
  created_at: string;
  updated_at: string;
  disabled?: number;
};

export type PolicyRow = {
  id: string;
  agent_id: string;
  client_name: string;
  phone: string;
  phone_digits: string;
  carrier: string;
  policy_number: string;
  product: string;
  face_amount: number | null;
  monthly_premium: number | null;
  draft_day: number | null;
  effective_date: string | null;
  writing_agent: string;
  status: string;
  notes: string;
  lapse_reason: string;
  date_flagged: string | null;
  paid_to_date: string | null;
  grace_end: string | null;
  potential_lapse: number;
  past_due_flag?: string;
  sms_consent: number;
  sms_consent_at: string | null;
  sms_opted_out: number;
  sms_opted_out_at: string | null;
  dedupe_key: string;
  created_at: string;
  updated_at: string;
};

export type PolicyInput = {
  clientName: string;
  phone?: string;
  carrier: string;
  policyNumber: string;
  product?: string;
  faceAmount?: number | null;
  monthlyPremium?: number | null;
  draftDay?: number | null;
  effectiveDate?: string | null;
  writingAgent?: string;
  status: string;
  notes?: string;
  lapseReason?: string;
  dateFlagged?: string | null;
  paidToDate?: string | null;
  graceEnd?: string | null;
  potentialLapse?: boolean;
  smsConsent?: boolean;
};

export type NormalizedPolicy = {
  clientName: string;
  phone: string;
  phoneDigits: string;
  carrier: string;
  policyNumber: string;
  product: string;
  faceAmount: number | null;
  monthlyPremium: number | null;
  draftDay: number | null;
  effectiveDate: string | null;
  writingAgent: string;
  status: string;
  notes: string;
  lapseReason: string;
  dateFlagged: string | null;
  paidToDate: string | null;
  graceEnd: string | null;
  potentialLapse: number;
  dedupeKey: string;
};

export function normalizePolicyInput(input: PolicyInput): NormalizedPolicy {
  const clientName = input.clientName?.trim() ?? "";
  const carrier = input.carrier?.trim() ?? "";
  const policyNumber = input.policyNumber?.trim() ?? "";
  if (!clientName) throw new HttpError("Client name is required.", 400);
  if (!carrier) throw new HttpError("Carrier is required.", 400);
  if (!policyNumber) throw new HttpError("Policy # is required.", 400);
  if (!isStatus(input.status)) throw new HttpError("Choose a valid status.", 400);
  const potentialLapse = input.status === "Active" && input.potentialLapse ? 1 : 0;
  return {
    clientName,
    phone: input.phone?.trim() ?? "",
    phoneDigits: phoneDigits(input.phone),
    carrier,
    policyNumber,
    product: input.product?.trim() ?? "",
    faceAmount: input.faceAmount ?? null,
    monthlyPremium: input.monthlyPremium ?? null,
    draftDay: input.draftDay ?? null,
    effectiveDate: input.effectiveDate || null,
    writingAgent: input.writingAgent?.trim() ?? "",
    status: input.status,
    notes: input.notes?.trim() ?? "",
    lapseReason: input.lapseReason?.trim() ?? "",
    dateFlagged: input.dateFlagged || null,
    paidToDate: input.paidToDate || null,
    graceEnd: input.graceEnd || null,
    potentialLapse,
    dedupeKey: dedupeKey(carrier, policyNumber, input.writingAgent?.trim() ?? ""),
  };
}

function nullable(value: string | number | null): string | number | null {
  return value ?? null;
}

async function insertPolicy(
  sql: Sql,
  agentId: string,
  policy: NormalizedPolicy,
  now: string,
  consent: boolean,
): Promise<void> {
  const id = crypto.randomUUID();
  try {
    await sql.run(
      `INSERT INTO policies (
        id, agent_id, client_name, phone, phone_digits, carrier, policy_number, product,
        face_amount, monthly_premium, draft_day, effective_date, writing_agent, status, notes,
        lapse_reason, date_flagged, paid_to_date, grace_end, potential_lapse, sms_consent,
        sms_consent_at, sms_opted_out, dedupe_key, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)`,
      [
        id,
        agentId,
        policy.clientName,
        policy.phone,
        policy.phoneDigits,
        policy.carrier,
        policy.policyNumber,
        policy.product,
        nullable(policy.faceAmount),
        nullable(policy.monthlyPremium),
        nullable(policy.draftDay),
        nullable(policy.effectiveDate),
        policy.writingAgent,
        policy.status,
        policy.notes,
        policy.lapseReason,
        nullable(policy.dateFlagged),
        nullable(policy.paidToDate),
        nullable(policy.graceEnd),
        policy.potentialLapse,
        consent ? 1 : 0,
        consent ? now : null,
        policy.dedupeKey,
        now,
        now,
      ],
    );
  } catch (error) {
    if (String(error).includes("UNIQUE")) {
      throw new HttpError("A policy with this carrier, policy #, and writing agent is already in your book.", 409);
    }
    throw error;
  }
  if (consent) await recordConsent(sql, agentId, id, policy.phone, true, "agent_recorded", now);
}

export async function createPolicy(sql: Sql, agentId: string, input: PolicyInput, now: string): Promise<PolicyRow> {
  const policy = normalizePolicyInput(input);
  await insertPolicy(sql, agentId, policy, now, Boolean(input.smsConsent));
  const saved = await sql.get<PolicyRow>(
    "SELECT * FROM policies WHERE agent_id = ? AND dedupe_key = ?",
    [agentId, policy.dedupeKey],
  );
  if (!saved) throw new HttpError("Policy could not be saved.", 500);
  return saved;
}

export async function getPolicy(sql: Sql, agentId: string, id: string): Promise<PolicyRow | undefined> {
  return sql.get<PolicyRow>("SELECT * FROM policies WHERE agent_id = ? AND id = ?", [agentId, id]);
}

export async function listPolicies(
  sql: Sql,
  agentId: string,
  query: { q?: string; status?: string; view?: PolicyView; sort?: string; dir?: string },
): Promise<PolicyRow[]> {
  const view = query.view ?? "book";
  const sort = parseSort(query.sort);
  const dir = parseDir(query.dir);
  const search = (query.q ?? "").trim();
  const like = `%${search.replace(/[\\%_]/g, (char) => `\\${char}`)}%`;
  const status = query.status && isStatus(query.status) ? query.status : "";
  return sql.all<PolicyRow>(
    `SELECT * FROM policies
     WHERE agent_id = ?
       AND (? = '' OR client_name LIKE ? ESCAPE '\\' OR phone LIKE ? ESCAPE '\\' OR carrier LIKE ? ESCAPE '\\'
            OR policy_number LIKE ? ESCAPE '\\' OR product LIKE ? ESCAPE '\\' OR writing_agent LIKE ? ESCAPE '\\'
            OR notes LIKE ? ESCAPE '\\')
       AND (? = '' OR status = ?)
       AND (
         ? = 'book'
         OR (? = 'at-risk' AND (status IN ('Initial premium failed', 'Lapsed') OR (status = 'Active' AND potential_lapse = 1)))
         OR (? = 'pending' AND status IN ('Pending', 'Pending issuance'))
       )
     ORDER BY ${sort} ${dir}, client_name ASC`,
    [agentId, search, like, like, like, like, like, like, like, status, status, view, view, view],
  );
}

export async function updatePolicy(
  sql: Sql,
  agentId: string,
  id: string,
  input: PolicyInput,
  now: string,
): Promise<PolicyRow | undefined> {
  const existing = await getPolicy(sql, agentId, id);
  if (!existing) return undefined;
  const policy = normalizePolicyInput(input);
  if (existing.sms_opted_out && input.smsConsent) {
    throw new HttpError("This client opted out. Sending stays blocked until they text START.", 400);
  }
  try {
    await sql.run(
      `UPDATE policies SET
        client_name = ?, phone = ?, phone_digits = ?, carrier = ?, policy_number = ?, product = ?,
        face_amount = ?, monthly_premium = ?, draft_day = ?, effective_date = ?, writing_agent = ?,
        status = ?, notes = ?, lapse_reason = ?, date_flagged = ?, paid_to_date = ?, grace_end = ?,
        potential_lapse = ?, dedupe_key = ?, updated_at = ?,
        sms_consent = ?, sms_consent_at = CASE WHEN ? = 1 AND sms_consent = 0 THEN ? ELSE sms_consent_at END
       WHERE agent_id = ? AND id = ?`,
      [
        policy.clientName,
        policy.phone,
        policy.phoneDigits,
        policy.carrier,
        policy.policyNumber,
        policy.product,
        nullable(policy.faceAmount),
        nullable(policy.monthlyPremium),
        nullable(policy.draftDay),
        nullable(policy.effectiveDate),
        policy.writingAgent,
        policy.status,
        policy.notes,
        policy.lapseReason,
        nullable(policy.dateFlagged),
        nullable(policy.paidToDate),
        nullable(policy.graceEnd),
        policy.potentialLapse,
        policy.dedupeKey,
        now,
        input.smsConsent ? 1 : 0,
        input.smsConsent ? 1 : 0,
        now,
        agentId,
        id,
      ],
    );
  } catch (error) {
    if (String(error).includes("UNIQUE")) {
      throw new HttpError("A policy with this carrier, policy #, and writing agent is already in your book.", 409);
    }
    throw error;
  }
  if (input.smsConsent && !existing.sms_consent) {
    await recordConsent(sql, agentId, id, policy.phone, true, "agent_recorded", now);
  }
  if (!input.smsConsent && existing.sms_consent) {
    await recordConsent(sql, agentId, id, policy.phone, false, "agent_recorded", now);
  }
  return getPolicy(sql, agentId, id);
}

export async function deletePolicy(sql: Sql, agentId: string, id: string): Promise<boolean> {
  const existing = await getPolicy(sql, agentId, id);
  if (!existing) return false;
  await sql.run("DELETE FROM messages WHERE agent_id = ? AND policy_id = ?", [agentId, id]);
  await sql.run("DELETE FROM consent_events WHERE agent_id = ? AND policy_id = ?", [agentId, id]);
  await sql.run("DELETE FROM policies WHERE agent_id = ? AND id = ?", [agentId, id]);
  return true;
}

export async function listDedupeKeys(sql: Sql, agentId: string): Promise<Set<string>> {
  const rows = await sql.all<{ dedupe_key: string }>("SELECT dedupe_key FROM policies WHERE agent_id = ?", [agentId]);
  return new Set(rows.map((row) => row.dedupe_key));
}

export async function applyImport(
  sql: Sql,
  agentId: string,
  rows: ImportedPolicy[],
  mode: "create" | "update",
  now: string,
): Promise<number> {
  let count = 0;
  for (const row of rows) {
    if (mode === "create") {
      await insertPolicy(sql, agentId, importedToNormalized(row), now, false);
      await applyImportExtras(sql, agentId, row);
      count += 1;
      continue;
    }
    const result = await sql.run(
      `UPDATE policies SET
        client_name = ?, phone = ?, phone_digits = ?, product = ?, face_amount = ?, monthly_premium = ?,
        draft_day = ?, effective_date = ?, status = ?, notes = ?, lapse_reason = ?, date_flagged = ?,
        paid_to_date = ?, grace_end = ?, updated_at = ?,
        potential_lapse = CASE
          WHEN ? = 1 THEN CASE WHEN ? = 'Active' THEN ? ELSE 0 END
          ELSE CASE WHEN ? = 'Active' THEN potential_lapse ELSE 0 END
        END
       WHERE agent_id = ? AND dedupe_key = ?`,
      [
        row.clientName,
        row.phone,
        row.phoneDigits,
        row.product,
        nullable(row.faceAmount),
        nullable(row.monthlyPremium),
        nullable(row.draftDay),
        nullable(row.effectiveDate),
        row.status,
        row.notes,
        row.lapseReason,
        nullable(row.dateFlagged),
        nullable(row.paidToDate),
        nullable(row.graceEnd),
        now,
        row.potentialLapse === undefined ? 0 : 1,
        row.status,
        row.potentialLapse ? 1 : 0,
        row.status,
        agentId,
        row.dedupeKey,
      ],
    );
    void result;
    await applyImportExtras(sql, agentId, row);
    count += 1;
  }
  return count;
}

async function applyImportExtras(sql: Sql, agentId: string, row: ImportedPolicy) {
  if (row.pastDueFlag === undefined && !row.priorCarrier && !row.priorPolicyNumber) return;
  await sql.run(
    `UPDATE policies SET
       past_due_flag = COALESCE(?, past_due_flag),
       prior_carrier = CASE WHEN ? != '' THEN ? ELSE prior_carrier END,
       prior_policy_number = CASE WHEN ? != '' THEN ? ELSE prior_policy_number END
     WHERE agent_id = ? AND dedupe_key = ?`,
    [
      row.pastDueFlag ?? null,
      row.priorCarrier ?? "",
      row.priorCarrier ?? "",
      row.priorPolicyNumber ?? "",
      row.priorPolicyNumber ?? "",
      agentId,
      row.dedupeKey,
    ],
  );
}

function importedToNormalized(row: ImportedPolicy): NormalizedPolicy {
  return {
    clientName: row.clientName,
    phone: row.phone,
    phoneDigits: row.phoneDigits,
    carrier: row.carrier,
    policyNumber: row.policyNumber,
    product: row.product,
    faceAmount: row.faceAmount,
    monthlyPremium: row.monthlyPremium,
    draftDay: row.draftDay,
    effectiveDate: row.effectiveDate,
    writingAgent: row.writingAgent,
    status: row.status,
    notes: row.notes,
    lapseReason: row.lapseReason,
    dateFlagged: row.dateFlagged,
    paidToDate: row.paidToDate,
    graceEnd: row.graceEnd,
    potentialLapse: row.status === "Active" && row.potentialLapse ? 1 : 0,
    dedupeKey: row.dedupeKey,
  };
}

export async function recordConsent(
  sql: Sql,
  agentId: string,
  policyId: string,
  phone: string,
  consented: boolean,
  source: string,
  now: string,
): Promise<void> {
  await sql.run(
    `INSERT INTO consent_events (id, agent_id, policy_id, phone, consented, source, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [crypto.randomUUID(), agentId, policyId, phone, consented ? 1 : 0, source, now],
  );
}

export type MessageRow = {
  id: string;
  agent_id: string;
  policy_id: string | null;
  direction: string;
  body: string;
  tone: string | null;
  status: string;
  to_number: string | null;
  from_number: string | null;
  twilio_sid: string | null;
  error: string | null;
  source: string | null;
  approved_at: string | null;
  created_at: string;
};

export async function insertMessage(
  sql: Sql,
  message: Omit<MessageRow, "id" | "created_at"> & { created_at?: string },
  now: string,
): Promise<MessageRow> {
  const id = crypto.randomUUID();
  await sql.run(
    `INSERT INTO messages (
      id, agent_id, policy_id, direction, body, tone, status, to_number, from_number,
      twilio_sid, error, source, approved_at, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      message.agent_id,
      message.policy_id,
      message.direction,
      message.body,
      message.tone,
      message.status,
      message.to_number,
      message.from_number,
      message.twilio_sid,
      message.error,
      message.source,
      message.approved_at,
      now,
    ],
  );
  const saved = await sql.get<MessageRow>("SELECT * FROM messages WHERE agent_id = ? AND id = ?", [message.agent_id, id]);
  if (!saved) throw new HttpError("Message could not be saved.", 500);
  return saved;
}

export async function getMessage(sql: Sql, agentId: string, id: string): Promise<MessageRow | undefined> {
  return sql.get<MessageRow>("SELECT * FROM messages WHERE agent_id = ? AND id = ?", [agentId, id]);
}

export async function listMessages(sql: Sql, agentId: string, policyId?: string): Promise<MessageRow[]> {
  if (policyId) {
    return sql.all<MessageRow>(
      "SELECT * FROM messages WHERE agent_id = ? AND policy_id = ? ORDER BY created_at DESC",
      [agentId, policyId],
    );
  }
  return sql.all<MessageRow>("SELECT * FROM messages WHERE agent_id = ? ORDER BY created_at DESC", [agentId]);
}

export async function recordInbound(
  sql: Sql,
  input: { agentId: string; from: string; to: string; body: string; now: string },
): Promise<{ classification: "stop" | "start" | "other"; policyIds: string[] }> {
  const classification = classifyInbound(input.body);
  const digits = phoneDigits(input.from);
  const policies = await sql.all<PolicyRow>(
    "SELECT * FROM policies WHERE agent_id = ? AND phone_digits = ? AND phone_digits != ''",
    [input.agentId, digits],
  );
  const policyIds = policies.map((policy) => policy.id);
  if (classification === "stop") {
    await sql.run(
      `UPDATE policies
       SET sms_opted_out = 1, sms_opted_out_at = ?, sms_consent = 0, updated_at = ?
       WHERE agent_id = ? AND phone_digits = ? AND phone_digits != ''`,
      [input.now, input.now, input.agentId, digits],
    );
    for (const policy of policies) {
      await recordConsent(sql, input.agentId, policy.id, policy.phone, false, "inbound_stop", input.now);
    }
  }
  if (classification === "start") {
    await sql.run(
      `UPDATE policies SET sms_opted_out = 0, updated_at = ?
       WHERE agent_id = ? AND phone_digits = ? AND phone_digits != ''`,
      [input.now, input.agentId, digits],
    );
  }
  const targets = policyIds.length > 0 ? policyIds : [null];
  for (const policyId of targets) {
    await insertMessage(
      sql,
      {
        agent_id: input.agentId,
        policy_id: policyId,
        direction: "inbound",
        body: input.body,
        tone: null,
        status: "received",
        to_number: input.to,
        from_number: input.from,
        twilio_sid: null,
        error: null,
        source: classification,
        approved_at: null,
      },
      input.now,
    );
  }
  return { classification, policyIds };
}

export async function getAgent(sql: Sql, id: string): Promise<AgentRow | undefined> {
  return sql.get<AgentRow>("SELECT * FROM agents WHERE id = ?", [id]);
}

export async function getAgentByEmail(sql: Sql, email: string): Promise<AgentRow | undefined> {
  return sql.get<AgentRow>("SELECT * FROM agents WHERE email = ?", [email.trim().toLowerCase()]);
}

export async function insertAgent(
  sql: Sql,
  agent: {
    id?: string;
    email: string;
    passwordHash: string;
    name: string;
    phone: string;
    agencyName: string;
    subscriptionStatus: string;
    trialEndsAt: string | null;
    now: string;
  },
): Promise<AgentRow> {
  const id = agent.id ?? crypto.randomUUID();
  await sql.run(
    `INSERT INTO agents (
      id, email, password_hash, name, phone, agency_name, subscription_status, trial_ends_at, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      agent.email.trim().toLowerCase(),
      agent.passwordHash,
      agent.name.trim(),
      agent.phone.trim(),
      agent.agencyName.trim(),
      agent.subscriptionStatus,
      agent.trialEndsAt,
      agent.now,
      agent.now,
    ],
  );
  const saved = await getAgent(sql, id);
  if (!saved) throw new HttpError("Account could not be created.", 500);
  return saved;
}

export function toPolicyJson(row: PolicyRow) {
  return {
    id: row.id,
    clientName: row.client_name,
    phone: row.phone,
    carrier: row.carrier,
    policyNumber: row.policy_number,
    product: row.product,
    faceAmount: row.face_amount,
    monthlyPremium: row.monthly_premium,
    draftDay: row.draft_day,
    effectiveDate: row.effective_date,
    writingAgent: row.writing_agent,
    status: row.status,
    notes: row.notes,
    lapseReason: row.lapse_reason,
    dateFlagged: row.date_flagged,
    paidToDate: row.paid_to_date,
    graceEnd: row.grace_end,
    potentialLapse: Boolean(row.potential_lapse),
    pastDueFlag: row.past_due_flag ?? "",
    smsConsent: Boolean(row.sms_consent),
    smsConsentAt: row.sms_consent_at,
    smsOptedOut: Boolean(row.sms_opted_out),
    smsOptedOutAt: row.sms_opted_out_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function toAgentJson(row: AgentRow, extras: { twilioReady: boolean; twilioSource: string }) {
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    phone: row.phone,
    agencyName: row.agency_name,
    subscriptionStatus: row.subscription_status,
    trialEndsAt: row.trial_ends_at,
    twilioConnected: Boolean(row.twilio_account_sid && row.twilio_from_number),
    twilioFromNumber: row.twilio_from_number,
    twilioReady: extras.twilioReady,
    twilioSource: extras.twilioSource,
  };
}
