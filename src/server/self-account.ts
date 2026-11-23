import { verifyPassword, hashPassword } from "./passwords";
import { getAgent, HttpError } from "./repo";
import type { Sql } from "./sql";

export async function updateOwnProfile(sql: Sql, actorId: string, input: { name: string; email: string; phone: string }, now: string) {
  const current = await getAgent(sql, actorId);
  if (!current) throw new HttpError("That account was not found.", 404);
  const name = input.name.trim();
  const email = input.email.trim().toLowerCase();
  const phone = input.phone.trim();
  if (!name) throw new HttpError("Enter a name.", 400);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpError("Enter a valid email.", 400);
  const taken = await sql.get<{ id: string }>("SELECT id FROM agents WHERE email = ? AND id != ?", [email, actorId]);
  if (taken) throw new HttpError("That email is already in use.", 409);
  const emailChanged = current.email.toLowerCase() !== email;
  await sql.run(
    "UPDATE agents SET name = ?, email = ?, phone = ?, email_needs_review = CASE WHEN ? THEN 1 ELSE email_needs_review END, updated_at = ? WHERE id = ?",
    [name, email, phone, emailChanged ? 1 : 0, now, actorId],
  );
  return { emailNeedsReview: emailChanged };
}

export async function changeOwnPassword(sql: Sql, actorId: string, currentPassword: string, nextPassword: string, now: string) {
  const current = await getAgent(sql, actorId);
  if (!current) throw new HttpError("That account was not found.", 404);
  if (!(await verifyPassword(currentPassword, current.password_hash))) throw new HttpError("Current password is wrong.", 400);
  if (nextPassword.length < 10) throw new HttpError("Use at least 10 characters for the password.", 400);
  await sql.run("UPDATE agents SET password_hash = ?, updated_at = ? WHERE id = ?", [await hashPassword(nextPassword), now, actorId]);
}
