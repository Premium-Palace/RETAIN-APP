import { evaluateAlert } from "../domain/alerts";
import { hasProductAccess } from "../domain/billing";
import { compMap } from "./admin";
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
    if (flagged.length === 0) continue;
    const subject = `Retain: ${flagged.length} ${flagged.length === 1 ? "policy" : "policies"} newly at risk`;
    const lines = flagged.map((item) => {
      const policy = policies.find((row) => row.id === item.policyId);
      return `${item.clientName} | ${policy?.carrier ?? ""} ${policy?.policy_number ?? ""} | ${item.reason} | grace ${policy?.grace_end ?? "not set"}`;
    });
    const body = [
      `Good morning ${agent.name.split(" ")[0] || "there"},`,
      "",
      "These policies were newly flagged this morning:",
      ...lines.map((line) => `- ${line}`),
      "",
      "Open Retain and review the At Risk tab. Texts still wait for your approval.",
    ].join("\n");
    const summary = { agent, subject, body, flagged };
    const status = await options.deliver(summary);
    await sql.run(
      "INSERT INTO email_outbox (id, agent_id, subject, body, status, created_at) VALUES (?, ?, ?, ?, ?, ?)",
      [crypto.randomUUID(), agent.id, subject, body, status, stamp],
    );
    summaries.push(summary);
  }
  return summaries;
}
