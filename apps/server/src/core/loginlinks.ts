/**
 * One-time sign-in links for the console, so an agent can open the console for its person.
 *
 * - Connected through OAuth (Claude, ChatGPT, …): the agent already acts for a known person, so it gets a
 *   link that signs that person straight in. It's the same trust as the OAuth grant they already gave.
 * - Connected with an API key (no person behind it): the link is emailed to a member of the workspace,
 *   who proves they own the address by opening it.
 *
 * Links last 10 minutes and work once. Opening one shows a page that signs in with a POST, so email
 * scanners that prefetch links can't use it up.
 */
import { and, eq, gt, isNull } from "drizzle-orm";
import type { Ctx, Actor } from "../context.js";
import { schema } from "../db/client.js";
import { siteOrigin } from "../config.js";
import { AppError } from "../lib/errors.js";
import { newId, newSecret, sha256 } from "../lib/ids.js";
import { actorLabel, claimEmail } from "./access.js";
import { EMAIL_RE, membershipsFor, userEmail } from "./team.js";

const { loginCodes } = schema;
export const LINK_TTL_MS = 10 * 60_000;

async function mint(ctx: Ctx, email: string, workspaceId: string) {
  const token = newSecret("wsl");
  const expiresAt = new Date(ctx.now().getTime() + LINK_TTL_MS);
  await ctx.db.insert(loginCodes).values({ id: newId("code"), email, purpose: "link", codeHash: sha256(token), meta: { workspaceId }, expiresAt });
  return { url: `${siteOrigin(ctx.cfg)}/login/link/${token}`, expiresAt };
}

const isMember = async (ctx: Ctx, email: string, workspaceId: string) => (await membershipsFor(ctx, email)).some((r) => r.a.id === workspaceId);

/** For the console_login_link tool. */
export async function requestConsoleLink(ctx: Ctx, actor: Actor, input: { email?: string }) {
  if (actor.userId) {
    const email = await userEmail(ctx, actor.userId);
    if (email && (await isMember(ctx, email, actor.workspaceId))) {
      const l = await mint(ctx, email, actor.workspaceId);
      return {
        url: l.url,
        signs_in_as: email,
        expires_at: l.expiresAt.toISOString(),
        next: "Give the person this link. It opens the console already signed in, works once and expires in 10 minutes. Don't share it with anyone else.",
      };
    }
  }
  if (!input.email) {
    throw new AppError(
      "email_required",
      "This connection isn't tied to a person, so I can't sign anyone in directly.",
      "Pass the email of a workspace member; we'll email them a sign-in link. Or they can sign in at /login.",
    );
  }
  const email = input.email.trim().toLowerCase();
  if (!EMAIL_RE.test(email)) throw new AppError("invalid_email", "That doesn't look like an email address. Check it for typos, such as two dots in a row.");
  // Counted for any address, member or not, so hitting the limit doesn't reveal who is a member.
  await claimEmail(ctx, {
    workspaceId: actor.workspaceId,
    actor: actorLabel(actor),
    action: "login_link.requested",
    actions: ["login_link.requested"],
    to: email,
    perAddress: { max: 3, minutes: 15 },
    perDay: 50,
    refusal: ["Too many sign-in links requested for this email.", "Wait 15 minutes, then try again. The last link works for 10 minutes."],
  });
  // Same answer whether or not the address is a member, so this can't be used to find members.
  if (await isMember(ctx, email, actor.workspaceId)) {
    const l = await mint(ctx, email, actor.workspaceId);
    await ctx.mailer.send(
      email,
      "Your waba.cloud sign-in link",
      `Open this link to sign in to the waba.cloud console:\n\n${l.url}\n\nIt works once and expires in 10 minutes. Your AI agent asked for it. If you didn't expect it, ignore this email.`,
    );
  }
  return { emailed: email, next: "If that address belongs to a member of this workspace, they'll get a sign-in link by email within a minute. It expires in 10 minutes." };
}

/** Uses up a link. Returns who to sign in, or throws if it's expired, used or the person left the workspace. */
export async function consumeLoginLink(ctx: Ctx, token: string) {
  const now = ctx.now();
  const [row] = await ctx.db
    .update(loginCodes)
    .set({ consumedAt: now })
    .where(and(eq(loginCodes.codeHash, sha256(token)), eq(loginCodes.purpose, "link"), isNull(loginCodes.consumedAt), gt(loginCodes.expiresAt, now)))
    .returning();
  const workspaceId = (row?.meta as { workspaceId?: string } | undefined)?.workspaceId;
  if (!row || !workspaceId) throw new AppError("link_invalid", "This sign-in link has expired or was already used.", "Ask your agent for a new one, or sign in with your email.", 400);
  if (!(await isMember(ctx, row.email, workspaceId))) throw new AppError("link_invalid", "You're no longer a member of that workspace.", "Sign in with your email to see your other workspaces.", 403);
  return { email: row.email, workspaceId };
}
