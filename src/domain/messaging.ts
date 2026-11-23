export const OPT_OUT_LINE = "Reply STOP to opt out.";

export const TEMPLATES = {
  potential: {
    friendly:
      "Hi {FirstName}, this is {AgentName}. Your {Carrier} life insurance policy has a missed payment and is at risk of lapsing. To keep your coverage in force, it needs to be paid before {GraceDate}. Please call me today at {Phone} so we can get this fixed right away. Reply STOP to opt out.",
    firm:
      "Hi {FirstName}, this is {AgentName}. Your {Carrier} policy missed a payment and is at risk of lapsing. It has to be paid before {GraceDate} to stay in force. Call me today at {Phone} and I will help you sort it out. Reply STOP to opt out.",
  },
  lapsed: {
    friendly:
      "Hi {FirstName}, this is {AgentName}. I saw your {Carrier} life insurance policy lapsed after a payment was missed. I'd like to help you look at whether it can be reinstated. Would it be ok if I gave you a quick call this week? Reply here or call {Phone}. Reply STOP to opt out.",
    firm:
      "Hi {FirstName}, this is {AgentName}. Your {Carrier} life insurance policy lapsed after a missed payment. If you want to talk through reinstatement, call me at {Phone} this week. Reply STOP to opt out.",
  },
} as const;

export type DraftKind = keyof typeof TEMPLATES;
export type DraftTone = "friendly" | "firm";

const STOP_WORDS = new Set(["STOP", "STOPALL", "UNSUBSCRIBE", "CANCEL", "END", "QUIT"]);
const START_WORDS = new Set(["START", "UNSTOP", "YES"]);

export function draftKindForStatus(status: string): DraftKind {
  return status === "Lapsed" ? "lapsed" : "potential";
}

export function templateFor(kind: DraftKind, tone: DraftTone): string {
  return TEMPLATES[kind][tone];
}

export type TemplateFacts = {
  firstName: string;
  agentName: string;
  carrier: string;
  phone: string;
  graceDate: string;
  agencyName?: string;
};

export function fillTemplate(template: string, facts: TemplateFacts): string {
  const replacements: Record<string, string> = {
    "{FirstName}": facts.firstName || "there",
    "{AgentName}": facts.agentName || "your agent",
    "{AgencyName}": facts.agencyName || "your agency",
    "{Carrier}": facts.carrier || "your carrier",
    "{Phone}": facts.phone || "me",
    "{GraceDate}": facts.graceDate || "the end of the grace period",
  };
  let text = template;
  for (const [token, value] of Object.entries(replacements)) {
    text = text.split(token).join(value);
  }
  return ensureOptOut(text);
}

export function ensureOptOut(text: string): string {
  const trimmed = text.trim().replace(/^["']|["']$/g, "");
  const without = trimmed
    .replaceAll(OPT_OUT_LINE, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return without ? `${without} ${OPT_OUT_LINE}` : OPT_OUT_LINE;
}

export function classifyInbound(body: string): "stop" | "start" | "other" {
  const token = body.trim().toUpperCase();
  if (STOP_WORDS.has(token)) return "stop";
  if (START_WORDS.has(token)) return "start";
  return "other";
}

export function decideSend(input: {
  body: string;
  consent: boolean;
  optedOut: boolean;
  twilioReady: boolean;
  approved: boolean;
}): { ok: true } | { ok: false; reason: string } {
  if (!input.approved) {
    return { ok: false, reason: "Approve this message before it can be sent." };
  }
  if (input.optedOut) {
    return { ok: false, reason: "This client opted out. Future texts are blocked." };
  }
  if (!input.consent) {
    return { ok: false, reason: "Record SMS consent before sending." };
  }
  if (!input.body.trim()) {
    return { ok: false, reason: "Write a message before sending." };
  }
  if (!input.body.trim().endsWith(OPT_OUT_LINE)) {
    return { ok: false, reason: "The message must end with Reply STOP to opt out." };
  }
  if (!input.twilioReady) {
    return { ok: false, reason: "Twilio is not configured. Connect a number before sending." };
  }
  return { ok: true };
}
