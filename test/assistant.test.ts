import { describe, expect, it } from "vitest";
import { WRITE_TOOLS } from "../src/domain/assistant";
import { answerAgent, cancelAssistantAction, confirmAssistantAction, loadAssistant, runReadTool, type ChatFn } from "../src/server/assistant";
import { createPolicy, insertAgent, listPolicies } from "../src/server/repo";
import type { Sql } from "../src/server/sql";
import { createSql } from "./helpers";

const now = "2026-11-22T15:00:00.000Z";

async function agent(sql: Sql, email: string) {
  return insertAgent(sql, {
    email,
    passwordHash: "pbkdf2$test",
    name: email.startsWith("casey") ? "Casey Mora" : "Jordan Pike",
    phone: "+1 555-010-0199",
    agencyName: "Northwind Life",
    subscriptionStatus: "active",
    trialEndsAt: null,
    now,
  });
}

function chat(turn: ChatFn): ChatFn {
  return turn;
}

describe("assistant tenant isolation", () => {
  it("keeps search, explanations, chats, and confirms inside one book", async () => {
    const sql = createSql();
    const casey = await agent(sql, "casey@example.com");
    const jordan = await agent(sql, "jordan@example.com");
    const policy = await createPolicy(
      sql,
      casey.id,
      {
        clientName: "Elena Voss",
        carrier: "Northstar Life",
        policyNumber: "NS-44021",
        writingAgent: "Casey Mora",
        status: "Active",
        notes: "Keep this note",
        potentialLapse: true,
        lapseReason: "Paid-to date is past due",
        paidToDate: "2026-11-17",
        graceEnd: "2026-11-26",
      },
      now,
    );

    const jordanSearch = await runReadTool(sql, jordan.id, "search_policies", { query: "Elena" }, 7, now);
    expect(jordanSearch.data).toMatchObject({ count: 0, policies: [] });
    expect(JSON.stringify(jordanSearch)).not.toContain("Elena");

    const caseySearch = await runReadTool(sql, casey.id, "search_policies", { query: "Elena" }, 7, now);
    expect(caseySearch.data).toMatchObject({ count: 1 });

    const leaked = await runReadTool(sql, jordan.id, "explain_policy", { policyId: policy.id }, 7, now);
    expect(leaked.data).toMatchObject({ found: false });
    expect(JSON.stringify(leaked)).not.toContain("Elena");
    expect(JSON.stringify(leaked)).not.toContain("NS-44021");

    const proposed = await answerAgent({
      sql,
      agent: casey,
      text: "Update Elena's note",
      now,
      configured: true,
      graceWarningDays: 7,
      chat: chat(async () => ({
        content: "I can update that note after you confirm.",
        toolCalls: [{ id: "call-1", name: "update_policy", arguments: { policyId: policy.id, notes: "Changed note" } }],
      })),
    });
    const action = proposed.messages.flatMap((message) => message.actions).find((item) => item.status === "pending");
    expect(action?.summary).toMatch(/notes/);
    expect((await listPolicies(sql, casey.id, {}))[0]?.notes).toBe("Keep this note");

    const jordanView = await loadAssistant(sql, jordan.id, proposed.threadId);
    expect(jordanView.messages).toEqual([]);
    expect(jordanView.threads).toEqual([]);

    await expect(
      confirmAssistantAction({
        sql,
        agent: jordan,
        actionId: action!.id,
        now,
        draftFollowUp: async () => ({ text: "nope", source: "template" }),
      }),
    ).rejects.toThrow(/not found/);
    expect((await listPolicies(sql, casey.id, {}))[0]?.notes).toBe("Keep this note");

    await confirmAssistantAction({
      sql,
      agent: casey,
      actionId: action!.id,
      now: "2026-11-22T15:05:00.000Z",
      draftFollowUp: async () => ({ text: "nope", source: "template" }),
    });
    expect((await listPolicies(sql, casey.id, {}))[0]?.notes).toBe("Changed note");
    expect(await listPolicies(sql, jordan.id, {})).toEqual([]);
  });
});

describe("confirm before write", () => {
  it("does not create, update, or save a draft until the agent approves", async () => {
    const sql = createSql();
    const casey = await agent(sql, "casey@example.com");
    expect(WRITE_TOOLS).not.toContain("send_sms");

    const proposed = await answerAgent({
      sql,
      agent: casey,
      text: "Add Elena Voss",
      now,
      configured: true,
      graceWarningDays: 7,
      chat: chat(async () => ({
        content: "I can add Elena after you confirm.",
        toolCalls: [
          {
            id: "call-create",
            name: "create_policy",
            arguments: {
              clientName: "Elena Voss",
              carrier: "Northstar Life",
              policyNumber: "NS-1",
              status: "Active",
            },
          },
        ],
      })),
    });
    expect(await listPolicies(sql, casey.id, {})).toEqual([]);
    const createAction = proposed.messages.flatMap((message) => message.actions)[0];
    expect(createAction?.status).toBe("pending");
    expect(proposed.messages.at(-1)?.body).toMatch(/Nothing is saved until you approve/);

    await cancelAssistantAction({ sql, agentId: casey.id, actionId: createAction!.id, now: "2026-11-22T15:01:00.000Z" });
    expect(await listPolicies(sql, casey.id, {})).toEqual([]);

    const again = await answerAgent({
      sql,
      agent: casey,
      threadId: proposed.threadId,
      text: "Add her for real",
      now: "2026-11-22T15:02:00.000Z",
      configured: true,
      graceWarningDays: 7,
      chat: chat(async () => ({
        content: "",
        toolCalls: [
          {
            id: "call-create-2",
            name: "create_policy",
            arguments: {
              clientName: "Elena Voss",
              carrier: "Northstar Life",
              policyNumber: "NS-1",
              status: "Active",
            },
          },
        ],
      })),
    });
    const liveAction = again.messages.flatMap((message) => message.actions).find((item) => item.status === "pending");
    await confirmAssistantAction({
      sql,
      agent: casey,
      actionId: liveAction!.id,
      now: "2026-11-22T15:03:00.000Z",
      draftFollowUp: async () => ({ text: "unused", source: "template" }),
    });
    expect(await listPolicies(sql, casey.id, {})).toHaveLength(1);
    await expect(
      confirmAssistantAction({
        sql,
        agent: casey,
        actionId: liveAction!.id,
        now: "2026-11-22T15:04:00.000Z",
        draftFollowUp: async () => ({ text: "unused", source: "template" }),
      }),
    ).rejects.toThrow(/already settled/);
    expect(await listPolicies(sql, casey.id, {})).toHaveLength(1);

    const policy = (await listPolicies(sql, casey.id, {}))[0];
    const draft = await answerAgent({
      sql,
      agent: casey,
      text: "Draft a text for Elena",
      now: "2026-11-22T15:05:00.000Z",
      configured: true,
      graceWarningDays: 7,
      chat: chat(async () => ({
        content: "I can save a draft after you confirm.",
        toolCalls: [{ id: "call-draft", name: "draft_follow_up", arguments: { policyId: policy.id, tone: "friendly" } }],
      })),
    });
    expect(await sql.all("SELECT id FROM messages")).toEqual([]);
    const draftAction = draft.messages.flatMap((message) => message.actions).find((item) => item.tool === "draft_follow_up");
    expect(draftAction?.summary).toMatch(/will not be sent/);
    await confirmAssistantAction({
      sql,
      agent: casey,
      actionId: draftAction!.id,
      now: "2026-11-22T15:06:00.000Z",
      draftFollowUp: async () => ({ text: "Hi Elena. Reply STOP to opt out.", source: "template" }),
    });
    const messages = await sql.all<{ status: string; approved_at: string | null; agent_id: string }>(
      "SELECT status, approved_at, agent_id FROM messages",
    );
    expect(messages).toEqual([{ status: "draft", approved_at: null, agent_id: casey.id }]);
  });

  it("answers with the short guide when no model key is configured", async () => {
    const sql = createSql();
    const casey = await agent(sql, "casey@example.com");
    const result = await answerAgent({
      sql,
      agent: casey,
      text: "What do the KPIs mean?",
      now,
      configured: false,
      graceWarningDays: 7,
      chat: async () => {
        throw new Error("model should not be called");
      },
    });
    expect(result.messages.at(-1)?.body).toMatch(/Persistency/);
    expect(result.messages.at(-1)?.body).not.toMatch(/—/);
    expect(result.messages.at(-1)?.actions).toEqual([]);
  });
});
