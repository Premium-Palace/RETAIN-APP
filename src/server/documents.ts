import { ensureOptOut } from "../domain/messaging";
import { buildSurrenderGuide, packetMessage, surrenderMessage, surrenderSendBlock, type SurrenderConfirmations } from "../domain/surrender";
import { HttpError, getPolicy } from "./repo";
import type { Sql } from "./sql";

export const MAX_PDF_BYTES = 15 * 1024 * 1024;
export const INLINE_PDF_BYTES = 512 * 1024;
const LINK_DAYS = 14;

export type StoredFile = { bytes: Uint8Array; mime: string };

export type FileStore = {
  put(key: string, bytes: Uint8Array, mime: string): Promise<void>;
  get(key: string): Promise<StoredFile | null>;
};

export type DocumentRow = {
  id: string;
  agent_id: string;
  policy_id: string;
  kind: string;
  filename: string;
  mime: string;
  byte_size: number;
  storage_key: string;
  inline_data: string | null;
  body: string | null;
  created_at: string;
};

export type LinkRow = {
  id: string;
  agent_id: string;
  document_id: string;
  token_hash: string;
  expires_at: string;
  revoked_at: string | null;
  downloaded_at: string | null;
  created_at: string;
};

export async function savePdf(
  sql: Sql,
  store: FileStore,
  input: { agentId: string; policyId: string; kind: "packet" | "surrender_form"; filename: string; bytes: Uint8Array; now: string },
): Promise<DocumentRow> {
  const policy = await getPolicy(sql, input.agentId, input.policyId);
  if (!policy) throw new HttpError("Policy not found.", 404);
  if (input.bytes.byteLength === 0 || input.bytes.byteLength > MAX_PDF_BYTES) {
    throw new HttpError("PDF must be 15MB or smaller.", 400);
  }
  if (!isPdf(input.bytes)) throw new HttpError("Upload a PDF file.", 400);
  const id = crypto.randomUUID();
  let inline: string | null = null;
  let storageKey = "";
  if (input.bytes.byteLength <= INLINE_PDF_BYTES) {
    inline = bytesToBase64(input.bytes);
  } else {
    storageKey = `doc:${id}`;
    await store.put(storageKey, input.bytes, "application/pdf");
  }
  await sql.run(
    `INSERT INTO client_documents (
      id, agent_id, policy_id, kind, filename, mime, byte_size, storage_key, inline_data, body, created_at
    ) VALUES (?, ?, ?, ?, ?, 'application/pdf', ?, ?, ?, NULL, ?)`,
    [id, input.agentId, input.policyId, input.kind, cleanName(input.filename), input.bytes.byteLength, storageKey, inline, input.now],
  );
  return mustDocument(sql, input.agentId, id);
}

export async function listDocuments(sql: Sql, agentId: string, policyId: string) {
  const policy = await getPolicy(sql, agentId, policyId);
  if (!policy) throw new HttpError("Policy not found.", 404);
  const prior = await sql.get<{
    status: string;
    client_name: string;
    phone: string;
    prior_carrier: string;
    prior_policy_number: string;
    prior_insured: string;
    prior_owner: string;
    prior_face_amount: string;
  }>(
    `SELECT status, client_name, phone, prior_carrier, prior_policy_number, prior_insured, prior_owner, prior_face_amount
     FROM policies WHERE agent_id = ? AND id = ?`,
    [agentId, policyId],
  );
  const documents = await sql.all<DocumentRow>(
    `SELECT id, agent_id, policy_id, kind, filename, mime, byte_size, storage_key, NULL AS inline_data, body, created_at
     FROM client_documents WHERE agent_id = ? AND policy_id = ? ORDER BY created_at DESC`,
    [agentId, policyId],
  );
  const sends = await sql.all(
    `SELECT id, document_id, link_id, kind, channel, to_address, status, note, created_at
     FROM document_sends WHERE agent_id = ? AND policy_id = ? ORDER BY created_at DESC`,
    [agentId, policyId],
  );
  const links = await sql.all<LinkRow>(
    `SELECT id, agent_id, document_id, '' AS token_hash, expires_at, revoked_at, downloaded_at, created_at
     FROM document_links WHERE agent_id = ? AND document_id IN (SELECT id FROM client_documents WHERE agent_id = ? AND policy_id = ?)
     ORDER BY created_at DESC`,
    [agentId, agentId, policyId],
  );
  return {
    policy: {
      id: policy.id,
      status: prior?.status ?? policy.status,
      clientName: prior?.client_name ?? policy.client_name,
      phone: prior?.phone ?? "",
      priorCarrier: prior?.prior_carrier ?? "",
      priorPolicyNumber: prior?.prior_policy_number ?? "",
      priorInsured: prior?.prior_insured ?? "",
      priorOwner: prior?.prior_owner ?? "",
      priorFaceAmount: prior?.prior_face_amount ?? "",
    },
    documents,
    sends,
    links: links.map(linkState),
  };
}

export async function createLink(sql: Sql, agentId: string, documentId: string, now: string) {
  const document = await mustDocument(sql, agentId, documentId);
  const token = randomToken();
  const id = crypto.randomUUID();
  const expiresAt = new Date(new Date(now).getTime() + LINK_DAYS * 86_400_000).toISOString();
  await sql.run(
    `INSERT INTO document_links (id, agent_id, document_id, token_hash, expires_at, revoked_at, downloaded_at, created_at)
     VALUES (?, ?, ?, ?, ?, NULL, NULL, ?)`,
    [id, agentId, document.id, await sha256(token), expiresAt, now],
  );
  return { id, token, expiresAt, urlPath: `/api/files/${token}` };
}

export async function revokeLink(sql: Sql, agentId: string, linkId: string, now: string) {
  const link = await sql.get<LinkRow>("SELECT * FROM document_links WHERE id = ? AND agent_id = ?", [linkId, agentId]);
  if (!link) throw new HttpError("That link was not found.", 404);
  await sql.run("UPDATE document_links SET revoked_at = ? WHERE id = ? AND agent_id = ?", [now, linkId, agentId]);
}

export async function openLink(sql: Sql, token: string, now: string): Promise<{ document: DocumentRow; link: LinkRow } | { error: "expired" | "missing" }> {
  const hash = await sha256(token);
  const link = await sql.get<LinkRow>("SELECT * FROM document_links WHERE token_hash = ?", [hash]);
  if (!link) return { error: "missing" };
  if (link.revoked_at || link.expires_at <= now) return { error: "expired" };
  const document = await sql.get<DocumentRow>("SELECT * FROM client_documents WHERE id = ? AND agent_id = ?", [link.document_id, link.agent_id]);
  if (!document) return { error: "missing" };
  if (!link.downloaded_at) {
    await sql.run("UPDATE document_links SET downloaded_at = ? WHERE id = ?", [now, link.id]);
  }
  return { document, link };
}

export async function readDocumentBytes(sql: Sql, store: FileStore, agentId: string, documentId: string): Promise<Uint8Array> {
  const document = await mustDocument(sql, agentId, documentId);
  if (document.inline_data) return base64ToBytes(document.inline_data);
  if (!document.storage_key) throw new HttpError("That file is empty.", 404);
  const stored = await store.get(document.storage_key);
  if (!stored) throw new HttpError("That file is no longer available.", 404);
  return stored.bytes;
}

export async function updatePriorCoverage(
  sql: Sql,
  agentId: string,
  policyId: string,
  input: { priorCarrier: string; priorPolicyNumber: string; priorInsured: string; priorOwner: string; priorFaceAmount: string },
) {
  const policy = await getPolicy(sql, agentId, policyId);
  if (!policy) throw new HttpError("Policy not found.", 404);
  await sql.run(
    `UPDATE policies SET prior_carrier = ?, prior_policy_number = ?, prior_insured = ?, prior_owner = ?, prior_face_amount = ?
     WHERE agent_id = ? AND id = ?`,
    [
      input.priorCarrier.trim(),
      input.priorPolicyNumber.trim(),
      input.priorInsured.trim(),
      input.priorOwner.trim(),
      input.priorFaceAmount.trim(),
      agentId,
      policyId,
    ],
  );
}

export async function previewSurrender(sql: Sql, agentId: string, policyId: string, agencyName: string) {
  const policy = await ownedPrior(sql, agentId, policyId);
  return buildSurrenderGuide({
    priorCarrier: policy.prior_carrier,
    priorPolicyNumber: policy.prior_policy_number,
    priorInsured: policy.prior_insured,
    priorOwner: policy.prior_owner,
    priorFaceAmount: policy.prior_face_amount,
    newPolicyStatus: policy.status,
    agencyName,
  });
}

export async function prepareSurrenderSend(
  sql: Sql,
  input: {
    agentId: string;
    policyId: string;
    agencyName: string;
    confirmations: SurrenderConfirmations;
    now: string;
  },
) {
  const block = surrenderSendBlock(input.confirmations);
  if (block) throw new HttpError(block, 400);
  const policy = await ownedPrior(sql, input.agentId, input.policyId);
  if (!policy.prior_carrier.trim()) throw new HttpError("Enter the prior carrier before sending a surrender guide.", 400);
  const guide = buildSurrenderGuide({
    priorCarrier: policy.prior_carrier,
    priorPolicyNumber: policy.prior_policy_number,
    priorInsured: policy.prior_insured,
    priorOwner: policy.prior_owner,
    priorFaceAmount: policy.prior_face_amount,
    newPolicyStatus: policy.status,
    agencyName: input.agencyName,
  });
  const id = crypto.randomUUID();
  await sql.run(
    `INSERT INTO client_documents (
      id, agent_id, policy_id, kind, filename, mime, byte_size, storage_key, inline_data, body, created_at
    ) VALUES (?, ?, ?, 'surrender_guide', 'surrender-guide.txt', 'text/plain', ?, '', NULL, ?, ?)`,
    [id, input.agentId, input.policyId, guide.text.length, guide.text, input.now],
  );
  const link = await createLink(sql, input.agentId, id, input.now);
  return { policy, guide, documentId: id, link };
}

export function defaultSendBody(kind: "packet" | "surrender", facts: { firstName: string; agentName: string; agencyName: string; priorCarrier: string; link: string }) {
  return kind === "packet" ? packetMessage(facts) : surrenderMessage(facts);
}

export async function recordSend(
  sql: Sql,
  input: {
    agentId: string;
    policyId: string;
    documentId: string | null;
    linkId: string | null;
    kind: string;
    channel: "email" | "text" | "link";
    to: string;
    status: string;
    note: string;
    now: string;
  },
) {
  await sql.run(
    `INSERT INTO document_sends (
      id, agent_id, policy_id, document_id, link_id, kind, channel, to_address, status, note, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      crypto.randomUUID(),
      input.agentId,
      input.policyId,
      input.documentId,
      input.linkId,
      input.kind,
      input.channel,
      input.to,
      input.status,
      input.note,
      input.now,
    ],
  );
  await sql.run(
    "INSERT INTO admin_audit (id, actor_id, action, target_id, note, created_at) VALUES (?, ?, 'document_send', ?, ?, ?)",
    [crypto.randomUUID(), input.agentId, input.policyId, `${input.kind} ${input.channel} ${input.status}`, input.now],
  );
}

export function textBody(body: string): string {
  return ensureOptOut(body);
}

function linkState(link: LinkRow) {
  return {
    id: link.id,
    documentId: link.document_id,
    expiresAt: link.expires_at,
    revokedAt: link.revoked_at,
    downloadedAt: link.downloaded_at,
    status: link.revoked_at ? "revoked" : "active",
  };
}

async function ownedPrior(sql: Sql, agentId: string, policyId: string) {
  const policy = await sql.get<{
    id: string;
    status: string;
    client_name: string;
    prior_carrier: string;
    prior_policy_number: string;
    prior_insured: string;
    prior_owner: string;
    prior_face_amount: string;
    phone: string;
    sms_consent: number;
    sms_opted_out: number;
  }>(
    `SELECT id, status, client_name, phone, sms_consent, sms_opted_out, prior_carrier, prior_policy_number, prior_insured, prior_owner, prior_face_amount
     FROM policies WHERE agent_id = ? AND id = ?`,
    [agentId, policyId],
  );
  if (!policy) throw new HttpError("Policy not found.", 404);
  return policy;
}

async function mustDocument(sql: Sql, agentId: string, documentId: string): Promise<DocumentRow> {
  const row = await sql.get<DocumentRow>("SELECT * FROM client_documents WHERE id = ? AND agent_id = ?", [documentId, agentId]);
  if (!row) throw new HttpError("That document was not found.", 404);
  return row;
}

function isPdf(bytes: Uint8Array): boolean {
  return bytes.length > 4 && bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46;
}

function cleanName(name: string): string {
  const trimmed = name.replace(/[\r\n]/g, "").trim() || "document.pdf";
  return trimmed.slice(0, 180);
}

function randomToken(): string {
  return [...crypto.getRandomValues(new Uint8Array(24))].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function sha256(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function base64ToBytes(value: string): Uint8Array {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}
