import { Hono, type Context, type MiddlewareHandler } from "hono";
import { computeKpis } from "../src/domain/book";
import { hasProductAccess, planStripeEvent, signInRefusal, verifyStripeSignature } from "../src/domain/billing";
import { parseCsv } from "../src/domain/csv";
import { decideSend, draftKindForStatus, ensureOptOut, type DraftTone } from "../src/domain/messaging";
import { firstName, formatDate, parseDate, phoneDigits } from "../src/domain/values";
import { decryptSecret, encryptSecret } from "../src/server/crypto";
import { publicConfig, readConfig, stripeState, type Env } from "../src/server/env";
import { ensureAssetContentType } from "../src/server/assets";
import {
  answerAgent,
  cancelAssistantAction,
  confirmAssistantAction,
  loadAssistant,
  startThread,
} from "../src/server/assistant";
import { runDailyAlerts, runReportReminders } from "../src/server/job";
import { hashPassword, verifyPassword } from "../src/server/passwords";
import {
  chatWithTools,
  createCheckoutSession,
  createPortalSession,
  draftWithLlm,
  sendEmail,
  sendTwilioMessage,
  setSubscriptionCancelAtPeriodEnd,
  twilioSignature,
} from "../src/server/providers";
import {
  createPolicy,
  deletePolicy,
  getAgent,
  getAgentByEmail,
  getMessage,
  getPolicy,
  HttpError,
  insertAgent,
  insertMessage,
  listMessages,
  listPolicies,
  recordInbound,
  toAgentJson,
  toPolicyJson,
  updatePolicy,
  type AgentRow,
  type PolicyInput,
} from "../src/server/repo";
import {
  createLink,
  defaultSendBody,
  listDocuments,
  openLink,
  prepareSurrenderSend,
  previewSurrender,
  readDocumentBytes,
  recordSend,
  revokeLink,
  savePdf,
  textBody,
  updatePriorCoverage,
  type FileStore,
} from "../src/server/documents";
import { seedBookForAgent, seedDemo } from "../src/server/seed";
import { createAgentCarrier, deleteAgentCarrier, listAgentCarriers, updateAgentCarrier } from "../src/server/carrier-book";
import { cleanMapping, cleanStatusMap, commitCarrierImport, listImportPresets, previewCarrierImport, saveImportPreset } from "../src/server/imports";
import { acceptOwnerInvite, createOwnerInvite, getOwnerInvite, listOwnerInvites, previewOwnerInvite, revokeOwnerInvite } from "../src/server/owner-invites";
import { timeframeRange, type Timeframe } from "../src/domain/pipeline";
import { agencyPolicies, agencySummary, endOfDay, listRecruits, saveRecruit } from "../src/server/agency";
import { myPipeline, platformDesk } from "../src/server/my-pipeline";
import { readSettings, saveSettings } from "../src/server/settings";
import { changeOwnPassword, updateOwnProfile } from "../src/server/self-account";
import { addCatalogProduct, addExpense, attention, listCatalog, listDeals, markIssuePaid, setGoal, submitDeal, tracker, updateDeal, upsertKpi, ensureCatalog } from "../src/server/desk";
import { addContact, addTask, crmBoard, leaderboard, licenseTable, listDirectory as listCarrierDirectory, listWorksheets, saveWorksheet, toggleTask, updateDirectory, updateLicenseRow } from "../src/server/workspace";
import { AGENCY_SQL, ASSISTANT_SQL, CARRIERS_SQL, COMP_SQL, DOCUMENTS_SQL, MIGRATION_SQL, OWNER_INVITES_SQL, PIPELINE_SQL, PLATFORM_SQL, SIGN_IN_SQL, TEAMS_SQL, WORKSPACE_SQL } from "../src/server/schema";
import {
  adminOverview,
  assertPlatformOwner,
  compInput,
  clearSessionRows,
  consumePasswordReset,
  createPasswordResetLink,
  getAccountDetail,
  getComp,
  grantComp,
  isPlatformOwner,
  listAccounts,
  listSessionTokens,
  markSubscriptionCancelFlag,
  recordForcedSignOut,
  requireStripeSubscription,
  setAccountDisabled,
  setAccountPlan,
  setAccountRole,
  setAccountTrial,
  updateAccountProfile,
  listAuditLog,
  listDirectory,
  listManagers,
  listSubscriptions,
  promoteManager,
  revokeComp,
} from "../src/server/admin";
import {
  clearTeamLogo,
  createInvite,
  createTeam,
  getMembership,
  joinTeam,
  logoForSlug,
  manifestFor,
  presentationExtras,
  publicBrandForSlug,
  removeMember,
  setTeamLogo,
  teamOverview,
  updateTeamBrand,
} from "../src/server/teams";
import { defaultBrand } from "../src/domain/brand";
import { fromD1, type Sql } from "../src/server/sql";

type AppVars = { Bindings: Env; Variables: { agent: AgentRow; sql: Sql } };

const app = new Hono<AppVars>();
let bootPromise: Promise<void> | null = null;

function boot(env: Env): Promise<void> {
  if (!bootPromise) {
    bootPromise = (async () => {
      await ensureSchema(env);
      const config = readConfig(env);
      if (config.seedOnBoot) await seedDemo(fromD1(env.DB));
    })().catch((error) => {
      bootPromise = null;
      throw error;
    });
  }
  return bootPromise;
}

app.use("/api/*", async (c, next) => {
  try {
    await boot(c.env);
  } catch (error) {
    console.error(error);
    return c.json({ error: "Database is not ready. Apply the D1 migrations, then reload." }, 500);
  }
  c.set("sql", fromD1(c.env.DB));
  await next();
});

app.use("/api/*", async (c, next) => {
  const method = c.req.method;
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") return next();
  const path = new URL(c.req.url).pathname;
  if (path === "/api/stripe/webhook" || path === "/api/twilio/inbound") return next();
  const origin = c.req.header("Origin");
  if (origin && origin !== new URL(c.req.url).origin) {
    return c.json({ error: "Cross-origin request refused." }, 403);
  }
  return next();
});

app.onError((error, c) => {
  if (error instanceof HttpError) return c.json({ error: error.message }, error.status as 400);
  console.error(error);
  return c.json({ error: "Something went wrong. Try that again." }, 500);
});

app.get("/api/health", (c) => c.json({ ok: true, service: "retain" }));

app.get("/api/files/:token", async (c) => {
  const opened = await openLink(c.get("sql"), c.req.param("token"), new Date().toISOString());
  if ("error" in opened) {
    const expired = opened.error === "expired";
    return c.text(expired ? "This link has expired or was revoked." : "This link was not found.", expired ? 410 : 404);
  }
  if (opened.document.kind === "surrender_guide") {
    const body = escapeHtml(opened.document.body ?? "");
    return c.body(`<!doctype html><html><body><pre style="white-space:pre-wrap;font-family:Georgia,serif">${body}</pre></body></html>`, 200, {
      "Content-Type": "text/html; charset=utf-8",
    });
  }
  const bytes = await readDocumentBytes(c.get("sql"), fileStore(c.env), opened.document.agent_id, opened.document.id);
  const body = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  return new Response(body, {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${opened.document.filename.replace(/"/g, "")}"`,
    },
  });
});

app.get("/api/config", (c) => c.json(publicConfig(readConfig(c.env, c.req.url))));

app.get("/api/join/:token", async (c) => {
  return c.json(await previewOwnerInvite(c.get("sql"), c.req.param("token"), new Date().toISOString()));
});

app.post("/api/join/:token", async (c) => {
  const body = await readJson(c);
  const email = String(body.email ?? "").trim().toLowerCase();
  const password = String(body.password ?? "");
  const name = String(body.name ?? "").trim();
  const phone = String(body.phone ?? "").trim();
  const agencyName = String(body.agencyName ?? "").trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpError("Enter a valid email.", 400);
  if (password.length < 10) throw new HttpError("Use at least 10 characters for the password.", 400);
  if (!name) throw new HttpError("Enter your name.", 400);
  const sql = c.get("sql");
  if (await getAgentByEmail(sql, email)) throw new HttpError("An account with that email already exists.", 409);
  const token = c.req.param("token");
  const preview = await previewOwnerInvite(sql, token, new Date().toISOString());
  if (preview.status !== "active") throw new HttpError("This invite can no longer be used.", 410);
  const config = readConfig(c.env, c.req.url);
  const now = new Date();
  const trialEnds = config.allowFreeTrial ? new Date(now.getTime() + config.freeTrialDays * 86_400_000).toISOString() : null;
  const agent = await insertAgent(sql, {
    email,
    passwordHash: await hashPassword(password),
    name,
    phone,
    agencyName,
    subscriptionStatus: config.allowFreeTrial ? "trialing" : "inactive",
    trialEndsAt: trialEnds,
    now: now.toISOString(),
  });
  await acceptOwnerInvite(sql, agent.id, token, now.toISOString());
  await startSession(c, agent.id);
  return c.json({ agent: await presentAgent(c, agent) });
});

app.post("/api/auth/signup", async (c) => {
  const body = await readJson(c);
  const email = String(body.email ?? "").trim().toLowerCase();
  const password = String(body.password ?? "");
  const name = String(body.name ?? "").trim();
  const phone = String(body.phone ?? "").trim();
  const agencyName = String(body.agencyName ?? "").trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpError("Enter a valid email.", 400);
  if (password.length < 10) throw new HttpError("Use at least 10 characters for the password.", 400);
  if (!name) throw new HttpError("Enter your name.", 400);
  const sql = c.get("sql");
  if (await getAgentByEmail(sql, email)) throw new HttpError("An account with that email already exists.", 409);
  const config = readConfig(c.env, c.req.url);
  const now = new Date();
  const trialEnds = config.allowFreeTrial ? new Date(now.getTime() + config.freeTrialDays * 86_400_000).toISOString() : null;
  const agent = await insertAgent(sql, {
    email,
    passwordHash: await hashPassword(password),
    name,
    phone,
    agencyName,
    subscriptionStatus: config.allowFreeTrial ? "trialing" : "inactive",
    trialEndsAt: trialEnds,
    now: now.toISOString(),
  });
  const inviteCode = String(body.inviteCode ?? "").trim();
  if (inviteCode) await joinTeam(sql, agent.id, inviteCode, now.toISOString());
  const joinToken = String(body.joinToken ?? "").trim();
  if (joinToken) await acceptOwnerInvite(sql, agent.id, joinToken, now.toISOString());
  await startSession(c, agent.id);
  return c.json({ agent: await presentAgent(c, agent) });
});

app.post("/api/auth/login", async (c) => {
  const body = await readJson(c);
  const email = String(body.email ?? "").trim().toLowerCase();
  const password = String(body.password ?? "");
  if (await limited(c, email)) throw new HttpError("Too many sign-in attempts. Wait a few minutes and try again.", 429);
  const agent = await getAgentByEmail(c.get("sql"), email);
  if (!agent || !(await verifyPassword(password, agent.password_hash))) {
    throw new HttpError("Email or password is not right.", 401);
  }
  const refusal = signInRefusal(agent);
  if (refusal) throw new HttpError(refusal, 403);
  await startSession(c, agent.id);
  return c.json({ agent: await presentAgent(c, agent) });
});

app.post("/api/auth/logout", async (c) => {
  const token = readCookie(c.req.header("Cookie"), "retain_session");
  if (token) {
    await c.env.SESSIONS.delete(`sess:${token}`);
    await c.get("sql").run("DELETE FROM agent_sessions WHERE token = ?", [token]);
  }
  c.header("Set-Cookie", sessionCookie("", 0, isSecure(c.req.url)));
  return c.json({ ok: true });
});

app.post("/api/auth/reset-password", async (c) => {
  const body = await readJson(c);
  await consumePasswordReset(c.get("sql"), String(body.token ?? ""), String(body.password ?? ""), new Date().toISOString());
  return c.json({ ok: true });
});

app.get("/api/me", async (c) => {
  const agent = await currentAgent(c);
  if (!agent) return c.json({ agent: null, brand: defaultBrand() });
  const presented = await presentAgent(c, agent);
  return c.json({ agent: presented, access: presented.access });
});

app.get("/api/manifest.webmanifest", async (c) => {
  const slug = new URL(c.req.url).searchParams.get("slug");
  const agent = await currentAgent(c);
  const brand = agent
    ? (await presentationExtras(c.get("sql"), agent.id)).brand
    : slug
      ? await publicBrandForSlug(c.get("sql"), slug)
      : undefined;
  return c.body(JSON.stringify(manifestFor(brand ?? defaultBrand())), 200, {
    "Content-Type": "application/manifest+json",
    "Cache-Control": "private, max-age=60",
  });
});

app.get("/api/brand/:slug/logo", async (c) => {
  const logo = await logoForSlug(c.get("sql"), c.req.param("slug"));
  if (!logo) return c.body(null, 404);
  const binary = atob(logo.base64);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return c.body(bytes, 200, { "Content-Type": logo.mime, "Cache-Control": "public, max-age=300" });
});

app.get("/api/brand/:slug", async (c) => {
  const brand = await publicBrandForSlug(c.get("sql"), c.req.param("slug"));
  if (!brand) throw new HttpError("That team sign-in was not found.", 404);
  return c.json({ brand });
});

const requireAccess: MiddlewareHandler<AppVars> = async (c, next) => {
  if (!(await accessFor(c.get("sql"), c.get("agent")))) {
    return c.json({ error: "An active subscription is required." }, 402);
  }
  await next();
};

async function assertReferenceEditor(c: Context<AppVars>) {
  const config = readConfig(c.env, c.req.url);
  if (isPlatformOwner(c.get("agent").email, config)) return;
  const member = await c.get("sql").get<{ role: string }>("SELECT role FROM team_members WHERE agent_id = ?", [c.get("agent").id]);
  if (member?.role !== "manager") throw new HttpError("Only an owner or manager can edit this.", 403);
}

const requireOwner: MiddlewareHandler<AppVars> = async (c, next) => {
  try {
    assertPlatformOwner(c.get("agent").email, readConfig(c.env, c.req.url));
  } catch (error) {
    if (error instanceof HttpError) return c.json({ error: error.message }, 403);
    throw error;
  }
  await next();
};

const authed = new Hono<AppVars>();
authed.use("*", async (c, next) => {
  const agent = await currentAgent(c);
  if (!agent) return c.json({ error: "Sign in required." }, 401);
  c.set("agent", agent);
  c.set("sql", fromD1(c.env.DB));
  return next();
});

authed.get("/billing", async (c) => {
  const agent = c.get("agent");
  const config = readConfig(c.env, c.req.url);
  const comp = await getComp(c.get("sql"), agent.id);
  const now = new Date().toISOString();
  const activeComp = comp && !comp.revoked_at && (!comp.expires_at || comp.expires_at > now) ? comp : null;
  return c.json({
    status: agent.subscription_status,
    trialEndsAt: agent.trial_ends_at,
    access: await accessFor(c.get("sql"), agent),
    customer: Boolean(agent.stripe_customer_id),
    billingMode: config.billingMode,
    stripe: stripeState(config),
    priceLabel: "$20/month",
    comp: activeComp ? { note: activeComp.note, expiresAt: activeComp.expires_at } : null,
  });
});

authed.post("/billing/checkout", async (c) => {
  const config = readConfig(c.env, c.req.url);
  if (stripeState(config) === "refused") throw new HttpError("Live Stripe keys are refused. Use a test key.", 400);
  if (stripeState(config) !== "test") {
    throw new HttpError("Stripe test mode is not configured. Add an sk_test key and a $20/month price.", 400);
  }
  const agent = c.get("agent");
  const url = await createCheckoutSession({
    secretKey: config.stripeKey,
    priceId: config.stripePriceId,
    appUrl: config.appUrl,
    agentId: agent.id,
    email: agent.email,
    customerId: agent.stripe_customer_id,
  });
  return c.json({ url });
});

authed.post("/billing/portal", async (c) => {
  const config = readConfig(c.env, c.req.url);
  const agent = c.get("agent");
  if (stripeState(config) !== "test" || !agent.stripe_customer_id) {
    throw new HttpError("The Customer Portal is available after a Stripe test checkout.", 400);
  }
  const url = await createPortalSession({
    secretKey: config.stripeKey,
    appUrl: config.appUrl,
    customerId: agent.stripe_customer_id,
  });
  return c.json({ url });
});

authed.post("/billing/preview-activate", async (c) => {
  const config = readConfig(c.env, c.req.url);
  if (config.billingMode !== "preview") throw new HttpError("Preview billing is off.", 404);
  const agent = c.get("agent");
  const now = new Date().toISOString();
  await c.get("sql").run(
    "UPDATE agents SET subscription_status = 'active', updated_at = ? WHERE id = ?",
    [now, agent.id],
  );
  const saved = await getAgent(c.get("sql"), agent.id);
  return c.json({ agent: saved ? await presentAgent(c, saved) : null, access: true, preview: true });
});

authed.use("/policies", requireAccess);
authed.use("/policies/*", requireAccess);
authed.use("/kpis", requireAccess);
authed.use("/import/*", requireAccess);
authed.use("/deals", requireAccess);
authed.use("/deals/*", requireAccess);
authed.use("/catalog", requireAccess);
authed.use("/kpis", requireAccess);
authed.use("/expenses", requireAccess);
authed.use("/goal", requireAccess);
authed.use("/tracker", requireAccess);
authed.use("/attention", requireAccess);
authed.use("/agency/*", requireAccess);
authed.use("/pipeline", requireAccess);
authed.use("/crm", requireAccess);
authed.use("/crm/*", requireAccess);
authed.use("/leaderboard", requireAccess);
authed.use("/licensing", requireAccess);
authed.use("/licensing/*", requireAccess);
authed.use("/directory", requireAccess);
authed.use("/directory/*", requireAccess);
authed.use("/worksheets", requireAccess);
authed.use("/carriers", requireAccess);
authed.use("/carriers/*", requireAccess);
authed.use("/messages", requireAccess);
authed.use("/messages/*", requireAccess);
authed.use("/alerts", requireAccess);
authed.use("/documents", requireAccess);
authed.use("/documents/*", requireAccess);
authed.use("/assistant", requireAccess);
authed.use("/assistant/*", requireAccess);
authed.use("/team", requireAccess);
authed.use("/team/*", requireAccess);
authed.use("/admin", requireOwner);
authed.use("/admin/*", requireOwner);

authed.get("/kpis", async (c) => {
  const rows = await c.get("sql").all<{ status: string; potential_lapse: number }>(
    "SELECT status, potential_lapse FROM policies WHERE agent_id = ?",
    [c.get("agent").id],
  );
  return c.json(
    computeKpis(rows.map((row) => ({ status: row.status, potentialLapse: Boolean(row.potential_lapse) }))),
  );
});

authed.get("/policies", async (c) => {
  const url = new URL(c.req.url);
  const view = url.searchParams.get("view");
  const rows = await listPolicies(c.get("sql"), c.get("agent").id, {
    q: url.searchParams.get("q") ?? "",
    status: url.searchParams.get("status") ?? "",
    view: view === "at-risk" || view === "pending" ? view : "book",
    sort: url.searchParams.get("sort") ?? "",
    dir: url.searchParams.get("dir") ?? "",
  });
  return c.json({ policies: rows.map(toPolicyJson) });
});

authed.get("/policies/:id", async (c) => {
  const row = await getPolicy(c.get("sql"), c.get("agent").id, c.req.param("id"));
  if (!row) throw new HttpError("Policy not found.", 404);
  return c.json({ policy: toPolicyJson(row) });
});

authed.post("/policies", async (c) => {
  const policy = await createPolicy(c.get("sql"), c.get("agent").id, policyFromBody(await readJson(c)), new Date().toISOString());
  return c.json({ policy: toPolicyJson(policy) }, 201);
});

authed.patch("/policies/:id", async (c) => {
  const policy = await updatePolicy(
    c.get("sql"),
    c.get("agent").id,
    c.req.param("id"),
    policyFromBody(await readJson(c)),
    new Date().toISOString(),
  );
  if (!policy) throw new HttpError("Policy not found.", 404);
  return c.json({ policy: toPolicyJson(policy) });
});

authed.get("/catalog", async (c) => {
  await ensureCatalog(c.get("sql"), new Date().toISOString());
  return c.json(await listCatalog(c.get("sql"), c.get("agent").id));
});

authed.post("/catalog", async (c) => {
  const body = await readJson(c);
  const config = readConfig(c.env, c.req.url);
  const owner = isPlatformOwner(c.get("agent").email, config);
  await addCatalogProduct(c.get("sql"), c.get("agent").id, String(body.carrier ?? ""), String(body.product ?? ""), new Date().toISOString(), owner);
  return c.json({ ok: true }, 201);
});

authed.get("/deals", async (c) => {
  const url = new URL(c.req.url);
  const today = new Date().toISOString().slice(0, 10);
  return c.json({
    deals: await listDeals(c.get("sql"), c.get("agent").id, {
      timeframe: url.searchParams.get("timeframe") ?? "ytd",
      from: url.searchParams.get("from") ?? "",
      to: url.searchParams.get("to") ?? "",
      carrier: url.searchParams.get("carrier") ?? "",
      pipeline: url.searchParams.get("pipeline") ?? "",
      q: url.searchParams.get("q") ?? "",
      today,
    }),
  });
});

authed.post("/deals", async (c) => {
  const body = await readJson(c);
  const deal = await submitDeal(c.get("sql"), c.get("agent").id, {
    clientName: String(body.clientName ?? ""),
    phone: String(body.phone ?? ""),
    annualPremium: Number(body.annualPremium),
    policyNumber: String(body.policyNumber ?? ""),
    carrier: String(body.carrier ?? ""),
    product: String(body.product ?? ""),
    soldDate: String(body.soldDate ?? ""),
    effectiveDate: String(body.effectiveDate ?? ""),
    needsCancel: Boolean(body.needsCancel),
    pipeline: body.pipeline === "Approved" ? "Approved" : "Underwriting",
  }, new Date().toISOString());
  return c.json({ deal }, 201);
});

authed.patch("/deals/:id", async (c) => {
  const body = await readJson(c);
  const deal = await updateDeal(c.get("sql"), c.get("agent").id, c.req.param("id"), {
    carrier: body.carrier == null ? undefined : String(body.carrier),
    product: body.product == null ? undefined : String(body.product),
    pipeline: body.pipeline == null ? undefined : String(body.pipeline),
    annualPremium: body.annualPremium == null ? undefined : Number(body.annualPremium),
    phone: body.phone == null ? undefined : String(body.phone),
    effectiveDate: body.effectiveDate == null ? undefined : String(body.effectiveDate),
    soldDate: body.soldDate == null ? undefined : String(body.soldDate),
    needsCancel: body.needsCancel == null ? undefined : Boolean(body.needsCancel),
  }, new Date().toISOString());
  return c.json({ deal });
});

authed.post("/deals/:id/issue-paid", async (c) => {
  const deal = await markIssuePaid(c.get("sql"), c.get("agent").id, c.req.param("id"), new Date().toISOString());
  return c.json({ deal });
});

authed.post("/kpis", async (c) => {
  const body = await readJson(c);
  const id = await upsertKpi(c.get("sql"), c.get("agent").id, {
    day: String(body.day ?? ""),
    dials: Number(body.dials ?? 0),
    answers: Number(body.answers ?? 0),
    presentations: Number(body.presentations ?? 0),
    appointments: Number(body.appointments ?? 0),
    leadSpend: Number(body.leadSpend ?? 0),
    deposits: Number(body.deposits ?? 0),
  }, new Date().toISOString());
  return c.json({ id });
});

authed.post("/expenses", async (c) => {
  const body = await readJson(c);
  const id = await addExpense(c.get("sql"), c.get("agent").id, {
    amount: Number(body.amount),
    category: String(body.category ?? ""),
    note: String(body.note ?? ""),
    spentOn: String(body.spentOn ?? ""),
  }, new Date().toISOString());
  return c.json({ id }, 201);
});

authed.post("/goal", async (c) => {
  const body = await readJson(c);
  await setGoal(c.get("sql"), c.get("agent").id, Number(body.monthlyGoal), new Date().toISOString());
  return c.json({ ok: true });
});

authed.get("/tracker", async (c) => {
  const url = new URL(c.req.url);
  const today = new Date().toISOString().slice(0, 10);
  const hero = url.searchParams.get("hero") === "mtd" ? "mtd" : "annual";
  const frame = (url.searchParams.get("timeframe") || "mtd") as Timeframe;
  const range = timeframeRange(frame, today, { from: url.searchParams.get("from") ?? "", to: url.searchParams.get("to") ?? "" });
  return c.json(await tracker(c.get("sql"), c.get("agent").id, {
    hero,
    cardFrom: range.from,
    cardTo: range.to,
    today,
  }));
});

authed.get("/pipeline", async (c) => {
  const url = new URL(c.req.url);
  const config = readConfig(c.env, c.req.url);
  const agent = c.get("agent");
  const member = await getMembership(c.get("sql"), agent.id);
  const manager = member?.role === "manager" || isPlatformOwner(agent.email, config);
  const view = url.searchParams.get("view") === "downline" ? "downline" : "mine";
  return c.json(await myPipeline(c.get("sql"), agent.id, {
    view,
    manager,
    timeframe: (url.searchParams.get("timeframe") || "mtd") as Timeframe,
    today: new Date().toISOString().slice(0, 10),
    from: url.searchParams.get("from") ?? "",
    to: url.searchParams.get("to") ?? "",
    agentId: url.searchParams.get("agentId") ?? "",
  }));
});

authed.get("/agency/summary", async (c) => {
  const url = new URL(c.req.url);
  const today = new Date().toISOString().slice(0, 10);
  return c.json(await agencySummary(c.get("sql"), c.get("agent").id, (url.searchParams.get("timeframe") || "mtd") as Timeframe, today));
});

authed.get("/agency/eod", async (c) => {
  const url = new URL(c.req.url);
  return c.json(await endOfDay(c.get("sql"), c.get("agent").id, url.searchParams.get("date"), new Date()));
});

authed.get("/agency/policies", async (c) => {
  const url = new URL(c.req.url);
  return c.json({
    policies: await agencyPolicies(c.get("sql"), c.get("agent").id, {
      timeframe: (url.searchParams.get("timeframe") || "mtd") as Timeframe,
      rep: url.searchParams.get("rep") ?? "",
      pipeline: url.searchParams.get("pipeline") ?? "",
      carrier: url.searchParams.get("carrier") ?? "",
      today: new Date().toISOString().slice(0, 10),
    }),
  });
});

authed.get("/agency/recruits", async (c) => c.json({ recruits: await listRecruits(c.get("sql"), c.get("agent").id) }));

authed.post("/agency/recruits", async (c) => {
  const body = await readJson(c);
  const id = await saveRecruit(c.get("sql"), c.get("agent").id, {
    name: String(body.name ?? ""),
    email: String(body.email ?? ""),
    phone: String(body.phone ?? ""),
    city: String(body.city ?? ""),
    state: String(body.state ?? ""),
    stage: String(body.stage ?? "Outreach"),
    compLevel: Number(body.compLevel ?? 0),
    examDate: String(body.examDate ?? ""),
  }, new Date().toISOString());
  return c.json({ id }, 201);
});

authed.get("/crm", async (c) => c.json(await crmBoard(c.get("sql"), c.get("agent").id)));
authed.post("/crm/contacts", async (c) => {
  const body = await readJson(c);
  const id = await addContact(c.get("sql"), c.get("agent").id, { name: String(body.name ?? ""), phone: String(body.phone ?? ""), email: String(body.email ?? ""), state: String(body.state ?? ""), stage: String(body.stage ?? "") }, new Date().toISOString());
  return c.json({ id }, 201);
});
authed.post("/crm/tasks", async (c) => {
  const body = await readJson(c);
  const id = await addTask(c.get("sql"), c.get("agent").id, { title: String(body.title ?? ""), clientName: String(body.clientName ?? ""), dueDate: String(body.dueDate ?? ""), kind: String(body.kind ?? "") }, new Date().toISOString());
  return c.json({ id }, 201);
});
authed.post("/crm/tasks/:id/toggle", async (c) => {
  await toggleTask(c.get("sql"), c.get("agent").id, c.req.param("id"), new Date().toISOString());
  return c.json({ ok: true });
});
authed.get("/leaderboard", async (c) => {
  const url = new URL(c.req.url);
  return c.json({ rows: await leaderboard(c.get("sql"), c.get("agent").id, (url.searchParams.get("timeframe") || "mtd") as Timeframe, new Date().toISOString().slice(0, 10)) });
});
authed.get("/licensing", async (c) => c.json({ rows: await licenseTable(c.get("sql")) }));
authed.patch("/licensing/:id", async (c) => {
  await assertReferenceEditor(c);
  const body = await readJson(c);
  await updateLicenseRow(c.get("sql"), c.req.param("id"), {
    prelicensing: String(body.prelicensing ?? ""),
    exam: String(body.exam ?? ""),
    applicationFee: String(body.applicationFee ?? ""),
    renewal: String(body.renewal ?? ""),
    link: String(body.link ?? ""),
    verifyNote: String(body.verifyNote ?? "Please verify"),
  }, new Date().toISOString());
  return c.json({ ok: true });
});
authed.get("/directory", async (c) => c.json({ rows: await listCarrierDirectory(c.get("sql")) }));
authed.patch("/directory/:id", async (c) => {
  await assertReferenceEditor(c);
  const body = await readJson(c);
  await updateDirectory(c.get("sql"), c.req.param("id"), {
    phones: String(body.phones ?? ""),
    hours: String(body.hours ?? ""),
    emails: String(body.emails ?? ""),
    lines: String(body.lines ?? ""),
    verifyNote: String(body.verifyNote ?? "Please verify"),
  }, new Date().toISOString());
  return c.json({ ok: true });
});
authed.get("/worksheets", async (c) => c.json({ worksheets: await listWorksheets(c.get("sql"), c.get("agent").id) }));
authed.post("/worksheets", async (c) => {
  const body = await readJson(c);
  const id = await saveWorksheet(c.get("sql"), c.get("agent").id, { id: body.id ? String(body.id) : undefined, clientName: String(body.clientName ?? ""), body: JSON.stringify(body.form ?? {}) }, new Date().toISOString());
  return c.json({ id });
});

authed.get("/attention", async (c) => {
  return c.json(await attention(c.get("sql"), c.get("agent").id, new Date().toISOString().slice(0, 10)));
});

authed.delete("/policies/:id", async (c) => {
  const removed = await deletePolicy(c.get("sql"), c.get("agent").id, c.req.param("id"));
  if (!removed) throw new HttpError("Policy not found.", 404);
  return c.json({ ok: true });
});

authed.get("/import/presets", async (c) => {
  return c.json({ presets: await listImportPresets(c.get("sql"), c.get("agent").id) });
});

authed.post("/import/presets", async (c) => {
  const body = await readJson(c);
  const table = tableFromBody(body);
  const id = await saveImportPreset(c.get("sql"), c.get("agent").id, {
    name: String(body.name ?? ""),
    headers: table.headers,
    mapping: cleanMapping(body.mapping, table.headers),
    statusMap: cleanStatusMap(body.statusMap),
    now: new Date().toISOString(),
  });
  return c.json({ id }, 201);
});

authed.post("/import/preview", async (c) => {
  const body = await readJson(c);
  const table = tableFromBody(body);
  const preview = await previewCarrierImport(c.get("sql"), c.get("agent").id, table, {
    mapping: body.mapping ? cleanMapping(body.mapping, table.headers) : undefined,
    statusMap: body.statusMap ? cleanStatusMap(body.statusMap) : undefined,
    carrierName: String(body.carrierName ?? ""),
    now: new Date().toISOString(),
  });
  return c.json(preview);
});

authed.post("/import/commit", async (c) => {
  const body = await readJson(c);
  const table = tableFromBody(body);
  const result = await commitCarrierImport(c.get("sql"), c.get("agent").id, table, {
    mapping: body.mapping ? cleanMapping(body.mapping, table.headers) : undefined,
    statusMap: body.statusMap ? cleanStatusMap(body.statusMap) : undefined,
    carrierName: String(body.carrierName ?? ""),
    carrierId: String(body.carrierId ?? ""),
    presetName: String(body.presetName ?? ""),
    now: new Date().toISOString(),
  });
  return c.json(result);
});

authed.get("/carriers", async (c) => {
  return c.json({ carriers: await listAgentCarriers(c.get("sql"), c.get("agent").id, new Date().toISOString()) });
});

authed.post("/carriers", async (c) => {
  const body = await readJson(c);
  const id = await createAgentCarrier(c.get("sql"), c.get("agent").id, carrierInput(body), new Date().toISOString());
  return c.json({ id }, 201);
});

authed.patch("/carriers/:id", async (c) => {
  const body = await readJson(c);
  await updateAgentCarrier(c.get("sql"), c.get("agent").id, c.req.param("id"), carrierInput(body), new Date().toISOString());
  return c.json({ ok: true });
});

authed.delete("/carriers/:id", async (c) => {
  await deleteAgentCarrier(c.get("sql"), c.get("agent").id, c.req.param("id"));
  return c.json({ ok: true });
});

authed.get("/messages", async (c) => {
  const policyId = new URL(c.req.url).searchParams.get("policyId") ?? undefined;
  const rows = await listMessages(c.get("sql"), c.get("agent").id, policyId || undefined);
  return c.json({ messages: rows });
});

authed.post("/messages/draft", async (c) => {
  const body = await readJson(c);
  const policy = await getPolicy(c.get("sql"), c.get("agent").id, String(body.policyId ?? ""));
  if (!policy) throw new HttpError("Policy not found.", 404);
  const tone: DraftTone = body.tone === "firm" ? "firm" : "friendly";
  const config = readConfig(c.env, c.req.url);
  const agent = c.get("agent");
  const draft = await draftWithLlm({
    provider: config.llmProvider,
    apiKey: config.llmApiKey,
    model: config.llmModel,
    baseUrl: config.llmBaseUrl,
    kind: draftKindForStatus(policy.status),
    tone,
      facts: await messageFacts(c, policy, agent),
  });
  const message = await insertMessage(
    c.get("sql"),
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
    new Date().toISOString(),
  );
  return c.json({ message, policy: toPolicyJson(policy) });
});

authed.patch("/messages/:id", async (c) => {
  const body = await readJson(c);
  const message = await ownedDraft(c, c.req.param("id"));
  const text = ensureOptOut(String(body.body ?? ""));
  await c.get("sql").run("UPDATE messages SET body = ? WHERE agent_id = ? AND id = ?", [
    text,
    c.get("agent").id,
    message.id,
  ]);
  const saved = await getMessage(c.get("sql"), c.get("agent").id, message.id);
  return c.json({ message: saved });
});

authed.post("/messages/:id/approve-send", async (c) => {
  const body = await readJson(c);
  const message = await ownedDraft(c, c.req.param("id"));
  if (!message.policy_id) throw new HttpError("This draft is not tied to a policy.", 400);
  const policy = await getPolicy(c.get("sql"), c.get("agent").id, message.policy_id);
  if (!policy) throw new HttpError("Policy not found.", 404);
  if (!policy.phone.trim()) throw new HttpError("Add a phone number before sending.", 400);
  const text = ensureOptOut(String(body.body ?? message.body));
  const config = readConfig(c.env, c.req.url);
  const creds = await twilioForAgent(c.get("agent"), config);
  const decision = decideSend({
    body: text,
    consent: Boolean(policy.sms_consent),
    optedOut: Boolean(policy.sms_opted_out),
    twilioReady: Boolean(creds),
    approved: true,
  });
  const now = new Date().toISOString();
  if (!decision.ok) {
    await c.get("sql").run(
      "UPDATE messages SET body = ?, status = 'blocked', error = ?, approved_at = ? WHERE agent_id = ? AND id = ?",
      [text, decision.reason, now, c.get("agent").id, message.id],
    );
    throw new HttpError(decision.reason, 400);
  }
  try {
    const sent = await sendTwilioMessage({
      accountSid: creds!.accountSid,
      authToken: creds!.authToken,
      from: creds!.from,
      to: policy.phone,
      body: text,
    });
    await c.get("sql").run(
      `UPDATE messages SET body = ?, status = 'sent', error = NULL, approved_at = ?, twilio_sid = ?, from_number = ?, to_number = ?
       WHERE agent_id = ? AND id = ?`,
      [text, now, sent.sid, creds!.from, policy.phone, c.get("agent").id, message.id],
    );
  } catch (error) {
    const reason = error instanceof Error ? error.message : "Twilio send failed.";
    await c.get("sql").run(
      "UPDATE messages SET body = ?, status = 'failed', error = ?, approved_at = ? WHERE agent_id = ? AND id = ?",
      [text, reason, now, c.get("agent").id, message.id],
    );
    throw new HttpError(reason, 502);
  }
  const saved = await getMessage(c.get("sql"), c.get("agent").id, message.id);
  return c.json({ message: saved });
});

authed.get("/assistant", async (c) => {
  const threadId = new URL(c.req.url).searchParams.get("threadId");
  const state = await loadAssistant(c.get("sql"), c.get("agent").id, threadId);
  return c.json({ configured: assistantReady(c), ...state });
});

authed.post("/assistant/threads", async (c) => {
  const thread = await startThread(c.get("sql"), c.get("agent").id, new Date().toISOString());
  return c.json({ thread }, 201);
});

authed.post("/assistant/messages", async (c) => {
  const body = await readJson(c);
  const config = readConfig(c.env, c.req.url);
  const configured = assistantReady(c);
  const result = await answerAgent({
    sql: c.get("sql"),
    agent: c.get("agent"),
    threadId: typeof body.threadId === "string" ? body.threadId : null,
    text: String(body.text ?? ""),
    now: new Date().toISOString(),
    configured,
    graceWarningDays: config.graceWarningDays,
    chat: configured
      ? (messages, tools) =>
          chatWithTools({
            provider: config.llmProvider,
            apiKey: config.llmApiKey,
            model: config.llmModel,
            baseUrl: config.llmBaseUrl,
            messages,
            tools,
          })
      : undefined,
  });
  return c.json({ configured, ...result });
});

authed.post("/assistant/actions/:id/confirm", async (c) => {
  const config = readConfig(c.env, c.req.url);
  const agent = c.get("agent");
  const result = await confirmAssistantAction({
    sql: c.get("sql"),
    agent,
    actionId: c.req.param("id"),
    now: new Date().toISOString(),
    draftFollowUp: async ({ policy, tone, agent: draftAgent }) =>
      draftWithLlm({
        provider: config.llmProvider,
        apiKey: config.llmApiKey,
        model: config.llmModel,
        baseUrl: config.llmBaseUrl,
        kind: draftKindForStatus(policy.status),
        tone,
    facts: await messageFacts(c, policy, draftAgent),
      }),
  });
  return c.json(result);
});

authed.post("/assistant/actions/:id/cancel", async (c) => {
  const result = await cancelAssistantAction({
    sql: c.get("sql"),
    agentId: c.get("agent").id,
    actionId: c.req.param("id"),
    now: new Date().toISOString(),
  });
  return c.json(result);
});

authed.get("/documents", async (c) => {
  const policyId = new URL(c.req.url).searchParams.get("policyId") ?? "";
  return c.json(await listDocuments(c.get("sql"), c.get("agent").id, policyId));
});

authed.post("/documents/packets", async (c) => uploadDocument(c, "packet"));
authed.post("/documents/forms", async (c) => uploadDocument(c, "surrender_form"));

authed.patch("/documents/prior", async (c) => {
  const body = await readJson(c);
  await updatePriorCoverage(c.get("sql"), c.get("agent").id, String(body.policyId ?? ""), {
    priorCarrier: String(body.priorCarrier ?? ""),
    priorPolicyNumber: String(body.priorPolicyNumber ?? ""),
    priorInsured: String(body.priorInsured ?? ""),
    priorOwner: String(body.priorOwner ?? ""),
    priorFaceAmount: String(body.priorFaceAmount ?? ""),
  });
  return c.json({ ok: true });
});

authed.get("/documents/preview", async (c) => {
  const policyId = new URL(c.req.url).searchParams.get("policyId") ?? "";
  const brand = (await presentationExtras(c.get("sql"), c.get("agent").id)).brand;
  return c.json(await previewSurrender(c.get("sql"), c.get("agent").id, policyId, brand.agencyLabel));
});

authed.post("/documents/:id/revoke", async (c) => {
  await revokeLink(c.get("sql"), c.get("agent").id, c.req.param("id"), new Date().toISOString());
  return c.json({ ok: true });
});

authed.post("/documents/send", async (c) => {
  const body = await readJson(c);
  const agent = c.get("agent");
  const policyId = String(body.policyId ?? "");
  const channel = body.channel === "text" ? "text" : body.channel === "email" ? "email" : "link";
  const now = new Date().toISOString();
  const brand = (await presentationExtras(c.get("sql"), agent.id)).brand;
  const config = readConfig(c.env, c.req.url);
  let documentId = String(body.documentId ?? "");
  let linkId = "";
  let token = "";
  let kind = String(body.kind ?? "packet");
  if (kind === "surrender") {
    const prepared = await prepareSurrenderSend(c.get("sql"), {
      agentId: agent.id,
      policyId,
      agencyName: brand.agencyLabel,
      confirmations: {
        issuedInForce: Boolean(body.issuedInForce),
        replacementForms: Boolean(body.replacementForms),
        clientRequested: Boolean(body.clientRequested),
      },
      now,
    });
    documentId = prepared.documentId;
    linkId = prepared.link.id;
    token = prepared.link.token;
    if (body.formId) {
      const formLink = await createLink(c.get("sql"), agent.id, String(body.formId), now);
      const formUrl = `${config.appUrl}/api/files/${formLink.token}`;
      await c.get("sql").run(
        "UPDATE client_documents SET body = body || ? WHERE id = ? AND agent_id = ?",
        [`\n\nSurrender form (secure download): ${formUrl}`, documentId, agent.id],
      );
      token = `${token}\n${formUrl}`;
    }
  } else {
    const link = await createLink(c.get("sql"), agent.id, documentId, now);
    linkId = link.id;
    token = link.token;
    kind = "packet";
  }
  const [guideToken, formUrl = ""] = token.split("\n");
  const url = `${config.appUrl}/api/files/${guideToken}`;
  const fallback = defaultSendBody(kind === "surrender" ? "surrender" : "packet", {
    firstName: String(body.firstName ?? "there"),
    agentName: agent.name,
    agencyName: brand.agencyLabel,
    priorCarrier: String(body.priorCarrier ?? ""),
    link: url,
  });
  let message = String(body.body ?? "").trim() || fallback;
  if (!message.includes(url)) message = `${message}\n${url}`;
  if (formUrl && !message.includes(formUrl)) message = `${message}\nSurrender form: ${formUrl}`;
  if (channel === "text") message = textBody(message);
  let status = "link";
  if (channel === "email") {
    const delivered = await sendEmail({
      provider: config.emailProvider,
      apiKey: config.emailApiKey,
      from: config.emailFrom,
      to: String(body.to ?? ""),
      subject: kind === "surrender" ? "Life insurance surrender guide" : "Your life insurance document",
      text: message,
    });
    status = delivered === "sent" ? "sent" : "unconfigured";
  } else if (channel === "text") {
    const policy = await getPolicy(c.get("sql"), agent.id, policyId);
    const creds = await twilioForAgent(agent, config);
    const decision = decideSend({
      body: message,
      consent: Boolean(policy?.sms_consent),
      optedOut: Boolean(policy?.sms_opted_out),
      twilioReady: Boolean(creds),
      approved: true,
    });
    if (!creds) status = "unconfigured";
    else if (!decision.ok) status = "blocked";
    else {
      try {
        await sendTwilioMessage({ accountSid: creds.accountSid, authToken: creds.authToken, from: creds.from, to: String(body.to || policy?.phone || ""), body: message });
        status = "sent";
      } catch (error) {
        status = "failed";
        console.error(error);
      }
    }
  }
  await recordSend(c.get("sql"), {
    agentId: agent.id,
    policyId,
    documentId,
    linkId,
    kind,
    channel,
    to: String(body.to ?? ""),
    status,
    note: message.slice(0, 500),
    now,
  });
  return c.json({ status, url, message });
});

authed.get("/alerts", async (c) => {
  const rows = await c.get("sql").all(
    "SELECT id, subject, body, status, created_at FROM email_outbox WHERE agent_id = ? ORDER BY created_at DESC LIMIT 50",
    [c.get("agent").id],
  );
  return c.json({ alerts: rows });
});

authed.patch("/settings", async (c) => {
  const body = await readJson(c);
  const agent = c.get("agent");
  const config = readConfig(c.env, c.req.url);
  const name = String(body.name ?? agent.name).trim();
  const phone = String(body.phone ?? agent.phone).trim();
  const agencyName = String(body.agencyName ?? agent.agency_name).trim();
  if (!name) throw new HttpError("Enter your name.", 400);
  let sid = agent.twilio_account_sid;
  let tokenEnc = agent.twilio_auth_token_enc;
  let from = agent.twilio_from_number;
  if (body.clearTwilio) {
    sid = null;
    tokenEnc = null;
    from = null;
  } else if (body.twilioAccountSid || body.twilioFromNumber || body.twilioAuthToken) {
    const nextSid = String(body.twilioAccountSid ?? sid ?? "").trim();
    const nextFrom = String(body.twilioFromNumber ?? from ?? "").trim();
    const nextToken = String(body.twilioAuthToken ?? "").trim();
    if (!nextSid || !nextFrom || (!nextToken && !tokenEnc)) {
      throw new HttpError("Account SID, auth token, and from number are all required.", 400);
    }
    if (nextToken) {
      if (!config.tokenEncryptionKey) {
        throw new HttpError("The server needs TOKEN_ENCRYPTION_KEY before it can store a Twilio token.", 400);
      }
      tokenEnc = await encryptSecret(config.tokenEncryptionKey, nextToken);
    }
    sid = nextSid;
    from = nextFrom;
  }
  const now = new Date().toISOString();
  await c.get("sql").run(
    `UPDATE agents SET name = ?, phone = ?, agency_name = ?, twilio_account_sid = ?, twilio_auth_token_enc = ?,
      twilio_from_number = ?, updated_at = ? WHERE id = ?`,
    [name, phone, agencyName, sid, tokenEnc, from, now, agent.id],
  );
  const saved = await getAgent(c.get("sql"), agent.id);
  return c.json({ agent: saved ? await presentAgent(c, saved) : null });
});

authed.get("/admin/users", async (c) => {
  const config = readConfig(c.env, c.req.url);
  return c.json(await listDirectory(c.get("sql"), c.get("agent").email, config, new Date().toISOString()));
});

authed.get("/admin/overview", async (c) => {
  const config = readConfig(c.env, c.req.url);
  return c.json(await adminOverview(c.get("sql"), c.get("agent").email, config, new Date().toISOString(), config.billingMode));
});

authed.get("/admin/accounts", async (c) => {
  const config = readConfig(c.env, c.req.url);
  const url = new URL(c.req.url);
  return c.json(
    await listAccounts(c.get("sql"), c.get("agent").email, config, new Date().toISOString(), config.billingMode, {
      q: url.searchParams.get("q") ?? "",
      status: url.searchParams.get("status") ?? "all",
    }),
  );
});

authed.get("/admin/subscriptions", async (c) => {
  const config = readConfig(c.env, c.req.url);
  return c.json(await listSubscriptions(c.get("sql"), c.get("agent").email, config, new Date().toISOString(), config.billingMode));
});

authed.get("/admin/managers", async (c) => {
  const config = readConfig(c.env, c.req.url);
  return c.json(await listManagers(c.get("sql"), c.get("agent").email, config, new Date().toISOString(), config.billingMode));
});

authed.get("/admin/invites", async (c) => {
  const config = readConfig(c.env, c.req.url);
  return c.json(await listOwnerInvites(c.get("sql"), c.get("agent").email, config, new Date().toISOString(), config.appUrl));
});

authed.post("/admin/invites", async (c) => {
  const config = readConfig(c.env, c.req.url);
  const body = await readJson(c);
  const invite = await createOwnerInvite(
    c.get("sql"),
    c.get("agent"),
    {
      label: String(body.label ?? ""),
      role: String(body.role ?? ""),
      uplineAgentId: String(body.uplineAgentId ?? ""),
      comp: String(body.comp ?? "none"),
      compUntil: body.compUntil ? String(body.compUntil) : null,
      maxUses: body.maxUses == null || body.maxUses === "" ? null : Number(body.maxUses),
      expiresAt: body.expiresAt ? String(body.expiresAt) : null,
    },
    new Date().toISOString(),
    config,
    config.appUrl,
  );
  return c.json({ invite }, 201);
});

authed.get("/admin/invites/:id", async (c) => {
  const config = readConfig(c.env, c.req.url);
  return c.json(await getOwnerInvite(c.get("sql"), c.get("agent").email, config, c.req.param("id"), new Date().toISOString(), config.appUrl));
});

authed.post("/admin/invites/:id/revoke", async (c) => {
  const config = readConfig(c.env, c.req.url);
  await revokeOwnerInvite(c.get("sql"), c.get("agent"), c.req.param("id"), new Date().toISOString(), config);
  return c.json({ ok: true });
});

authed.post("/join/:token/accept", async (c) => {
  await acceptOwnerInvite(c.get("sql"), c.get("agent").id, c.req.param("token"), new Date().toISOString());
  const agent = await getAgent(c.get("sql"), c.get("agent").id);
  return c.json({ agent: agent ? await presentAgent(c, agent) : null });
});

authed.get("/admin/audit", async (c) => {
  const config = readConfig(c.env, c.req.url);
  const action = new URL(c.req.url).searchParams.get("action") ?? "all";
  return c.json(await listAuditLog(c.get("sql"), c.get("agent").email, config, action));
});

authed.get("/admin/accounts/:accountId", async (c) => {
  const config = readConfig(c.env, c.req.url);
  return c.json(await getAccountDetail(c.get("sql"), c.get("agent").email, config, c.req.param("accountId"), new Date().toISOString(), config.billingMode));
});

authed.patch("/admin/accounts/:accountId", async (c) => {
  const config = readConfig(c.env, c.req.url);
  const body = await readJson(c);
  const id = c.req.param("accountId");
  await updateAccountProfile(c.get("sql"), c.get("agent"), id, {
    name: String(body.name ?? ""),
    email: String(body.email ?? ""),
    phone: String(body.phone ?? ""),
  }, new Date().toISOString(), config);
  return c.json(await getAccountDetail(c.get("sql"), c.get("agent").email, config, id, new Date().toISOString(), config.billingMode));
});

authed.post("/admin/accounts/:accountId/plan", async (c) => {
  const config = readConfig(c.env, c.req.url);
  const body = await readJson(c);
  const id = c.req.param("accountId");
  await setAccountPlan(c.get("sql"), c.get("agent"), id, String(body.planLabel ?? ""), new Date().toISOString(), config);
  return c.json(await getAccountDetail(c.get("sql"), c.get("agent").email, config, id, new Date().toISOString(), config.billingMode));
});

authed.post("/admin/accounts/:accountId/stripe-portal", async (c) => {
  const config = readConfig(c.env, c.req.url);
  assertPlatformOwner(c.get("agent").email, config);
  if (config.billingMode !== "stripe") {
    return c.json({ mode: "preview", message: "Preview mode does not store or show card numbers. Open Stripe when billing is live." });
  }
  return c.json({ mode: "stripe", message: "Open this customer in the Stripe dashboard. Card changes stay in Stripe." });
});

authed.get("/admin/pipeline", async (c) => {
  const config = readConfig(c.env, c.req.url);
  assertPlatformOwner(c.get("agent").email, config);
  const url = new URL(c.req.url);
  return c.json(await platformDesk(c.get("sql"), {
    timeframe: (url.searchParams.get("timeframe") || "mtd") as Timeframe,
    today: new Date().toISOString().slice(0, 10),
    from: url.searchParams.get("from") ?? "",
    to: url.searchParams.get("to") ?? "",
    teamId: url.searchParams.get("teamId") ?? "",
    agentId: url.searchParams.get("agentId") ?? "",
  }));
});

authed.get("/admin/configuration", async (c) => {
  const config = readConfig(c.env, c.req.url);
  assertPlatformOwner(c.get("agent").email, config);
  return c.json({ settings: await readSettings(c.get("sql")), billingMode: config.billingMode, priceLabel: publicConfig(config).priceLabel });
});

authed.put("/admin/configuration", async (c) => {
  const config = readConfig(c.env, c.req.url);
  assertPlatformOwner(c.get("agent").email, config);
  const body = await readJson(c);
  return c.json({ settings: await saveSettings(c.get("sql"), body.settings ?? body, new Date().toISOString()) });
});

authed.patch("/account", async (c) => {
  const body = await readJson(c);
  const actor = c.get("agent");
  await updateOwnProfile(c.get("sql"), actor.id, {
    name: String(body.name ?? ""),
    email: String(body.email ?? ""),
    phone: String(body.phone ?? ""),
  }, new Date().toISOString());
  const saved = await getAgent(c.get("sql"), actor.id);
  return c.json({ agent: saved ? await presentAgent(c, saved) : null });
});

authed.post("/account/password", async (c) => {
  const body = await readJson(c);
  await changeOwnPassword(c.get("sql"), c.get("agent").id, String(body.currentPassword ?? ""), String(body.nextPassword ?? ""), new Date().toISOString());
  return c.json({ ok: true });
});

authed.post("/account/billing-portal", async (c) => {
  const config = readConfig(c.env, c.req.url);
  if (config.billingMode !== "stripe") {
    return c.json({ mode: "preview", message: "Preview mode does not store cards. The Stripe Customer Portal opens when billing is live." });
  }
  return c.json({ mode: "stripe", message: "Stripe Customer Portal is ready for a test customer. Card numbers stay in Stripe." });
});

authed.post("/admin/accounts/:accountId/role", async (c) => {
  const config = readConfig(c.env, c.req.url);
  const body = await readJson(c);
  const id = c.req.param("accountId");
  await setAccountRole(c.get("sql"), c.get("agent"), id, {
    role: body.role === "manager" ? "manager" : "agent",
    teamId: typeof body.teamId === "string" && body.teamId ? body.teamId : null,
  }, new Date().toISOString(), config);
  return c.json(await getAccountDetail(c.get("sql"), c.get("agent").email, config, id, new Date().toISOString(), config.billingMode));
});

authed.post("/admin/accounts/:accountId/status", async (c) => {
  const config = readConfig(c.env, c.req.url);
  const body = await readJson(c);
  const id = c.req.param("accountId");
  await setAccountDisabled(c.get("sql"), c.get("agent"), id, Boolean(body.disabled), new Date().toISOString(), config);
  if (body.disabled) await dropSessions(c, id);
  return c.json(await getAccountDetail(c.get("sql"), c.get("agent").email, config, id, new Date().toISOString(), config.billingMode));
});

authed.post("/admin/accounts/:accountId/trial", async (c) => {
  const config = readConfig(c.env, c.req.url);
  const body = await readJson(c);
  const id = c.req.param("accountId");
  await setAccountTrial(c.get("sql"), c.get("agent"), id, {
    action: body.action === "reset" ? "reset" : "extend",
    endsAt: typeof body.endsAt === "string" ? body.endsAt : null,
  }, new Date().toISOString(), config);
  return c.json(await getAccountDetail(c.get("sql"), c.get("agent").email, config, id, new Date().toISOString(), config.billingMode));
});

authed.post("/admin/accounts/:accountId/sign-out", async (c) => {
  const config = readConfig(c.env, c.req.url);
  const id = c.req.param("accountId");
  await dropSessions(c, id);
  await recordForcedSignOut(c.get("sql"), c.get("agent"), id, new Date().toISOString(), config);
  return c.json(await getAccountDetail(c.get("sql"), c.get("agent").email, config, id, new Date().toISOString(), config.billingMode));
});

authed.post("/admin/accounts/:accountId/reset-link", async (c) => {
  const config = readConfig(c.env, c.req.url);
  const link = await createPasswordResetLink(
    c.get("sql"),
    c.get("agent"),
    c.req.param("accountId"),
    new Date().toISOString(),
    config,
    config.appUrl,
  );
  return c.json(link);
});

authed.post("/admin/accounts/:accountId/stripe", async (c) => {
  const config = readConfig(c.env, c.req.url);
  const body = await readJson(c);
  const id = c.req.param("accountId");
  const cancel = body.action !== "resume";
  const subscriptionId = await requireStripeSubscription(
    c.get("sql"),
    c.get("agent").email,
    id,
    config,
    config.billingMode,
    stripeState(config) === "test",
  );
  await setSubscriptionCancelAtPeriodEnd(config.stripeKey, subscriptionId, cancel);
  await markSubscriptionCancelFlag(c.get("sql"), id, cancel, new Date().toISOString());
  await c.get("sql").run(
    "INSERT INTO admin_audit (id, actor_id, action, target_id, note, created_at) VALUES (?, ?, ?, ?, ?, ?)",
    [crypto.randomUUID(), c.get("agent").id, cancel ? "stripe_cancel" : "stripe_resume", id, subscriptionId, new Date().toISOString()],
  );
  return c.json(await getAccountDetail(c.get("sql"), c.get("agent").email, config, id, new Date().toISOString(), config.billingMode));
});

authed.post("/admin/comp", async (c) => {
  const body = await readJson(c);
  const config = readConfig(c.env, c.req.url);
  const agent = c.get("agent");
  return c.json(
    await grantComp(
      c.get("sql"),
      agent,
      String(body.agentId ?? ""),
      { note: typeof body.note === "string" ? body.note : "", expiresAt: typeof body.expiresAt === "string" ? body.expiresAt : null },
      new Date().toISOString(),
      config,
    ),
  );
});

authed.post("/admin/comp/:agentId/revoke", async (c) => {
  const config = readConfig(c.env, c.req.url);
  return c.json(await revokeComp(c.get("sql"), c.get("agent"), c.req.param("agentId"), new Date().toISOString(), config));
});

authed.post("/admin/promote/:agentId", async (c) => {
  const config = readConfig(c.env, c.req.url);
  return c.json(await promoteManager(c.get("sql"), c.get("agent"), c.req.param("agentId"), new Date().toISOString(), config));
});

authed.get("/team", async (c) => c.json(await teamOverview(c.get("sql"), c.get("agent").id)));

authed.post("/team", async (c) => {
  const body = await readJson(c);
  const overview = await createTeam(c.get("sql"), c.get("agent").id, String(body.name ?? ""), new Date().toISOString());
  return c.json(overview, 201);
});

authed.patch("/team/brand", async (c) => {
  const body = await readJson(c);
  const extras = await presentationExtras(c.get("sql"), c.get("agent").id);
  const teamId = typeof body.teamId === "string" && body.teamId ? body.teamId : extras.teamId;
  if (!teamId) throw new HttpError("Create a team first.", 400);
  return c.json(await updateTeamBrand(c.get("sql"), c.get("agent").id, teamId, body, new Date().toISOString()));
});

authed.post("/team/logo", async (c) => {
  const body = await readJson(c);
  const extras = await presentationExtras(c.get("sql"), c.get("agent").id);
  const teamId = typeof body.teamId === "string" && body.teamId ? body.teamId : extras.teamId;
  if (!teamId) throw new HttpError("Create a team first.", 400);
  let bytes: Uint8Array;
  try {
    bytes = decodeBase64(String(body.base64 ?? ""));
  } catch {
    throw new HttpError("Logo must be a PNG, JPG, or WebP file.", 400);
  }
  return c.json(await setTeamLogo(c.get("sql"), c.get("agent").id, teamId, bytes, String(body.mime ?? ""), new Date().toISOString()));
});

authed.delete("/team/logo", async (c) => {
  const extras = await presentationExtras(c.get("sql"), c.get("agent").id);
  if (!extras.teamId) throw new HttpError("Create a team first.", 400);
  return c.json(await clearTeamLogo(c.get("sql"), c.get("agent").id, extras.teamId, new Date().toISOString()));
});

authed.post("/team/invites", async (c) => {
  return c.json(await createInvite(c.get("sql"), c.get("agent").id, new Date().toISOString()), 201);
});

authed.post("/team/join", async (c) => {
  const body = await readJson(c);
  return c.json(await joinTeam(c.get("sql"), c.get("agent").id, String(body.code ?? ""), new Date().toISOString()));
});

authed.delete("/team/members/:agentId", async (c) => {
  return c.json(await removeMember(c.get("sql"), c.get("agent").id, c.req.param("agentId")));
});

authed.post("/dev/seed-book", async (c) => {
  if (!readConfig(c.env).seedEnabled) throw new HttpError("Demo data is off.", 404);
  const added = await seedBookForAgent(c.get("sql"), c.get("agent").id);
  return c.json({ added });
});

authed.post("/dev/run-alerts", async (c) => {
  if (!readConfig(c.env).seedEnabled) throw new HttpError("The manual morning check is off.", 404);
  const summaries = await deliverAlerts(c.env);
  return c.json({ ran: summaries.length });
});

app.post("/api/stripe/webhook", async (c) => {
  const config = readConfig(c.env, c.req.url);
  if (!config.stripeWebhookSecret) throw new HttpError("Stripe webhooks are not configured.", 400);
  const raw = await c.req.text();
  const valid = await verifyStripeSignature(raw, c.req.header("stripe-signature"), config.stripeWebhookSecret);
  if (!valid) throw new HttpError("Stripe signature was not valid.", 400);
  const event = JSON.parse(raw) as { id?: string; type?: string; data?: { object?: Record<string, unknown> } };
  if (!event.id) throw new HttpError("Stripe event is missing an id.", 400);
  const sql = c.get("sql");
  const seen = await sql.get("SELECT id FROM stripe_events WHERE id = ?", [event.id]);
  if (seen) return c.json({ received: true, duplicate: true });
  await sql.run("INSERT INTO stripe_events (id, received_at) VALUES (?, ?)", [event.id, new Date().toISOString()]);
  const plan = planStripeEvent(event);
  if (plan.action === "update") await applyStripePlan(sql, plan);
  return c.json({ received: true });
});

app.post("/api/twilio/inbound", async (c) => {
  const form = await c.req.parseBody();
  const params: Record<string, string> = {};
  for (const [key, value] of Object.entries(form)) {
    if (typeof value === "string") params[key] = value;
  }
  const accountSid = params.AccountSid ?? "";
  const from = params.From ?? "";
  const to = params.To ?? "";
  const body = params.Body ?? "";
  const config = readConfig(c.env, c.req.url);
  const sql = c.get("sql");
  const agents = await sql.all<AgentRow>("SELECT * FROM agents");
  const matches: { agent: AgentRow; token: string }[] = [];
  for (const agent of agents) {
    if (agent.twilio_account_sid && agent.twilio_account_sid === accountSid) {
      const creds = await twilioForAgent(agent, config);
      if (creds && creds.source === "agent") matches.push({ agent, token: creds.authToken });
    } else if (!agent.twilio_account_sid && config.twilioAccountSid && config.twilioAccountSid === accountSid) {
      const fromNumber = agent.twilio_from_number || config.twilioFromNumber;
      if (phoneDigits(fromNumber) && phoneDigits(fromNumber) === phoneDigits(to)) {
        matches.push({ agent, token: config.twilioAuthToken });
      }
    }
  }
  const token = matches[0]?.token;
  if (!token) return c.text("Forbidden", 403);
  const signedUrl = config.twilioWebhookUrl || c.req.url;
  const expected = await twilioSignature(signedUrl, params, token);
  const provided = c.req.header("X-Twilio-Signature") ?? "";
  if (!provided || expected.length !== provided.length || expected !== provided) {
    return c.text("Forbidden", 403);
  }
  const now = new Date().toISOString();
  for (const match of matches) {
    await recordInbound(sql, { agentId: match.agent.id, from, to, body, now });
  }
  return c.text("<Response></Response>", 200, { "Content-Type": "text/xml" });
});

app.route("/api", authed);

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext) {
    const url = new URL(request.url);
    if (url.pathname === "/api" || url.pathname.startsWith("/api/")) {
      return app.fetch(request, env, ctx);
    }
    if (env.ASSETS && (request.method === "GET" || request.method === "HEAD")) {
      try {
        const asset = await env.ASSETS.fetch(request);
        return ensureAssetContentType(asset, url.pathname);
      } catch (error) {
        console.error(error);
      }
    }
    return app.fetch(request, env, ctx);
  },
  async scheduled(_controller: ScheduledController, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(
      (async () => {
        await boot(env);
        await deliverAlerts(env);
        await deliverReportReminders(env);
      })(),
    );
  },
} satisfies ExportedHandler<Env>;

async function ensureSchema(env: Env) {
  const existing = await env.DB.prepare(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'agents'",
  ).first();
  if (!existing) await runSql(env, MIGRATION_SQL);
  const assistant = await env.DB.prepare(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'assistant_threads'",
  ).first();
  if (!assistant) await runSql(env, ASSISTANT_SQL);
  const teams = await env.DB.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'teams'").first();
  if (!teams) await runSql(env, TEAMS_SQL);
  const comp = await env.DB.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'comp_access'").first();
  if (!comp) await runSql(env, COMP_SQL);
  const signIns = await env.DB.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'agent_sign_ins'").first();
  if (!signIns) await runSql(env, SIGN_IN_SQL);
  const documents = await env.DB.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'client_documents'").first();
  if (!documents) await runSql(env, DOCUMENTS_SQL);
  const carriers = await env.DB.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'agent_carriers'").first();
  if (!carriers) {
    const columns = await env.DB.prepare("PRAGMA table_info(policies)").all<{ name: string }>();
    const names = new Set((columns.results ?? []).map((column) => column.name));
    if (!names.has("past_due_flag")) await env.DB.prepare("ALTER TABLE policies ADD COLUMN past_due_flag TEXT NOT NULL DEFAULT ''").run();
    await runSql(env, CARRIERS_SQL.replace("ALTER TABLE policies ADD COLUMN past_due_flag TEXT NOT NULL DEFAULT '';", ""));
  }
  const ownerInvites = await env.DB.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'owner_invites'").first();
  if (!ownerInvites) {
    const columns = await env.DB.prepare("PRAGMA table_info(teams)").all<{ name: string }>();
    const names = new Set((columns.results ?? []).map((column) => column.name));
    if (!names.has("parent_team_id")) await env.DB.prepare("ALTER TABLE teams ADD COLUMN parent_team_id TEXT").run();
    await runSql(env, OWNER_INVITES_SQL.replace("ALTER TABLE teams ADD COLUMN parent_team_id TEXT;", ""));
  }
  const kpis = await env.DB.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'daily_kpis'").first();
  if (!kpis) {
    const policyColumns = await env.DB.prepare("PRAGMA table_info(policies)").all<{ name: string }>();
    const policyNames = new Set((policyColumns.results ?? []).map((column) => column.name));
    const agentColumns = await env.DB.prepare("PRAGMA table_info(agents)").all<{ name: string }>();
    const agentNames = new Set((agentColumns.results ?? []).map((column) => column.name));
    const policyAdds: [string, string][] = [
      ["pipeline_status", "TEXT NOT NULL DEFAULT ''"],
      ["sold_date", "TEXT"],
      ["annual_premium", "REAL"],
      ["needs_cancel", "INTEGER NOT NULL DEFAULT 0"],
      ["approved_at", "TEXT"],
      ["issue_paid_at", "TEXT"],
    ];
    for (const [name, type] of policyAdds) {
      if (!policyNames.has(name)) await env.DB.prepare(`ALTER TABLE policies ADD COLUMN ${name} ${type}`).run();
    }
    const agentAdds: [string, string][] = [
      ["monthly_goal", "REAL NOT NULL DEFAULT 0"],
      ["comp_level", "REAL NOT NULL DEFAULT 0"],
      ["advance_percent", "REAL NOT NULL DEFAULT 75"],
      ["advance_months", "INTEGER NOT NULL DEFAULT 9"],
      ["npn", "TEXT NOT NULL DEFAULT ''"],
      ["resident_state", "TEXT NOT NULL DEFAULT ''"],
      ["license_numbers", "TEXT NOT NULL DEFAULT ''"],
      ["timezone", "TEXT NOT NULL DEFAULT 'America/New_York'"],
    ];
    for (const [name, type] of agentAdds) {
      if (!agentNames.has(name)) await env.DB.prepare(`ALTER TABLE agents ADD COLUMN ${name} ${type}`).run();
    }
    await runSql(env, PIPELINE_SQL.split(";").filter((statement) => !/^\s*ALTER\s/i.test(statement.trim())).join(";"));
  }
  const recruits = await env.DB.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'recruits'").first();
  if (!recruits) await runSql(env, AGENCY_SQL);
  const worksheets = await env.DB.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'worksheets'").first();
  if (!worksheets) {
    const columns = await env.DB.prepare("PRAGMA table_info(agent_carriers)").all<{ name: string }>();
    const names = new Set((columns.results ?? []).map((column) => column.name));
    for (const name of ["service_phone", "service_hours", "service_email", "service_lines"]) {
      if (!names.has(name)) await env.DB.prepare(`ALTER TABLE agent_carriers ADD COLUMN ${name} TEXT NOT NULL DEFAULT ''`).run();
    }
    await runSql(env, WORKSPACE_SQL.split(";").filter((statement) => !/^\s*ALTER\s/i.test(statement.trim())).join(";"));
  }
  const platform = await env.DB.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'platform_settings'").first();
  if (!platform) {
    const agentColumns = await env.DB.prepare("PRAGMA table_info(agents)").all<{ name: string }>();
    const agentNames = new Set((agentColumns.results ?? []).map((column) => column.name));
    if (!agentNames.has("email_needs_review")) await env.DB.prepare("ALTER TABLE agents ADD COLUMN email_needs_review INTEGER NOT NULL DEFAULT 0").run();
    if (!agentNames.has("plan_label")) await env.DB.prepare("ALTER TABLE agents ADD COLUMN plan_label TEXT NOT NULL DEFAULT ''").run();
    const auditColumns = await env.DB.prepare("PRAGMA table_info(admin_audit)").all<{ name: string }>();
    const auditNames = new Set((auditColumns.results ?? []).map((column) => column.name));
    if (!auditNames.has("old_value")) await env.DB.prepare("ALTER TABLE admin_audit ADD COLUMN old_value TEXT NOT NULL DEFAULT ''").run();
    if (!auditNames.has("new_value")) await env.DB.prepare("ALTER TABLE admin_audit ADD COLUMN new_value TEXT NOT NULL DEFAULT ''").run();
    await runSql(env, PLATFORM_SQL.split(";").filter((statement) => !/^\s*ALTER\s/i.test(statement.trim())).join(";"));
  }
  const directory = await env.DB.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'carrier_directory'").first();
  if (!directory) {
    await runSql(env, WORKSPACE_SQL.split(";").filter((statement) => statement.includes("carrier_directory")).join(";"));
  }
  const licenseColumns = await env.DB.prepare("PRAGMA table_info(license_rows)").all<{ name: string }>();
  const licenseNames = new Set((licenseColumns.results ?? []).map((column) => column.name));
  if (licenseNames.size && !licenseNames.has("application_fee")) {
    await env.DB.prepare("ALTER TABLE license_rows ADD COLUMN application_fee TEXT NOT NULL DEFAULT ''").run();
    await env.DB.prepare("ALTER TABLE license_rows ADD COLUMN source_url TEXT NOT NULL DEFAULT ''").run();
    await env.DB.prepare("ALTER TABLE license_rows ADD COLUMN last_verified TEXT").run();
    await env.DB.prepare("ALTER TABLE license_rows ADD COLUMN verify_note TEXT NOT NULL DEFAULT 'Please verify'").run();
  }
  const controls = await env.DB.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'agent_sessions'").first();
  if (!controls) {
    const columns = await env.DB.prepare("PRAGMA table_info(agents)").all<{ name: string }>();
    const names = new Set((columns.results ?? []).map((column) => column.name));
    if (!names.has("disabled")) await env.DB.prepare("ALTER TABLE agents ADD COLUMN disabled INTEGER NOT NULL DEFAULT 0").run();
    if (!names.has("cancel_at_period_end")) {
      await env.DB.prepare("ALTER TABLE agents ADD COLUMN cancel_at_period_end INTEGER NOT NULL DEFAULT 0").run();
    }
    await runSql(
      env,
      `CREATE TABLE agent_sessions (
        token TEXT PRIMARY KEY,
        agent_id TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE INDEX idx_agent_sessions_agent ON agent_sessions(agent_id);
      CREATE TABLE password_resets (
        id TEXT PRIMARY KEY,
        agent_id TEXT NOT NULL,
        token_hash TEXT NOT NULL UNIQUE,
        expires_at TEXT NOT NULL,
        used_at TEXT,
        created_at TEXT NOT NULL
      );`,
    );
  }
}

async function runSql(env: Env, script: string) {
  for (const statement of script.split(";")) {
    const sql = statement.trim();
    if (sql) await env.DB.prepare(sql).run();
  }
}

function assistantReady(c: { env: Env; req: { url: string } }): boolean {
  return publicConfig(readConfig(c.env, c.req.url)).llmConfigured;
}

async function deliverReportReminders(env: Env) {
  const config = readConfig(env);
  const emailConfigured = Boolean(config.emailApiKey && config.emailFrom && config.emailProvider === "resend");
  return runReportReminders(fromD1(env.DB), {
    emailConfigured,
    deliver: async (summary) => {
      try {
        return await sendEmail({
          provider: config.emailProvider,
          apiKey: config.emailApiKey,
          from: config.emailFrom,
          to: summary.agent.email,
          subject: summary.subject,
          text: summary.body,
        });
      } catch (error) {
        console.error(error);
        return "failed";
      }
    },
  });
}

async function deliverAlerts(env: Env) {
  const config = readConfig(env);
  return runDailyAlerts(fromD1(env.DB), {
    graceWarningDays: config.graceWarningDays,
    deliver: async (summary) => {
      try {
        return await sendEmail({
          provider: config.emailProvider,
          apiKey: config.emailApiKey,
          from: config.emailFrom,
          to: summary.agent.email,
          subject: summary.subject,
          text: summary.body,
        });
      } catch (error) {
        console.error(error);
        return "failed";
      }
    },
  });
}

async function accessFor(sql: Sql, agent: AgentRow): Promise<boolean> {
  const now = new Date().toISOString();
  const comp = await getComp(sql, agent.id);
  return hasProductAccess({
    subscriptionStatus: agent.subscription_status,
    trialEndsAt: agent.trial_ends_at,
    now,
    comp: compInput(comp),
    disabled: Boolean(agent.disabled),
  });
}

async function currentAgent(c: { env: Env; req: { header: (name: string) => string | undefined }; get: (key: "sql") => Sql }): Promise<AgentRow | null> {
  const token = readCookie(c.req.header("Cookie"), "retain_session");
  if (!token) return null;
  const agentId = await c.env.SESSIONS.get(`sess:${token}`);
  if (!agentId) return null;
  const agent = await getAgent(c.get("sql"), agentId);
  if (!agent || agent.disabled) return null;
  return agent;
}

function fileStore(env: Env): FileStore {
  return {
    async put(key, bytes, mime) {
      if (env.FILES) {
        await env.FILES.put(key, bytes, { httpMetadata: { contentType: mime } });
        return;
      }
      await env.SESSIONS.put(key, bytes);
    },
    async get(key) {
      if (env.FILES) {
        const object = await env.FILES.get(key);
        if (!object) return null;
        const bytes = new Uint8Array(await object.arrayBuffer());
        return { bytes, mime: object.httpMetadata?.contentType || "application/pdf" };
      }
      const value = await env.SESSIONS.get(key, "arrayBuffer");
      if (!value) return null;
      return { bytes: new Uint8Array(value), mime: "application/pdf" };
    },
  };
}

async function uploadDocument(c: Context<AppVars>, kind: "packet" | "surrender_form") {
  const form = await c.req.parseBody();
  const policyId = String(form.policyId ?? "");
  const file = form.file;
  if (!(file instanceof File)) throw new HttpError("Choose a PDF to upload.", 400);
  const bytes = new Uint8Array(await file.arrayBuffer());
  const saved = await savePdf(c.get("sql"), fileStore(c.env), {
    agentId: c.get("agent").id,
    policyId,
    kind,
    filename: file.name || "document.pdf",
    bytes,
    now: new Date().toISOString(),
  });
  return c.json({ document: { id: saved.id, filename: saved.filename, kind: saved.kind, byteSize: saved.byte_size } }, 201);
}

function escapeHtml(value: string): string {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

async function dropSessions(c: { env: Env; get: (key: "sql") => Sql }, accountId: string) {
  const tokens = await listSessionTokens(c.get("sql"), accountId);
  for (const token of tokens) await c.env.SESSIONS.delete(`sess:${token}`);
  await clearSessionRows(c.get("sql"), accountId);
}

async function startSession(c: { env: Env; req: { url: string }; header: (name: string, value: string) => void }, agentId: string) {
  const token = [...crypto.getRandomValues(new Uint8Array(32))].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  await c.env.SESSIONS.put(`sess:${token}`, agentId, { expirationTtl: 60 * 60 * 24 * 30 });
  await fromD1(c.env.DB).run("INSERT INTO agent_sessions (token, agent_id, created_at) VALUES (?, ?, ?)", [
    token,
    agentId,
    new Date().toISOString(),
  ]);
  await fromD1(c.env.DB).run(
    `INSERT INTO agent_sign_ins (agent_id, signed_in_at) VALUES (?, ?)
     ON CONFLICT(agent_id) DO UPDATE SET signed_in_at = excluded.signed_in_at`,
    [agentId, new Date().toISOString()],
  );
  c.header("Set-Cookie", sessionCookie(token, 60 * 60 * 24 * 30, isSecure(c.req.url)));
}

async function presentAgent(c: { env: Env; req: { url: string } }, agent: AgentRow) {
  const config = readConfig(c.env, c.req.url);
  const sql = fromD1(c.env.DB);
  const creds = await twilioForAgent(agent, config);
  const extras = await presentationExtras(sql, agent.id);
  const now = new Date().toISOString();
  const comp = await getComp(sql, agent.id);
  const compActive = comp ? hasProductAccess({
    subscriptionStatus: "inactive",
    trialEndsAt: null,
    now,
    comp: compInput(comp),
  }) : false;
  return {
    ...toAgentJson(agent, { twilioReady: Boolean(creds), twilioSource: creds?.source ?? "none" }),
    access: await accessFor(sql, agent),
    brand: extras.brand,
    teamRole: extras.teamRole,
    teamId: extras.teamId,
    platformOwner: isPlatformOwner(agent.email, config),
    comp: compActive && comp ? { note: comp.note, expiresAt: comp.expires_at } : null,
  };
}

async function messageFacts(
  c: { get: (key: "sql") => Sql },
  policy: { client_name: string; carrier: string; grace_end: string | null },
  agent: AgentRow,
) {
  const brand = (await presentationExtras(c.get("sql"), agent.id)).brand;
  return {
    firstName: firstName(policy.client_name),
    agentName: agent.name,
    agencyName: brand.agencyLabel,
    carrier: policy.carrier,
    phone: agent.phone || "me",
    graceDate: policy.grace_end ? formatDate(policy.grace_end) : "",
  };
}

function decodeBase64(value: string): Uint8Array {
  const cleaned = value.replace(/^data:[^,]*,/, "").replace(/\s/g, "");
  const binary = atob(cleaned);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

async function twilioForAgent(agent: AgentRow, config: ReturnType<typeof readConfig>) {
  if (agent.twilio_account_sid && agent.twilio_auth_token_enc && agent.twilio_from_number && config.tokenEncryptionKey) {
    return {
      accountSid: agent.twilio_account_sid,
      authToken: await decryptSecret(config.tokenEncryptionKey, agent.twilio_auth_token_enc),
      from: agent.twilio_from_number,
      source: "agent" as const,
    };
  }
  if (config.twilioAccountSid && config.twilioAuthToken && config.twilioFromNumber) {
    return {
      accountSid: config.twilioAccountSid,
      authToken: config.twilioAuthToken,
      from: config.twilioFromNumber,
      source: "platform" as const,
    };
  }
  return null;
}

async function ownedDraft(c: Context<AppVars>, id: string) {
  const message = await getMessage(c.get("sql"), c.get("agent").id, id);
  if (!message) throw new HttpError("Message not found.", 404);
  if (message.status !== "draft" && message.status !== "failed" && message.status !== "blocked") {
    throw new HttpError("This message was already sent.", 400);
  }
  return message;
}

async function applyStripePlan(
  sql: Sql,
  plan: Exclude<ReturnType<typeof planStripeEvent>, { action: "ignore" }>,
) {
  let agent: AgentRow | undefined;
  if (plan.agentId) agent = await getAgent(sql, plan.agentId);
  if (!agent && plan.customerId) {
    agent = await sql.get<AgentRow>("SELECT * FROM agents WHERE stripe_customer_id = ?", [plan.customerId]);
  }
  if (!agent && plan.subscriptionId) {
    agent = await sql.get<AgentRow>("SELECT * FROM agents WHERE stripe_subscription_id = ?", [plan.subscriptionId]);
  }
  if (!agent) return;
  const now = new Date().toISOString();
  await sql.run(
    `UPDATE agents SET
      subscription_status = ?,
      stripe_customer_id = COALESCE(?, stripe_customer_id),
      stripe_subscription_id = COALESCE(?, stripe_subscription_id),
      trial_ends_at = CASE WHEN ? = 1 THEN ? ELSE trial_ends_at END,
      updated_at = ?
     WHERE id = ?`,
    [
      plan.status,
      plan.customerId ?? null,
      plan.subscriptionId ?? null,
      plan.trialEndsAt !== undefined ? 1 : 0,
      plan.trialEndsAt ?? null,
      now,
      agent.id,
    ],
  );
}

function policyFromBody(body: Record<string, unknown>): PolicyInput {
  const date = (value: unknown, label: string) => {
    if (value == null || value === "") return null;
    const parsed = parseDate(String(value));
    if (!parsed) throw new HttpError(`${label} needs a date like YYYY-MM-DD.`, 400);
    return parsed;
  };
  const money = (value: unknown, label: string) => {
    if (value == null || value === "") return null;
    const numeric = typeof value === "number" ? value : Number(String(value).replace(/[$,]/g, ""));
    if (!Number.isFinite(numeric)) throw new HttpError(`${label} needs a number.`, 400);
    return numeric;
  };
  const draft = (value: unknown) => {
    if (value == null || value === "") return null;
    const numeric = Number(value);
    if (!Number.isInteger(numeric) || numeric < 1 || numeric > 31) {
      throw new HttpError("Draft day must be a number from 1 to 31.", 400);
    }
    return numeric;
  };
  return {
    clientName: String(body.clientName ?? ""),
    phone: String(body.phone ?? ""),
    carrier: String(body.carrier ?? ""),
    policyNumber: String(body.policyNumber ?? ""),
    product: String(body.product ?? ""),
    faceAmount: money(body.faceAmount, "Face amount"),
    monthlyPremium: money(body.monthlyPremium, "Monthly premium"),
    draftDay: draft(body.draftDay),
    effectiveDate: date(body.effectiveDate, "Effective date"),
    writingAgent: String(body.writingAgent ?? ""),
    status: String(body.status ?? ""),
    notes: String(body.notes ?? ""),
    lapseReason: String(body.lapseReason ?? ""),
    dateFlagged: date(body.dateFlagged, "Date flagged"),
    paidToDate: date(body.paidToDate, "Paid-to date"),
    graceEnd: date(body.graceEnd, "Grace end"),
    potentialLapse: Boolean(body.potentialLapse),
    smsConsent: Boolean(body.smsConsent),
  };
}

function tableFromBody(body: Record<string, unknown>): { headers: string[]; rows: string[][] } {
  if (Array.isArray(body.headers) && Array.isArray(body.rows)) {
    const headers = body.headers.map((header) => String(header));
    const rows = body.rows.map((row) => (Array.isArray(row) ? row.map((cell) => String(cell ?? "")) : []));
    const size = JSON.stringify(rows).length;
    if (size > 2_000_000) throw new HttpError("That file is too large. Split it and try again.", 400);
    if (!headers.length) throw new HttpError("Choose a CSV or Excel file.", 400);
    return { headers, rows };
  }
  const csv = String(body.csv ?? "");
  if (!csv.trim()) throw new HttpError("Choose a CSV or Excel file.", 400);
  if (csv.length > 2_000_000) throw new HttpError("That file is too large. Split it and try again.", 400);
  return parseCsv(csv);
}

function carrierInput(body: Record<string, unknown>) {
  return {
    name: String(body.name ?? ""),
    writingNumber: String(body.writingNumber ?? ""),
    appointmentStatus: String(body.appointmentStatus ?? ""),
    portalUrl: String(body.portalUrl ?? ""),
    notes: String(body.notes ?? ""),
  };
}

async function readJson(c: { req: { json: () => Promise<unknown> } }): Promise<Record<string, unknown>> {
  const body = await c.req.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) throw new HttpError("Request body must be JSON.", 400);
  return body as Record<string, unknown>;
}

async function limited(c: { env: Env }, email: string): Promise<boolean> {
  const key = `login:${email}`;
  const current = Number((await c.env.SESSIONS.get(key)) ?? "0");
  if (current >= 8) return true;
  await c.env.SESSIONS.put(key, String(current + 1), { expirationTtl: 900 });
  return false;
}

function readCookie(header: string | undefined, name: string): string | null {
  if (!header) return null;
  for (const part of header.split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) return decodeURIComponent(rest.join("="));
  }
  return null;
}

function sessionCookie(token: string, maxAge: number, secure: boolean): string {
  const parts = [`retain_session=${token}`, "Path=/", "HttpOnly", "SameSite=Lax", `Max-Age=${maxAge}`];
  if (secure) parts.push("Secure");
  return parts.join("; ");
}

function isSecure(url: string): boolean {
  return new URL(url).protocol === "https:";
}

export { app };
