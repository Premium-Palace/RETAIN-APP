import { PRODUCT_CATALOG } from "../domain/catalog";
import { dedupeKey } from "../domain/book";
import { phoneDigits, addDays, todayIso } from "../domain/values";
import { DEMO_LOGO_BASE64, DEMO_LOGO_MIME } from "./demo-logo";
import { hashPassword } from "./passwords";
import { createPolicy, getAgentByEmail, insertAgent, type PolicyInput } from "./repo";
import { createChildTeam, getMembership, getTeamBySlug, placeOnTeam } from "./teams";
import type { Sql } from "./sql";

export const DEMO_PASSWORD = "DemoPass123!";
export const DEMO_AGENT_EMAIL = "casey.mora@northwind.example";
export const LOCKED_AGENT_EMAIL = "jordan.pike@northwind.example";

export function demoBook(today = todayIso()): PolicyInput[] {
  return [
    {
      clientName: "Elena Voss",
      phone: "+1 555-010-0101",
      carrier: "Northstar Life",
      policyNumber: "NS-44021",
      product: "Term 20",
      faceAmount: 250000,
      monthlyPremium: 48,
      draftDay: 3,
      effectiveDate: addDays(today, -400),
      writingAgent: "Casey Mora",
      status: "Active",
      notes: "Bank draft returned on the 3rd. Client asked for a call after work.",
      lapseReason: "Paid-to date is past due",
      dateFlagged: addDays(today, -1),
      paidToDate: addDays(today, -5),
      graceEnd: addDays(today, 4),
      potentialLapse: true,
      smsConsent: true,
    },
    {
      clientName: "Marcus Hale",
      phone: "+1 555-010-0102",
      carrier: "Harbor and Pine",
      policyNumber: "HP-18834",
      product: "Whole Life",
      faceAmount: 100000,
      monthlyPremium: 86,
      draftDay: 15,
      effectiveDate: addDays(today, -900),
      writingAgent: "Casey Mora",
      status: "Lapsed",
      notes: "Grace ended last month. Wants to hear reinstatement options.",
      lapseReason: "Grace period ended",
      dateFlagged: addDays(today, -20),
      paidToDate: addDays(today, -45),
      graceEnd: addDays(today, -15),
      smsConsent: true,
    },
    {
      clientName: "Priya Raman",
      phone: "+1 555-010-0103",
      carrier: "Redbird Assurance",
      policyNumber: "RB-90211",
      product: "Term 30",
      faceAmount: 500000,
      monthlyPremium: 62,
      draftDay: 1,
      effectiveDate: addDays(today, -12),
      writingAgent: "Casey Mora",
      status: "Initial premium failed",
      notes: "Carrier says the first draft did not clear.",
      lapseReason: "Initial premium failed",
      dateFlagged: addDays(today, -2),
      paidToDate: addDays(today, -12),
      graceEnd: addDays(today, 9),
      smsConsent: true,
    },
    {
      clientName: "Owen Blake",
      phone: "+1 555-010-0104",
      carrier: "Kindling Mutual",
      policyNumber: "KM-33008",
      product: "IUL",
      faceAmount: 350000,
      monthlyPremium: 120,
      draftDay: 8,
      effectiveDate: null,
      writingAgent: "Casey Mora",
      status: "Pending issuance",
      notes: "Requirements still out for the exam.",
      paidToDate: null,
      graceEnd: null,
    },
    {
      clientName: "Helen Cho",
      phone: "+1 555-010-0105",
      carrier: "Northstar Life",
      policyNumber: "NS-44190",
      product: "Term 20",
      faceAmount: 500000,
      monthlyPremium: 54,
      draftDay: 12,
      effectiveDate: addDays(today, -200),
      writingAgent: "Casey Mora",
      status: "Active",
      notes: "Drafts have been on time.",
      paidToDate: addDays(today, 18),
      graceEnd: addDays(today, 48),
      smsConsent: true,
    },
    {
      clientName: "Andre Wilson",
      phone: "+1 555-010-0106",
      carrier: "Harbor and Pine",
      policyNumber: "HP-19002",
      product: "Term 15",
      faceAmount: 150000,
      monthlyPremium: 39,
      draftDay: 21,
      effectiveDate: addDays(today, -600),
      writingAgent: "Riley Chen",
      status: "Lapse pending",
      notes: "Carrier marked lapse pending. Waiting on a replacement draft.",
      lapseReason: "Replacement draft pending",
      dateFlagged: addDays(today, -6),
      paidToDate: addDays(today, -10),
      graceEnd: addDays(today, 3),
      smsConsent: true,
    },
    {
      clientName: "Grace Okonkwo",
      phone: "+1 555-010-0107",
      carrier: "Redbird Assurance",
      policyNumber: "RB-77410",
      product: "Whole Life",
      faceAmount: 75000,
      monthlyPremium: 71,
      draftDay: 5,
      effectiveDate: addDays(today, -1200),
      writingAgent: "Casey Mora",
      status: "Reinstated",
      notes: "Reinstated last week after a missed March draft.",
      paidToDate: addDays(today, 20),
      graceEnd: addDays(today, 50),
      smsConsent: true,
    },
    {
      clientName: "Luis Ortega",
      phone: "+1 555-010-0108",
      carrier: "Kindling Mutual",
      policyNumber: "KM-22881",
      product: "Final Expense",
      faceAmount: 15000,
      monthlyPremium: 42,
      draftDay: 28,
      effectiveDate: null,
      writingAgent: "Casey Mora",
      status: "Pending",
      notes: "Application signed. Not submitted yet.",
    },
    {
      clientName: "Naomi Feldman",
      phone: "+1 555-010-0109",
      carrier: "Northstar Life",
      policyNumber: "NS-45002",
      product: "Term 10",
      faceAmount: 200000,
      monthlyPremium: 33,
      draftDay: 18,
      effectiveDate: addDays(today, -80),
      writingAgent: "Casey Mora",
      status: "Active",
      notes: "Grace ends tomorrow. Prefers a text before a call.",
      lapseReason: "Grace period ends in 1 day",
      dateFlagged: today,
      paidToDate: addDays(today, -1),
      graceEnd: addDays(today, 1),
      potentialLapse: true,
      smsConsent: true,
    },
    {
      clientName: "Patrick Reilly",
      phone: "+1 555-010-0110",
      carrier: "Harbor and Pine",
      policyNumber: "HP-10044",
      product: "Term 20",
      faceAmount: 300000,
      monthlyPremium: 58,
      draftDay: 9,
      effectiveDate: addDays(today, -300),
      writingAgent: "Casey Mora",
      status: "Cancelled",
      notes: "Client cancelled after a job change.",
      paidToDate: addDays(today, -30),
    },
    {
      clientName: "Hannah Brooks",
      phone: "+1 555-010-0111",
      carrier: "Redbird Assurance",
      policyNumber: "RB-11029",
      product: "Term 20",
      faceAmount: 250000,
      monthlyPremium: 44,
      draftDay: 2,
      effectiveDate: null,
      writingAgent: "Riley Chen",
      status: "Not taken",
      notes: "Offer was not taken.",
    },
    {
      clientName: "Simon Adler",
      phone: "+1 555-010-0112",
      carrier: "Kindling Mutual",
      policyNumber: "KM-99120",
      product: "Term 30",
      faceAmount: 1000000,
      monthlyPremium: 0,
      draftDay: null,
      effectiveDate: null,
      writingAgent: "Casey Mora",
      status: "Declined",
      notes: "Declined for build. No offer.",
    },
    {
      clientName: "Claire Dunlap",
      phone: "+1 555-010-0113",
      carrier: "Northstar Life",
      policyNumber: "NS-31880",
      product: "IUL",
      faceAmount: 400000,
      monthlyPremium: 150,
      draftDay: 14,
      effectiveDate: null,
      writingAgent: "Casey Mora",
      status: "Withdrawn",
      notes: "Client withdrew the application.",
    },
    {
      clientName: "Jonah Peck",
      phone: "+1 555-010-0114",
      carrier: "Harbor and Pine",
      policyNumber: "HP-55210",
      product: "Final Expense",
      faceAmount: 20000,
      monthlyPremium: 36,
      draftDay: 7,
      effectiveDate: addDays(today, -50),
      writingAgent: "Casey Mora",
      status: "Closed",
      notes: "Closed incomplete. No premium collected.",
    },
    {
      clientName: "Beatrice Lang",
      phone: "+1 555-010-0115",
      carrier: "Redbird Assurance",
      policyNumber: "RB-66014",
      product: "Term 20",
      faceAmount: 150000,
      monthlyPremium: 29,
      draftDay: 11,
      effectiveDate: null,
      writingAgent: "Casey Mora",
      status: "Pending issuance",
      notes: "Approved, waiting on the policy date.",
    },
    {
      clientName: "Theo Marlow",
      phone: "+1 555-010-0116",
      carrier: "Kindling Mutual",
      policyNumber: "KM-77441",
      product: "Whole Life",
      faceAmount: 50000,
      monthlyPremium: 64,
      draftDay: 4,
      effectiveDate: addDays(today, -700),
      writingAgent: "Casey Mora",
      status: "Lapsed",
      notes: "Second lapse this year.",
      lapseReason: "Missed draft",
      dateFlagged: addDays(today, -40),
      paidToDate: addDays(today, -70),
      graceEnd: addDays(today, -30),
      smsConsent: false,
    },
    {
      clientName: "Amira Santos",
      phone: "+1 555-010-0117",
      carrier: "Northstar Life",
      policyNumber: "NS-47001",
      product: "Term 25",
      faceAmount: 750000,
      monthlyPremium: 91,
      draftDay: 22,
      effectiveDate: addDays(today, -140),
      writingAgent: "Casey Mora",
      status: "Active",
      notes: "Annual review is in January.",
      paidToDate: addDays(today, 9),
      graceEnd: addDays(today, 39),
      smsConsent: true,
    },
    {
      clientName: "Fiona Grant",
      phone: "+1 555-010-0118",
      carrier: "Harbor and Pine",
      policyNumber: "HP-22019",
      product: "Term 20",
      faceAmount: 100000,
      monthlyPremium: 27,
      draftDay: 6,
      effectiveDate: addDays(today, -60),
      writingAgent: "Casey Mora",
      status: "Active",
      notes: "At risk, and SMS consent has not been recorded.",
      lapseReason: "Paid-to date is past due",
      dateFlagged: today,
      paidToDate: addDays(today, -2),
      graceEnd: addDays(today, 6),
      potentialLapse: true,
      smsConsent: false,
    },
    {
      clientName: "Miles Okada",
      phone: "+1 555-010-0119",
      carrier: "Kindling Mutual",
      policyNumber: "KM-44190",
      product: "Term 20",
      faceAmount: 180000,
      monthlyPremium: 36,
      draftDay: 16,
      effectiveDate: addDays(today, -100),
      writingAgent: "Casey Mora",
      status: "Active",
      notes: "Paid-to date is past due, and the morning check has not flagged it yet.",
      paidToDate: addDays(today, -4),
      graceEnd: addDays(today, 5),
      smsConsent: true,
    },
  ];
}

export async function seedDemo(sql: Sql, now = new Date()): Promise<{ created: boolean }> {
  const existing = await sql.get<{ value: string }>("SELECT value FROM app_flags WHERE key = 'seed_v1'");
  const stamp = now.toISOString();
  const passwordHash = existing ? null : await hashPassword(DEMO_PASSWORD);
  const casey = await getAgentByEmail(sql, DEMO_AGENT_EMAIL);
  const agent =
    casey ??
    (await insertAgent(sql, {
      email: DEMO_AGENT_EMAIL,
      passwordHash: passwordHash ?? (await hashPassword(DEMO_PASSWORD)),
      name: "Casey Mora",
      phone: "+1 555-010-0140",
      agencyName: "Northwind Life",
      subscriptionStatus: "active",
      trialEndsAt: null,
      now: stamp,
    }));
  if (!(await getAgentByEmail(sql, LOCKED_AGENT_EMAIL))) {
    await insertAgent(sql, {
      email: LOCKED_AGENT_EMAIL,
      passwordHash: passwordHash ?? (await hashPassword(DEMO_PASSWORD)),
      name: "Jordan Pike",
      phone: "+1 555-010-0141",
      agencyName: "Northwind Life",
      subscriptionStatus: "inactive",
      trialEndsAt: null,
      now: stamp,
    });
  }
  await seedBookForAgent(sql, agent.id, now);
  await ensureDemoTeam(sql, now);
  await seedPortal(sql, now);
  await seedRecruits(sql, now);
  await seedHierarchy(sql, now);
  if (!existing) await sql.run("INSERT INTO app_flags (key, value) VALUES ('seed_v1', ?)", [stamp]);
  return { created: !existing };
}

export async function ensureDemoTeam(sql: Sql, now = new Date()): Promise<void> {
  const stamp = now.toISOString();
  const casey = await getAgentByEmail(sql, DEMO_AGENT_EMAIL);
  const jordan = await getAgentByEmail(sql, LOCKED_AGENT_EMAIL);
  if (!casey || !jordan) return;
  let team = await getTeamBySlug(sql, "premium-palace");
  if (!team) {
    const id = crypto.randomUUID();
    await sql.run(
      `INSERT INTO teams (
        id, name, slug, app_name, agency_label, logo_mime, logo_data, primary_color, accent_color,
        support_email, support_phone, powered_by, created_at, updated_at
      ) VALUES (?, 'Premium Palace', 'premium-palace', 'Palace Desk', 'Premium Palace', ?, ?, '#0a0a0a', '#d4af37', 'desk@premiumpalace.example', '+1 555-010-0140', 1, ?, ?)`,
      [id, DEMO_LOGO_MIME, DEMO_LOGO_BASE64, stamp, stamp],
    );
    team = await getTeamBySlug(sql, "premium-palace");
  } else if (!team.logo_data) {
    await sql.run(
      `UPDATE teams SET app_name = 'Palace Desk', agency_label = 'Premium Palace', logo_mime = ?, logo_data = ?,
        primary_color = '#0a0a0a', accent_color = '#d4af37', support_email = 'desk@premiumpalace.example',
        support_phone = '+1 555-010-0140', powered_by = 1, updated_at = ? WHERE id = ?`,
      [DEMO_LOGO_MIME, DEMO_LOGO_BASE64, stamp, team.id],
    );
  } else {
    await sql.run(
      "UPDATE teams SET app_name = 'Palace Desk', agency_label = 'Premium Palace', primary_color = '#0a0a0a', accent_color = '#d4af37', updated_at = ? WHERE id = ?",
      [stamp, team.id],
    );
  }
  if (!team) return;
  if (!(await getMembership(sql, casey.id))) {
    await sql.run("INSERT INTO team_members (team_id, agent_id, role, created_at) VALUES (?, ?, 'manager', ?)", [
      team.id,
      casey.id,
      stamp,
    ]);
  }
  if (!(await getMembership(sql, jordan.id))) {
    await sql.run("INSERT INTO team_members (team_id, agent_id, role, created_at) VALUES (?, ?, 'agent', ?)", [
      team.id,
      jordan.id,
      stamp,
    ]);
  }
}

export async function seedBookForAgent(sql: Sql, agentId: string, now = new Date()): Promise<number> {
  const stamp = now.toISOString();
  let added = 0;
  for (const policy of demoBook(todayIso(now))) {
    try {
      await createPolicy(sql, agentId, policy, stamp);
      added += 1;
    } catch (error) {
      if (!String(error).includes("already in your book") && !String(error).includes("UNIQUE")) throw error;
    }
  }
  return added;
}

const PORTAL_AGENTS: [string, string, number, number][] = [
  ["Avery Lang", "avery.lang@premiumpalace.example", 70, 12000],
  ["Blake Nguyen", "blake.nguyen@premiumpalace.example", 75, 10000],
  ["Carmen Ortiz", "carmen.ortiz@premiumpalace.example", 60, 8000],
  ["Devon Shah", "devon.shah@premiumpalace.example", 85, 15000],
  ["Ellis Hart", "ellis.hart@premiumpalace.example", 55, 7000],
  ["Frankie Quinn", "frankie.quinn@premiumpalace.example", 80, 11000],
  ["Greer Solano", "greer.solano@premiumpalace.example", 65, 9000],
];

export async function seedPortal(sql: Sql, now = new Date()): Promise<void> {
  const flag = await sql.get("SELECT key FROM app_flags WHERE key = 'portal_v1'");
  if (flag) return;
  const casey = await getAgentByEmail(sql, DEMO_AGENT_EMAIL);
  const team = await getTeamBySlug(sql, "premium-palace");
  if (!casey || !team) return;
  const stamp = now.toISOString();
  const today = todayIso(now);
  await sql.run(
    "UPDATE agents SET monthly_goal = 20000, comp_level = 80, advance_percent = 75, advance_months = 9, updated_at = ? WHERE id = ?",
    [stamp, casey.id],
  );
  const people = [casey];
  const passwordHash = await hashPassword(DEMO_PASSWORD);
  for (const [name, email, comp, goal] of PORTAL_AGENTS) {
    let agent = await getAgentByEmail(sql, email);
    if (!agent) {
      agent = await insertAgent(sql, {
        email,
        passwordHash,
        name,
        phone: "+1 555-010-0190",
        agencyName: "Premium Palace",
        subscriptionStatus: "active",
        trialEndsAt: null,
        now: stamp,
      });
    }
    await sql.run("UPDATE agents SET comp_level = ?, monthly_goal = ?, advance_percent = 75, advance_months = 9, updated_at = ? WHERE id = ?", [
      comp,
      goal,
      stamp,
      agent.id,
    ]);
    if (!(await getMembership(sql, agent.id))) {
      await sql.run("INSERT INTO team_members (team_id, agent_id, role, created_at) VALUES (?, ?, 'agent', ?)", [team.id, agent.id, stamp]);
    }
    people.push(agent);
  }
  let sequence = 0;
  for (const person of people) {
    for (let index = 0; index < 10; index += 1) {
      sequence += 1;
      const entry = PRODUCT_CATALOG[sequence % PRODUCT_CATALOG.length];
      const product = entry.products[index % entry.products.length];
      const sold = addDays(today, -((sequence * 3) % 60));
      const bucket = sequence % 10;
      const pipeline = bucket < 4 ? "Issue Paid" : bucket < 7 ? "Approved" : bucket < 9 ? "Underwriting" : "Cancelled";
      const status = pipeline === "Issue Paid" ? "Active" : pipeline === "Cancelled" ? "Cancelled" : "Pending issuance";
      const premium = 900 + (sequence % 12) * 125;
      const id = crypto.randomUUID();
      try {
        await sql.run(
          `INSERT INTO policies (
            id, agent_id, client_name, phone, phone_digits, carrier, policy_number, product, monthly_premium,
            effective_date, writing_agent, status, notes, lapse_reason, potential_lapse, sms_consent, sms_opted_out,
            dedupe_key, created_at, updated_at, pipeline_status, sold_date, annual_premium, needs_cancel, approved_at, issue_paid_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', '', 0, 0, 0, ?, ?, ?, ?, ?, ?, 0, ?, ?)`,
          [
            id,
            person.id,
            `Client ${sequence} Example`,
            `555-010-${String(2000 + sequence).slice(-4)}`,
            phoneDigits(`555-010-${String(2000 + sequence).slice(-4)}`),
            entry.carrier,
            `PP-${sequence}`,
            product,
            Math.round((premium / 12) * 100) / 100,
            addDays(sold, 14),
            person.name,
            status,
            dedupeKey(entry.carrier, `PP-${sequence}`, person.name),
            stamp,
            stamp,
            pipeline,
            sold,
            premium,
            pipeline === "Approved" || pipeline === "Issue Paid" ? `${sold}T15:00:00.000Z` : null,
            pipeline === "Issue Paid" ? `${sold}T15:00:00.000Z` : null,
          ],
        );
      } catch (error) {
        if (!String(error).includes("UNIQUE")) throw error;
      }
    }
    for (let back = 0; back < 45; back += 2) {
      const day = addDays(today, -back);
      const weekday = new Date(`${day}T00:00:00Z`).getUTCDay();
      if (weekday === 0 || weekday === 6) continue;
      await sql.run(
        `INSERT INTO daily_kpis (id, agent_id, day, dials, answers, presentations, appointments, lead_spend, deposits, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [crypto.randomUUID(), person.id, day, 20 + (back % 15), 6 + (back % 5), 2 + (back % 3), back % 2, 15, back % 4 === 0 ? 400 : 0, stamp, stamp],
      );
    }
  }
  await sql.run(
    "INSERT INTO expenses (id, agent_id, amount, category, note, spent_on, created_at) VALUES (?, ?, 240, 'Licensing', 'State filing', ?, ?)",
    [crypto.randomUUID(), casey.id, addDays(today, -10), stamp],
  );
  await sql.run("INSERT INTO app_flags (key, value) VALUES ('portal_v1', ?)", [stamp]);
}

const RECRUIT_SEED: [string, string, string, string][] = [
  ["Noah Ellis", "Outreach", "Austin", "TX"],
  ["Priya Shah", "Studying", "Dallas", "TX"],
  ["Luis Ortega", "Exam passed", "Houston", "TX"],
  ["Mina Cho", "Contracting", "San Antonio", "TX"],
  ["Owen Blake", "Training", "Fort Worth", "TX"],
  ["Rosa Nguyen", "Active Agent", "El Paso", "TX"],
];

export async function seedRecruits(sql: Sql, now = new Date()): Promise<void> {
  const flag = await sql.get("SELECT key FROM app_flags WHERE key = 'recruits_v1'");
  if (flag) return;
  const casey = await getAgentByEmail(sql, DEMO_AGENT_EMAIL);
  if (!casey) return;
  const stamp = now.toISOString();
  for (const [name, stage, city, state] of RECRUIT_SEED) {
    const id = crypto.randomUUID();
    await sql.run(
      `INSERT INTO recruits (id, owner_agent_id, name, email, phone, city, state, stage, comp_level, exam_date, stage_changed_at, linked_agent_id, created_at, updated_at)
       VALUES (?, ?, ?, ?, '555-010-0188', ?, ?, ?, 60, NULL, ?, NULL, ?, ?)`,
      [id, casey.id, name, `${name.split(" ")[0].toLowerCase()}@premiumpalace.example`, city, state, stage, stamp, stamp, stamp],
    );
    for (const title of ["Welcome", "Login", "E&O", "Contracting"]) {
      await sql.run("INSERT INTO recruit_steps (id, recruit_id, title, done_at) VALUES (?, ?, ?, ?)", [
        crypto.randomUUID(),
        id,
        title,
        stage === "Active Agent" || stage === "Training" ? stamp : null,
      ]);
    }
  }
  await sql.run("INSERT INTO app_flags (key, value) VALUES ('recruits_v1', ?)", [stamp]);
}

export async function seedHierarchy(sql: Sql, now = new Date()): Promise<void> {
  const flag = await sql.get("SELECT key FROM app_flags WHERE key = 'hierarchy_v1'");
  if (flag) return;
  const casey = await getAgentByEmail(sql, DEMO_AGENT_EMAIL);
  const avery = await getAgentByEmail(sql, "avery.lang@premiumpalace.example");
  const blake = await getAgentByEmail(sql, "blake.nguyen@premiumpalace.example");
  const palace = await getTeamBySlug(sql, "premium-palace");
  if (!casey || !avery || !blake || !palace) return;
  const stamp = now.toISOString();
  const child = await createChildTeam(sql, avery.id, palace, "Avery Lang", stamp);
  await placeOnTeam(sql, blake.id, child.id, "agent", stamp);
  const recruitId = crypto.randomUUID();
  await sql.run(
    `INSERT INTO recruits (id, owner_agent_id, name, email, phone, city, state, stage, comp_level, exam_date, stage_changed_at, linked_agent_id, created_at, updated_at)
     VALUES (?, ?, 'Helen Cho', 'helen@premiumpalace.example', '555-010-0188', 'Austin', 'TX', 'Studying', 55, NULL, ?, NULL, ?, ?)`,
    [recruitId, avery.id, stamp, stamp, stamp],
  );
  await sql.run("INSERT INTO app_flags (key, value) VALUES ('hierarchy_v1', ?)", [stamp]);
}
