import { evaluateAlert } from "../domain/alerts";
import { hasProductAccess } from "../domain/billing";
import { compMap } from "./admin";
import { staleCarrierNames } from "./carrier-book";
import { todayIso } from "../domain/values";
import type { AgentRow, PolicyRow } from "./repo";
import type { Sql } from "./sql";

export type AlertSummary = {
  agent: AgentRow;
  subject: string;
  body: string;
  flagged: { policyId: string; clientName: string; reason: string }[];
};

export async function runDailyAlerts(
  sql: Sql,
  options: {
    now?: Date;
    graceWarningDays: number;
    deliver: (summary: AlertSummary) => Promise<"sent" | "logged" | "failed">;
  },
): Promise<AlertSummary[]> {
  const now = options.now ?? new Date();
  const today = todayIso(now);
  const stamp = now.toISOString();
  const agents = await sql.all<AgentRow>("SELECT * FROM agents");
  const comps = await compMap(sql);
  const summaries: AlertSummary[] = [];
  for (const agent of agents) {
    if (
      !hasProductAccess({
        subscriptionStatus: agent.subscription_status,
        trialEndsAt: agent.trial_ends_at,
        now: stamp,
        comp: comps.get(agent.id) ?? null,
        disabled: Boolean(agent.disabled),
      })
    ) {
      continue;
    }
    const policies = await sql.all<PolicyRow>("SELECT * FROM policies WHERE agent_id = ?", [agent.id]);
    const flagged: AlertSummary["flagged"] = [];
    for (const policy of policies) {
      const decision = evaluateAlert(
        {
          id: policy.id,
          status: policy.status,
          paidToDate: policy.paid_to_date,
          graceEnd: policy.grace_end,
          potentialLapse: Boolean(policy.potential_lapse),
        },
        today,
        options.graceWarningDays,
      );
      if (decision.clear) {
        await sql.run(
          "UPDATE policies SET potential_lapse = 0, updated_at = ? WHERE agent_id = ? AND id = ?",
          [stamp, agent.id, policy.id],
        );
      }
      if (decision.flag) {
        await sql.run(
          `UPDATE policies SET potential_lapse = 1, updated_at = ?,
             date_flagged = COALESCE(date_flagged, ?),
             lapse_reason = CASE WHEN lapse_reason = '' THEN ? ELSE lapse_reason END
           WHERE agent_id = ? AND id = ?`,
          [stamp, today, decision.reason, agent.id, policy.id],
        );
      }
      if (decision.newlyFlagged && decision.reason) {
        flagged.push({ policyId: policy.id, clientName: policy.client_name, reason: decision.reason });
      }
    }
    const changes = await sql.all<{ id: string; client_name: string; policy_number: string; change_text: string }>(
      `SELECT id, client_name, policy_number, change_text FROM import_changes
       WHERE agent_id = ? AND alerted_at IS NULL
         AND (change_text LIKE '%to Lapsed%' OR change_text LIKE '%potential lapse%'
           OR change_text LIKE '%Lapse pending%' OR change_text LIKE '%Initial premium failed%')
       ORDER BY created_at ASC`,
      [agent.id],
    );
    if (flagged.length === 0 && changes.length === 0) continue;
    const subject = flagged.length
      ? `Retain: ${flagged.length} ${flagged.length === 1 ? "policy" : "policies"} newly at risk`
      : "Retain: carrier report changes";
    const lines = flagged.map((item) => {
      const policy = policies.find((row) => row.id === item.policyId);
      return `${item.clientName} | ${policy?.carrier ?? ""} ${policy?.policy_number ?? ""} | ${item.reason} | grace ${policy?.grace_end ?? "not set"}`;
    });
    const changeLines = changes.map((item) => `${item.client_name} | ${item.policy_number} | ${item.change_text}`);
    const body = [
      `Good morning ${agent.name.split(" ")[0] || "there"},`,
      "",
      ...(lines.length ? ["These policies were newly flagged this morning:", ...lines.map((line) => `- ${line}`), ""] : []),
      ...(changeLines.length ? ["Carrier report changes:", ...changeLines.map((line) => `- ${line}`), ""] : []),
      "Open Retain and review the At Risk tab. Texts still wait for your approval.",
    ].join("\n");
    const summary = { agent, subject, body, flagged };
    const status = await options.deliver(summary);
    await sql.run(
      "INSERT INTO email_outbox (id, agent_id, subject, body, status, created_at) VALUES (?, ?, ?, ?, ?, ?)",
      [crypto.randomUUID(), agent.id, subject, body, status, stamp],
    );
    if (changes.length) {
      await sql.run(
        `UPDATE import_changes SET alerted_at = ? WHERE agent_id = ? AND id IN (${changes.map(() => "?").join(", ")})`,
        [stamp, agent.id, ...changes.map((item) => item.id)],
      );
    }
    summaries.push(summary);
  }
  return summaries;
}

export async function runReportReminders(
  sql: Sql,
  options: {
    now?: Date;
    emailConfigured: boolean;
    deliver: (summary: { agent: AgentRow; subject: string; body: string }) => Promise<"sent" | "logged" | "failed">;
  },
): Promise<{ agentId: string; carriers: string[] }[]> {
  if (!options.emailConfigured) return [];
  const now = options.now ?? new Date();
  const stamp = now.toISOString();
  const agents = await sql.all<AgentRow>("SELECT * FROM agents");
  const comps = await compMap(sql);
  const sent: { agentId: string; carriers: string[] }[] = [];
  for (const agent of agents) {
    if (
      !hasProductAccess({
        subscriptionStatus: agent.subscription_status,
        trialEndsAt: agent.trial_ends_at,
        now: stamp,
        comp: comps.get(agent.id) ?? null,
        disabled: Boolean(agent.disabled),
      })
    ) {
      continue;
    }
    const stale = await staleCarrierNames(sql, agent.id, stamp);
    if (stale.length === 0) continue;
    const previous = await sql.get<{ last_sent_at: string }>("SELECT last_sent_at FROM report_reminders WHERE agent_id = ?", [agent.id]);
    if (previous && now.getTime() - new Date(previous.last_sent_at).getTime() < 7 * 86_400_000) continue;
    const subject = "Upload fresh carrier reports";
    const body = [
      `Hi ${agent.name.split(" ")[0] || "there"},`,
      "",
      "Upload fresh carrier reports for:",
      ...stale.map((name) => `- ${name}`),
      "",
      "A carrier is stale when its report is more than 7 days old.",
    ].join("\n");
    const status = await options.deliver({ agent, subject, body });
    await sql.run(
      "INSERT INTO email_outbox (id, agent_id, subject, body, status, created_at) VALUES (?, ?, ?, ?, ?, ?)",
      [crypto.randomUUID(), agent.id, subject, body, status, stamp],
    );
    await sql.run(
      `INSERT INTO report_reminders (agent_id, last_sent_at) VALUES (?, ?)
       ON CONFLICT(agent_id) DO UPDATE SET last_sent_at = excluded.last_sent_at`,
      [agent.id, stamp],
    );
    sent.push({ agentId: agent.id, carriers: stale });
  }
  return sent;
}
