import { STATUSES } from "./book";
import { evaluateAlert } from "./alerts";
import { FIELD_LABELS, IMPORT_FIELDS } from "./csv";
import { formatDate } from "./values";

export const READ_TOOLS = ["search_policies", "summarize_book", "explain_policy", "guide_csv_import"] as const;
export const WRITE_TOOLS = ["create_policy", "update_policy", "draft_follow_up"] as const;

export type ReadTool = (typeof READ_TOOLS)[number];
export type WriteTool = (typeof WRITE_TOOLS)[number];
export type AssistantTool = ReadTool | WriteTool;

export function isReadTool(name: string): name is ReadTool {
  return (READ_TOOLS as readonly string[]).includes(name);
}

export function isWriteTool(name: string): name is WriteTool {
  return (WRITE_TOOLS as readonly string[]).includes(name);
}

export const ASSISTANT_SYSTEM_PROMPT = [
  "You are the Retain assistant for one life insurance agent.",
  "Help with retention, how to use Retain, and this agent's own book.",
  "Use tools for anything about their policies. Do not invent clients, premiums, dates, or policy numbers.",
  "Read tools run immediately. Write tools only propose a change. The app shows a confirm card. Do not say a change is saved until a later tool result says the agent confirmed it.",
  "You cannot send SMS. draft_follow_up only saves a draft. The agent still has to use Approve and send on that message.",
  "Never ask for or repeat API keys, passwords, or Twilio tokens.",
  "If a tool cannot find a policy, it is not in this agent's book. Say so.",
  "Write in plain sentences. Do not use em dashes.",
].join(" ");

const statusEnum = [...STATUSES];

export type ToolSpec = {
  name: AssistantTool;
  description: string;
  parameters: Record<string, unknown>;
};

const policyFields = {
  clientName: { type: "string" },
  phone: { type: "string" },
  carrier: { type: "string" },
  policyNumber: { type: "string" },
  product: { type: "string" },
  faceAmount: { type: "number" },
  monthlyPremium: { type: "number" },
  draftDay: { type: "integer" },
  effectiveDate: { type: "string", description: "YYYY-MM-DD" },
  writingAgent: { type: "string" },
  status: { type: "string", enum: statusEnum },
  notes: { type: "string" },
  lapseReason: { type: "string" },
  dateFlagged: { type: "string" },
  paidToDate: { type: "string" },
  graceEnd: { type: "string" },
  potentialLapse: { type: "boolean" },
  smsConsent: { type: "boolean" },
};

export const ASSISTANT_TOOLS: ToolSpec[] = [
  {
    name: "search_policies",
    description: "Search this agent's book by name, phone, carrier, policy number, product, writing agent, or notes. Optional status and view filters.",
    parameters: {
      type: "object",
      additionalProperties: false,
      properties: {
        query: { type: "string" },
        status: { type: "string", enum: statusEnum },
        view: { type: "string", enum: ["book", "at-risk", "pending"] },
      },
    },
  },
  {
    name: "summarize_book",
    description: "Summarize this agent's KPIs, at-risk policies, and pending issuance policies.",
    parameters: { type: "object", additionalProperties: false, properties: {} },
  },
  {
    name: "explain_policy",
    description: "Explain why one policy in this agent's book is flagged, or why it is not. Pass a policy id from search_policies.",
    parameters: {
      type: "object",
      additionalProperties: false,
      properties: {
        policyId: { type: "string" },
      },
      required: ["policyId"],
    },
  },
  {
    name: "guide_csv_import",
    description: "Explain how CSV import works. If the agent pasted CSV, preview the mapping for their book only. Do not commit the file.",
    parameters: {
      type: "object",
      additionalProperties: false,
      properties: {
        csv: { type: "string", description: "Optional CSV text to preview. Leave empty for instructions only." },
      },
    },
  },
  {
    name: "create_policy",
    description: "Propose adding one policy to this agent's book. It is not saved until the agent confirms the card.",
    parameters: {
      type: "object",
      additionalProperties: false,
      properties: policyFields,
      required: ["clientName", "carrier", "policyNumber", "status"],
    },
  },
  {
    name: "update_policy",
    description: "Propose an update to one policy in this agent's book, including notes. It is not saved until the agent confirms the card.",
    parameters: {
      type: "object",
      additionalProperties: false,
      properties: {
        policyId: { type: "string" },
        ...policyFields,
      },
      required: ["policyId"],
    },
  },
  {
    name: "draft_follow_up",
    description: "Propose a follow-up text draft for one policy. Saving the draft still requires the confirm card. It does not send the text.",
    parameters: {
      type: "object",
      additionalProperties: false,
      properties: {
        policyId: { type: "string" },
        tone: { type: "string", enum: ["friendly", "firm"] },
      },
      required: ["policyId"],
    },
  },
];

export type FlagInput = {
  clientName: string;
  status: string;
  paidToDate: string | null;
  graceEnd: string | null;
  potentialLapse: boolean;
  lapseReason: string;
};

export function explainFlag(policy: FlagInput, today: string, graceWarningDays: number): string {
  const decision = evaluateAlert(
    {
      id: "policy",
      status: policy.status,
      paidToDate: policy.paidToDate,
      graceEnd: policy.graceEnd,
      potentialLapse: policy.potentialLapse,
    },
    today,
    graceWarningDays,
  );
  const paid = policy.paidToDate ? ` Paid-to date ${formatDate(policy.paidToDate)}.` : "";
  const grace = policy.graceEnd ? ` Grace end ${formatDate(policy.graceEnd)}.` : "";
  const recorded = policy.lapseReason ? ` Recorded reason: ${policy.lapseReason}.` : "";
  if (policy.status === "Initial premium failed") {
    return `${policy.clientName} is at risk because the status is Initial premium failed. The first premium did not clear.${paid}${grace}`;
  }
  if (policy.status === "Lapsed") {
    return `${policy.clientName} is at risk because the status is Lapsed.${recorded}${paid}${grace}`;
  }
  if (policy.status === "Pending issuance") {
    return `${policy.clientName} is on the pending issuance list. That means the carrier has not issued the policy yet. It is not an at-risk flag.${paid}${grace}`;
  }
  if (policy.status === "Active" && (policy.potentialLapse || decision.reason)) {
    const why = policy.lapseReason || decision.reason || "the morning check flagged it";
    return `${policy.clientName} is an active policy flagged as a potential lapse because ${why}.${paid}${grace}`;
  }
  return `${policy.clientName} is ${policy.status} and is not flagged right now.${paid}${grace}`;
}

export function cannedAssistantReply(question: string): string {
  const text = question.toLowerCase();
  if (/\bkpi|persistency|lapse rate|saves\b/.test(text)) {
    return [
      "Persistency is in-force policies divided by in-force, lapsed, and lapse pending.",
      "Lapse rate is lapsed divided by in-force plus lapsed.",
      "At risk counts Initial premium failed, Lapsed, and Active policies flagged as a potential lapse.",
      "Saves are policies marked Reinstated.",
    ].join(" ");
  }
  if (/status|at risk|pending issuance|lapsed|what does/.test(text)) {
    return [
      "At risk shows Initial premium failed, Lapsed, and Active policies flagged as a potential lapse.",
      "Pending issuance shows only Pending issuance.",
      "An active policy is flagged when the paid-to date is past due, the grace period has ended, or grace end is inside the warning window.",
    ].join(" ");
  }
  if (/csv|import|spreadsheet|column/.test(text)) {
    return [
      "Open Import and upload a CSV.",
      "Map each column, then map any status Retain does not recognize.",
      "Rows match on carrier, policy number, and writing agent inside your book only.",
      `Columns you can map: ${IMPORT_FIELDS.map((field) => FIELD_LABELS[field]).join(", ")}.`,
      "The practice file demo-book.csv is fictional.",
    ].join(" ");
  }
  if (/follow|text|sms|approve|send|draft/.test(text)) {
    return [
      "Follow-ups drafts a text from the friendly or firm template.",
      "If a model key is set, the draft can come from that model and falls back to the template.",
      "Nothing is sent until you click Approve and send on that message.",
      "STOP opts that client out.",
    ].join(" ");
  }
  return [
    "The assistant is not configured, so this is a short guide rather than a look at your book.",
    "Ask about statuses, KPIs, at-risk flags, follow-up texts, or CSV import.",
    "Add an LLM API key when you want answers about your own policies.",
  ].join(" ");
}

export const CANNED_PROMPTS = [
  "What do the KPIs mean?",
  "Which statuses are at risk?",
  "How do I import a CSV?",
  "How do follow-up texts get sent?",
];
