import { computeKpis, isAtRisk, isStatus } from "../domain/book";
import {
  ASSISTANT_SYSTEM_PROMPT,
  ASSISTANT_TOOLS,
  cannedAssistantReply,
  explainFlag,
  isReadTool,
  isWriteTool,
  type ToolSpec,
} from "../domain/assistant";
import { FIELD_LABELS, IMPORT_FIELDS, parseCsv, planImport, suggestMapping, type ImportField } from "../domain/csv";
import { formatDate, todayIso } from "../domain/values";
import type { AgentRow, PolicyInput, PolicyRow } from "./repo";
import {
  createPolicy,
  getAgent,
  getPolicy,
  HttpError,
  insertMessage,
  listDedupeKeys,
  listPolicies,
  updatePolicy,
} from "./repo";
import type { Sql } from "./sql";

export type ChatTurn = {
  content: string;
  toolCalls: { id: string; name: string; arguments: Record<string, unknown> }[];
};

export type ModelMessage =
  | { role: "system" | "user"; content: string }
  | {
      role: "assistant";
      content: string;
      toolCalls?: { id: string; name: string; arguments: Record<string, unknown> }[];
    }
  | { role: "tool"; toolCallId: string; name: string; content: string };

export type ChatFn = (messages: ModelMessage[], tools: ToolSpec[]) => Promise<ChatTurn>;

export type DraftFollowUp = (input: {
  policy: PolicyRow;
  tone: "friendly" | "firm";
  agent: AgentRow;
}) => Promise<{ text: string; source: "llm" | "template" }>;

export type AssistantActionView = {
  id: string;
  tool: string;
  summary: string;
  status: string;
  result: string;
};

export type AssistantMessageView = {
  id: string;
  role: string;
  body: string;
  createdAt: string;
  actions: AssistantActionView[];
};

export type AssistantThreadView = {
  id: string;
  title: string;
  updatedAt: string;
};

type ThreadRow = {
  id: string;
  agent_id: string;
  title: string;
  created_at: string;
  updated_at: string;
};

type MessageRow = {
  id: string;
  thread_id: string;
  agent_id: string;
  role: string;
  body: string;
  created_at: string;
};

type ActionRow = {
  id: string;
  agent_id: string;
  thread_id: string;
  message_id: string;
  tool: string;
  summary: string;
  args_json: string;
  status: string;
  result: string;
  created_at: string;
  resolved_at: string | null;
};

type StagedWrite = {
  tool: string;
  summary: string;
  args: Record<string, unknown>;
  modelNote: string;
};

export async function loadAssistant(sql: Sql, agentId: string, threadId?: string | null) {
  const threads = await listThreads(sql, agentId);
  const active = threadId ? await ownedThread(sql, agentId, threadId) : threads[0];
  const messages = active ? await messagesFor(sql, agentId, active.id) : [];
  return {
    threads: threads.map(toThreadView),
    activeThreadId: active?.id ?? null,
    messages,
  };
}

export async function startThread(sql: Sql, agentId: string, now: string): Promise<AssistantThreadView> {
  const id = crypto.randomUUID();
  await sql.run(
    "INSERT INTO assistant_threads (id, agent_id, title, created_at, updated_at) VALUES (?, ?, 'New chat', ?, ?)",
    [id, agentId, now, now],
  );
  return { id, title: "New chat", updatedAt: now };
}

export async function answerAgent(input: {
  sql: Sql;
  agent: AgentRow;
  threadId?: string | null;
  text: string;
  now: string;
  configured: boolean;
  graceWarningDays: number;
  chat?: ChatFn;
}): Promise<{ threadId: string; messages: AssistantMessageView[] }> {
  const text = input.text.trim();
  if (!text) throw new HttpError("Write a message first.", 400);
  if (text.length > 4000) throw new HttpError("That message is too long.", 400);
  const thread = input.threadId
    ? await ownedThread(input.sql, input.agent.id, input.threadId)
    : await latestOrCreate(input.sql, input.agent.id, input.now);
  if (!thread) throw new HttpError("Chat not found.", 404);
  if (thread.title === "New chat") {
    const title = text.replace(/\s+/g, " ").slice(0, 60);
    await input.sql.run("UPDATE assistant_threads SET title = ? WHERE agent_id = ? AND id = ?", [
      title,
      input.agent.id,
      thread.id,
    ]);
  }
  await insertChat(input.sql, thread.id, input.agent.id, "user", text, input.now);
  const answeredAt = new Date(new Date(input.now).getTime() + 1).toISOString();

  let body = "";
  let staged: StagedWrite[] = [];
  if (!input.configured || !input.chat) {
    body = cannedAssistantReply(text);
  } else {
    try {
      const turn = await runModel(input, thread.id, text);
      body = turn.body;
      staged = turn.staged;
    } catch (error) {
      console.error(error);
      body = "The assistant could not reach the model. Try again in a moment.";
    }
  }
  const messageId = await insertChat(input.sql, thread.id, input.agent.id, "assistant", body, answeredAt);
  for (const action of staged) {
    await input.sql.run(
      `INSERT INTO assistant_actions (
        id, agent_id, thread_id, message_id, tool, summary, args_json, status, result, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', '', ?)`,
      [
        crypto.randomUUID(),
        input.agent.id,
        thread.id,
        messageId,
        action.tool,
        action.summary,
        JSON.stringify(action.args),
        answeredAt,
      ],
    );
  }
  await input.sql.run("UPDATE assistant_threads SET updated_at = ? WHERE agent_id = ? AND id = ?", [
    answeredAt,
    input.agent.id,
    thread.id,
  ]);
  return { threadId: thread.id, messages: await messagesFor(input.sql, input.agent.id, thread.id) };
}

export async function confirmAssistantAction(input: {
  sql: Sql;
  agent: AgentRow;
  actionId: string;
  now: string;
  draftFollowUp: DraftFollowUp;
}): Promise<{ threadId: string; messages: AssistantMessageView[] }> {
  const action = await ownedAction(input.sql, input.agent.id, input.actionId);
  if (action.status !== "pending") throw new HttpError("That action is already settled.", 400);
  let result = "";
  let status = "confirmed";
  try {
    result = await applyWrite(input.sql, input.agent, action.tool, parseArgs(action.args_json), input.now, input.draftFollowUp);
  } catch (error) {
    status = "failed";
    result = error instanceof HttpError ? error.message : "That change could not be saved.";
  }
  await input.sql.run(
    "UPDATE assistant_actions SET status = ?, result = ?, resolved_at = ? WHERE agent_id = ? AND id = ?",
    [status, result, input.now, input.agent.id, action.id],
  );
  const note = status === "confirmed" ? result : `Not saved. ${result}`;
  await insertChat(input.sql, action.thread_id, input.agent.id, "assistant", note, input.now);
  await input.sql.run("UPDATE assistant_threads SET updated_at = ? WHERE agent_id = ? AND id = ?", [
    input.now,
    input.agent.id,
    action.thread_id,
  ]);
  return { threadId: action.thread_id, messages: await messagesFor(input.sql, input.agent.id, action.thread_id) };
}

export async function cancelAssistantAction(input: {
  sql: Sql;
  agentId: string;
  actionId: string;
  now: string;
}): Promise<{ threadId: string; messages: AssistantMessageView[] }> {
  const action = await ownedAction(input.sql, input.agentId, input.actionId);
  if (action.status !== "pending") throw new HttpError("That action is already settled.", 400);
  await input.sql.run(
    "UPDATE assistant_actions SET status = 'cancelled', result = ?, resolved_at = ? WHERE agent_id = ? AND id = ?",
    ["Cancelled. Nothing was changed.", input.now, input.agentId, action.id],
  );
  await insertChat(
    input.sql,
    action.thread_id,
    input.agentId,
    "assistant",
    "Cancelled. Nothing was changed.",
    input.now,
  );
  return { threadId: action.thread_id, messages: await messagesFor(input.sql, input.agentId, action.thread_id) };
}

export async function runReadTool(
  sql: Sql,
  agentId: string,
  name: string,
  args: Record<string, unknown>,
  graceWarningDays: number,
  now: string,
): Promise<{ summary: string; data: unknown }> {
  if (name === "search_policies") return searchPolicies(sql, agentId, args);
  if (name === "summarize_book") return summarizeBook(sql, agentId);
  if (name === "explain_policy") return explainPolicy(sql, agentId, args, graceWarningDays, now);
  if (name === "guide_csv_import") return guideImport(sql, agentId, args);
  throw new HttpError("That tool is not available.", 400);
}

async function runModel(
  input: {
    sql: Sql;
    agent: AgentRow;
    now: string;
    graceWarningDays: number;
    chat?: ChatFn;
  },
  threadId: string,
  latestUserText: string,
): Promise<{ body: string; staged: StagedWrite[] }> {
  const history = await input.sql.all<MessageRow>(
    "SELECT * FROM assistant_messages WHERE agent_id = ? AND thread_id = ? ORDER BY created_at ASC",
    [input.agent.id, threadId],
  );
  const messages: ModelMessage[] = [
    { role: "system", content: ASSISTANT_SYSTEM_PROMPT },
    ...history.slice(-16).map((row) => ({ role: row.role === "assistant" ? "assistant" as const : "user" as const, content: row.body })),
  ];
  if (messages.at(-1)?.content !== latestUserText) messages.push({ role: "user", content: latestUserText });
  const staged: StagedWrite[] = [];
  const readNotes: string[] = [];
  let lastText = "";
  const chat = input.chat;
  if (!chat) return { body: cannedAssistantReply(latestUserText), staged };
  for (let step = 0; step < 3; step += 1) {
    const turn = await chat(messages, ASSISTANT_TOOLS);
    lastText = turn.content?.trim() ?? "";
    const calls = turn.toolCalls.slice(0, 6);
    if (calls.length === 0) break;
    messages.push({ role: "assistant", content: lastText, toolCalls: calls });
    for (const call of calls) {
      if (isWriteTool(call.name)) {
        const proposal = await stageWrite(input.sql, input.agent.id, call.name, call.arguments ?? {});
        if (proposal.summary) staged.push(proposal);
        messages.push({ role: "tool", toolCallId: call.id, name: call.name, content: proposal.modelNote });
      } else if (isReadTool(call.name)) {
        const result = await runReadTool(input.sql, input.agent.id, call.name, call.arguments ?? {}, input.graceWarningDays, input.now);
        readNotes.push(result.summary);
        messages.push({
          role: "tool",
          toolCallId: call.id,
          name: call.name,
          content: JSON.stringify(result.data).slice(0, 8000),
        });
      } else {
        messages.push({
          role: "tool",
          toolCallId: call.id,
          name: call.name,
          content: "That tool is not available. Do not invent the result.",
        });
      }
    }
    if (staged.length > 0) break;
  }
  let body = lastText;
  if (staged.length > 0) {
    const lead = body || "I can do that after you confirm.";
    body = /nothing is saved until you approve/i.test(lead) ? lead : `${lead} Nothing is saved until you approve the card below.`;
  } else if (!body) {
    body = readNotes.filter(Boolean).join("\n\n") || "I could not find a match in your book.";
  }
  return { body, staged };
}

async function stageWrite(sql: Sql, agentId: string, tool: string, args: Record<string, unknown>): Promise<StagedWrite> {
  try {
    if (tool === "create_policy") {
      const input = policyInput(args, true);
      if (!input.clientName || !input.carrier || !input.policyNumber || !isStatus(input.status)) {
        return { tool, args, summary: "", modelNote: "Client name, carrier, policy number, and a known status are required." };
      }
      return {
        tool,
        args: input,
        summary: `Add ${input.clientName}, ${input.carrier} policy ${input.policyNumber}, status ${input.status}.`,
        modelNote: "Proposal only. The policy is not in the book until the agent confirms the card.",
      };
    }
    if (tool === "update_policy") {
      const policyId = stringArg(args.policyId);
      const existing = policyId ? await getPolicy(sql, agentId, policyId) : undefined;
      if (!existing) {
        return { tool, args, summary: "", modelNote: "Policy not found in this book. Search again. Do not update another agent's policy." };
      }
      const patch = policyInput(args, false);
      if (Object.keys(patch).length === 0) {
        return { tool, args, summary: "", modelNote: "Say which fields to change." };
      }
      const next = mergePolicy(existing, patch);
      return {
        tool,
        args: { policyId: existing.id, ...patch },
        summary: updateSummary(existing, next),
        modelNote: "Proposal only. The policy is unchanged until the agent confirms the card.",
      };
    }
    if (tool === "draft_follow_up") {
      const policyId = stringArg(args.policyId);
      const existing = policyId ? await getPolicy(sql, agentId, policyId) : undefined;
      if (!existing) {
        return { tool, args, summary: "", modelNote: "Policy not found in this book. Do not draft for another agent." };
      }
      const tone = args.tone === "firm" ? "firm" : "friendly";
      return {
        tool,
        args: { policyId: existing.id, tone },
        summary: `Save a ${tone} follow-up draft for ${existing.client_name}. It will not be sent. Approve and send still happens on that message.`,
        modelNote: "Proposal only. No draft is saved and no text is sent until the agent confirms. Sending still requires Approve and send.",
      };
    }
  } catch (error) {
    const message = error instanceof HttpError ? error.message : "That change is not valid.";
    return { tool, args, summary: "", modelNote: message };
  }
  return { tool, args, summary: "", modelNote: "That tool is not available." };
}

async function applyWrite(
  sql: Sql,
  agent: AgentRow,
  tool: string,
  args: Record<string, unknown>,
  now: string,
  draftFollowUp: DraftFollowUp,
): Promise<string> {
  if (tool === "create_policy") {
    const saved = await createPolicy(sql, agent.id, policyInput(args, true), now);
    return `Added ${saved.client_name}, ${saved.carrier} ${saved.policy_number}.`;
  }
  if (tool === "update_policy") {
    const policyId = stringArg(args.policyId);
    const existing = policyId ? await getPolicy(sql, agent.id, policyId) : undefined;
    if (!existing) throw new HttpError("Policy not found.", 404);
    const saved = await updatePolicy(sql, agent.id, existing.id, mergePolicy(existing, policyInput(args, false)), now);
    if (!saved) throw new HttpError("Policy not found.", 404);
    return `Updated ${saved.client_name}, ${saved.carrier} ${saved.policy_number}.`;
  }
  if (tool === "draft_follow_up") {
    const policyId = stringArg(args.policyId);
    const policy = policyId ? await getPolicy(sql, agent.id, policyId) : undefined;
    if (!policy) throw new HttpError("Policy not found.", 404);
    const freshAgent = (await getAgent(sql, agent.id)) ?? agent;
    const tone = args.tone === "firm" ? "firm" : "friendly";
    const draft = await draftFollowUp({ policy, tone, agent: freshAgent });
    const message = await insertMessage(
      sql,
      {
        agent_id: agent.id,
        policy_id: policy.id,
        direction: "outbound",
        body: draft.text,
        tone,
        status: "draft",
        to_number: policy.phone,
        from_number: null,
        twilio_sid: null,
        error: null,
        source: draft.source,
        approved_at: null,
      },
      now,
    );
    if (message.status !== "draft" || message.approved_at) {
      throw new HttpError("Draft was not saved as an unsent message.", 500);
    }
    return `Saved a ${tone} draft for ${policy.client_name}. It is not sent. Open Follow-ups and use Approve and send when you are ready.`;
  }
  throw new HttpError("That action is not available.", 400);
}

async function searchPolicies(sql: Sql, agentId: string, args: Record<string, unknown>) {
  const view = args.view === "at-risk" || args.view === "pending" ? args.view : "book";
  const status = typeof args.status === "string" ? args.status : "";
  const query = typeof args.query === "string" ? args.query : typeof args.q === "string" ? args.q : "";
  const rows = await listPolicies(sql, agentId, { q: query, status, view });
  const limited = rows.slice(0, 25).map(briefPolicy);
  const summary = limited.length
    ? `Found ${rows.length} in your book. Showing ${limited.map((row) => row.clientName).join(", ")}.`
    : "No policies in your book matched.";
  return { summary, data: { count: rows.length, policies: limited } };
}

async function summarizeBook(sql: Sql, agentId: string) {
  const rows = await listPolicies(sql, agentId, {});
  const kpis = computeKpis(rows.map((row) => ({ status: row.status, potentialLapse: Boolean(row.potential_lapse) })));
  const atRisk = rows.filter((row) => isAtRisk(row.status, Boolean(row.potential_lapse))).slice(0, 15).map(briefPolicy);
  const pending = rows.filter((row) => row.status === "Pending issuance").slice(0, 15).map(briefPolicy);
  const summary = [
    `Your book has ${kpis.total} policies.`,
    `Persistency ${percent(kpis.persistency)}. Lapse rate ${percent(kpis.lapseRate)}.`,
    `${kpis.atRisk} at risk. ${kpis.pendingIssuance} pending issuance. ${kpis.saves} saves.`,
  ].join(" ");
  return { summary, data: { kpis, atRisk, pending } };
}

async function explainPolicy(sql: Sql, agentId: string, args: Record<string, unknown>, graceWarningDays: number, now: string) {
  const policyId = stringArg(args.policyId);
  const policy = policyId ? await getPolicy(sql, agentId, policyId) : undefined;
  if (!policy || policy.agent_id !== agentId) {
    return { summary: "That policy is not in your book.", data: { found: false } };
  }
  const summary = explainFlag(
    {
      clientName: policy.client_name,
      status: policy.status,
      paidToDate: policy.paid_to_date,
      graceEnd: policy.grace_end,
      potentialLapse: Boolean(policy.potential_lapse),
      lapseReason: policy.lapse_reason,
    },
    todayIso(new Date(now)),
    graceWarningDays,
  );
  return { summary, data: { found: true, policy: briefPolicy(policy), explanation: summary } };
}

async function guideImport(sql: Sql, agentId: string, args: Record<string, unknown>) {
  const steps = [
    "Open Import and upload a CSV.",
    "Map columns, then map any status Retain does not already know.",
    "Rows match on carrier, policy number, and writing agent inside your book only.",
    "Commit on the Import page. This chat does not write the file.",
  ];
  const fields = IMPORT_FIELDS.map((field) => FIELD_LABELS[field]);
  const csv = typeof args.csv === "string" ? args.csv.slice(0, 80_000) : "";
  if (!csv.trim()) {
    return { summary: steps.join(" "), data: { steps, fields, preview: null } };
  }
  const parsed = parseCsv(csv);
  const mapping = suggestMapping(parsed.headers);
  const plan = planImport({
    headers: parsed.headers,
    rows: parsed.rows,
    mapping,
    statusMap: {},
    existingKeys: await listDedupeKeys(sql, agentId),
  });
  const summary = `Preview only: ${plan.creates.length} new, ${plan.updates.length} updates, ${plan.errors.length} rows need attention. Open Import to commit.`;
  return {
    summary,
    data: {
      steps,
      fields,
      preview: {
        headers: parsed.headers,
        rowCount: parsed.rows.length,
        mapping: mappedLabels(mapping),
        creates: plan.creates.length,
        updates: plan.updates.length,
        errors: plan.errors.slice(0, 8),
      },
    },
  };
}

function mappedLabels(mapping: Partial<Record<ImportField, string | null>>) {
  return Object.fromEntries(IMPORT_FIELDS.map((field) => [FIELD_LABELS[field], mapping[field] ?? null]));
}

function briefPolicy(row: PolicyRow) {
  return {
    id: row.id,
    clientName: row.client_name,
    phone: row.phone,
    carrier: row.carrier,
    policyNumber: row.policy_number,
    product: row.product,
    status: row.status,
    monthlyPremium: row.monthly_premium,
    paidToDate: row.paid_to_date,
    graceEnd: row.grace_end,
    potentialLapse: Boolean(row.potential_lapse),
    lapseReason: row.lapse_reason,
    notes: row.notes,
    writingAgent: row.writing_agent,
    smsConsent: Boolean(row.sms_consent),
    smsOptedOut: Boolean(row.sms_opted_out),
  };
}

function percent(value: number | null): string {
  if (value == null) return "n/a";
  return `${Math.round(value * 1000) / 10}%`;
}

function policyInput(args: Record<string, unknown>, strict: boolean): PolicyInput {
  const clientName = stringArg(args.clientName) ?? "";
  const carrier = stringArg(args.carrier) ?? "";
  const policyNumber = stringArg(args.policyNumber) ?? "";
  const status = stringArg(args.status) ?? "";
  if (strict) {
    return {
      clientName,
      carrier,
      policyNumber,
      status,
      ...optionalPolicyFields(args),
    };
  }
  const patch: Partial<PolicyInput> = {};
  if (has(args, "clientName")) patch.clientName = clientName;
  if (has(args, "carrier")) patch.carrier = carrier;
  if (has(args, "policyNumber")) patch.policyNumber = policyNumber;
  if (has(args, "status")) patch.status = status;
  return { ...patch, ...optionalPolicyFields(args) } as PolicyInput;
}

function optionalPolicyFields(args: Record<string, unknown>): Partial<PolicyInput> {
  const patch: Partial<PolicyInput> = {};
  if (has(args, "phone")) patch.phone = stringArg(args.phone) ?? "";
  if (has(args, "product")) patch.product = stringArg(args.product) ?? "";
  if (has(args, "writingAgent")) patch.writingAgent = stringArg(args.writingAgent) ?? "";
  if (has(args, "notes")) patch.notes = stringArg(args.notes) ?? "";
  if (has(args, "lapseReason")) patch.lapseReason = stringArg(args.lapseReason) ?? "";
  if (has(args, "effectiveDate")) patch.effectiveDate = stringArg(args.effectiveDate);
  if (has(args, "dateFlagged")) patch.dateFlagged = stringArg(args.dateFlagged);
  if (has(args, "paidToDate")) patch.paidToDate = stringArg(args.paidToDate);
  if (has(args, "graceEnd")) patch.graceEnd = stringArg(args.graceEnd);
  if (has(args, "faceAmount")) patch.faceAmount = numberArg(args.faceAmount);
  if (has(args, "monthlyPremium")) patch.monthlyPremium = numberArg(args.monthlyPremium);
  if (has(args, "draftDay")) patch.draftDay = numberArg(args.draftDay);
  if (has(args, "potentialLapse")) patch.potentialLapse = Boolean(args.potentialLapse);
  if (has(args, "smsConsent")) patch.smsConsent = Boolean(args.smsConsent);
  return patch;
}

function mergePolicy(existing: PolicyRow, patch: Partial<PolicyInput>): PolicyInput {
  return {
    clientName: patch.clientName ?? existing.client_name,
    phone: patch.phone ?? existing.phone,
    carrier: patch.carrier ?? existing.carrier,
    policyNumber: patch.policyNumber ?? existing.policy_number,
    product: patch.product ?? existing.product,
    faceAmount: patch.faceAmount === undefined ? existing.face_amount : patch.faceAmount,
    monthlyPremium: patch.monthlyPremium === undefined ? existing.monthly_premium : patch.monthlyPremium,
    draftDay: patch.draftDay === undefined ? existing.draft_day : patch.draftDay,
    effectiveDate: patch.effectiveDate === undefined ? existing.effective_date : patch.effectiveDate,
    writingAgent: patch.writingAgent ?? existing.writing_agent,
    status: patch.status ?? existing.status,
    notes: patch.notes ?? existing.notes,
    lapseReason: patch.lapseReason ?? existing.lapse_reason,
    dateFlagged: patch.dateFlagged === undefined ? existing.date_flagged : patch.dateFlagged,
    paidToDate: patch.paidToDate === undefined ? existing.paid_to_date : patch.paidToDate,
    graceEnd: patch.graceEnd === undefined ? existing.grace_end : patch.graceEnd,
    potentialLapse: patch.potentialLapse === undefined ? Boolean(existing.potential_lapse) : patch.potentialLapse,
    smsConsent: patch.smsConsent === undefined ? Boolean(existing.sms_consent) : patch.smsConsent,
  };
}

function updateSummary(existing: PolicyRow, next: PolicyInput): string {
  const changes: string[] = [];
  if (next.notes !== existing.notes) changes.push("notes");
  if (next.status !== existing.status) changes.push(`status to ${next.status}`);
  if (next.clientName !== existing.client_name) changes.push("client name");
  if (next.phone !== existing.phone) changes.push("phone");
  if (next.carrier !== existing.carrier) changes.push("carrier");
  if (next.policyNumber !== existing.policy_number) changes.push("policy number");
  if (next.monthlyPremium !== existing.monthly_premium) changes.push("premium");
  if (next.graceEnd !== existing.grace_end) changes.push(`grace end to ${formatDate(next.graceEnd) || "blank"}`);
  if (next.paidToDate !== existing.paid_to_date) changes.push("paid-to date");
  const detail = changes.length ? changes.join(", ") : "the fields you named";
  return `Update ${existing.client_name}, ${existing.carrier} ${existing.policy_number}: ${detail}.`;
}

async function listThreads(sql: Sql, agentId: string): Promise<ThreadRow[]> {
  return sql.all<ThreadRow>(
    "SELECT * FROM assistant_threads WHERE agent_id = ? ORDER BY updated_at DESC LIMIT 30",
    [agentId],
  );
}

async function latestOrCreate(sql: Sql, agentId: string, now: string): Promise<ThreadRow> {
  const latest = await sql.get<ThreadRow>(
    "SELECT * FROM assistant_threads WHERE agent_id = ? ORDER BY updated_at DESC LIMIT 1",
    [agentId],
  );
  if (latest) return latest;
  const created = await startThread(sql, agentId, now);
  const row = await ownedThread(sql, agentId, created.id);
  if (!row) throw new HttpError("Chat could not be opened.", 500);
  return row;
}

async function ownedThread(sql: Sql, agentId: string, threadId: string): Promise<ThreadRow | undefined> {
  return sql.get<ThreadRow>("SELECT * FROM assistant_threads WHERE agent_id = ? AND id = ?", [agentId, threadId]);
}

async function ownedAction(sql: Sql, agentId: string, actionId: string): Promise<ActionRow> {
  const action = await sql.get<ActionRow>("SELECT * FROM assistant_actions WHERE agent_id = ? AND id = ?", [agentId, actionId]);
  if (!action) throw new HttpError("That confirmation was not found.", 404);
  return action;
}

async function messagesFor(sql: Sql, agentId: string, threadId: string): Promise<AssistantMessageView[]> {
  const messages = await sql.all<MessageRow>(
    "SELECT * FROM assistant_messages WHERE agent_id = ? AND thread_id = ? ORDER BY created_at ASC",
    [agentId, threadId],
  );
  const actions = await sql.all<ActionRow>(
    "SELECT * FROM assistant_actions WHERE agent_id = ? AND thread_id = ? ORDER BY created_at ASC",
    [agentId, threadId],
  );
  return messages.map((message) => ({
    id: message.id,
    role: message.role,
    body: message.body,
    createdAt: message.created_at,
    actions: actions
      .filter((action) => action.message_id === message.id)
      .map((action) => ({
        id: action.id,
        tool: action.tool,
        summary: action.summary,
        status: action.status,
        result: action.result,
      })),
  }));
}

async function insertChat(sql: Sql, threadId: string, agentId: string, role: string, body: string, now: string): Promise<string> {
  const id = crypto.randomUUID();
  await sql.run(
    "INSERT INTO assistant_messages (id, thread_id, agent_id, role, body, created_at) VALUES (?, ?, ?, ?, ?, ?)",
    [id, threadId, agentId, role, body, now],
  );
  return id;
}

function toThreadView(row: ThreadRow): AssistantThreadView {
  return { id: row.id, title: row.title, updatedAt: row.updated_at };
}

function parseArgs(value: string): Record<string, unknown> {
  const parsed = JSON.parse(value) as unknown;
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
  return parsed as Record<string, unknown>;
}

function has(args: Record<string, unknown>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(args, key);
}

function stringArg(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

function numberArg(value: unknown): number | null {
  if (value == null || value === "") return null;
  const number = typeof value === "number" ? value : Number(value);
  return Number.isFinite(number) ? number : null;
}
