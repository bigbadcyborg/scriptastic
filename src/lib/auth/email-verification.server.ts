/**
 * Email verification for self-service sign-up (server-only).
 *
 * The app was invite-only: an administrator inserted the row, and an unknown
 * sign-in got "This sign-in has no account here". Verification replaces that
 * manual step — proving you control the address is what earns the `member`
 * role, so registration is open to anyone who can receive mail.
 *
 * `requireEmailVerification` on the password provider is what makes this a gate
 * rather than a formality: an unverified account exists in `user` but cannot
 * sign in, so an address someone else owns is never usable by the person who
 * typed it.
 *
 * Admins are untouched. `ensureMembership` still hands the first-ever user
 * `admin`, and role changes stay in the accounts page.
 */
import { getSql } from "@/lib/db";
import { sendEmail } from "@/lib/email/resend.server";

/** Granted to every user who verifies their address. */
const SELF_SERVICE_ROLE = "member";

const escapeHtml = (value: string) =>
  value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

const verificationBody = (name: string, url: string) => {
  const greeting = name.trim() ? `Hello ${name.trim()},` : "Hello,";

  const html = `
    <div style="font-family: Georgia, 'Times New Roman', serif; max-width: 560px; margin: 0 auto; color: #1f2328;">
      <h2 style="font-weight: 500;">Confirm your email</h2>
      <p style="font-size: 15px; line-height: 1.6;">${escapeHtml(greeting)}</p>
      <p style="font-size: 15px; line-height: 1.6;">
        Confirm this address to open your Scriptastic account. The link is good for one hour.
      </p>
      <p style="margin: 28px 0;">
        <a href="${escapeHtml(url)}"
           style="background: #1f2328; color: #fff; padding: 12px 24px; border-radius: 6px; text-decoration: none; display: inline-block; font-family: system-ui, sans-serif; font-size: 14px;">
          Confirm email
        </a>
      </p>
      <p style="font-size: 13px; color: #6b7280; line-height: 1.6;">
        Or paste this into your browser:<br />
        <a href="${escapeHtml(url)}" style="color: #6b7280;">${escapeHtml(url)}</a>
      </p>
      <p style="font-size: 13px; color: #6b7280; line-height: 1.6;">
        If you did not ask for an account, ignore this message — nothing was created that can be used.
      </p>
    </div>
  `;

  const text = [
    greeting,
    "",
    "Confirm this address to open your Scriptastic account. The link is good for one hour.",
    "",
    url,
    "",
    "If you did not ask for an account, ignore this message — nothing was created that can be used.",
  ].join("\n");

  return { html, text };
};

/**
 * Give a freshly verified user the member role.
 *
 * `on conflict do nothing` so this cannot demote: a user an admin already
 * placed — including the first admin, who gets their role from
 * `ensureMembership` before any verification — keeps the role they have.
 */
async function grantMembership(userId: string) {
  const sql = await getSql();
  await sql`
    insert into member_role (user_id, role)
    values (${userId}, ${SELF_SERVICE_ROLE})
    on conflict (user_id) do nothing
  `;
}

export const emailVerificationOptions = {
  sendOnSignUp: true,
  autoSignInAfterVerification: true,

  sendVerificationEmail: async ({
    user,
    url,
  }: {
    user: { email: string; name?: string | null };
    url: string;
  }) => {
    const { html, text } = verificationBody(user.name ?? "", url);
    const sent = await sendEmail({
      to: user.email,
      subject: "Confirm your email",
      html,
      text,
    });

    // Better Auth treats a thrown error here as a failed sign-up. Logging and
    // returning keeps the account in place so the address can be re-verified,
    // rather than stranding a half-created user behind a mail outage.
    if (!sent) {
      console.error(`[auth] verification email to ${user.email} was not sent`);
    }
  },

  afterEmailVerification: async (user: { id: string; email: string }) => {
    try {
      await grantMembership(user.id);
    } catch (error) {
      // The address is verified either way. An admin can still grant the role
      // by hand, so this must not blow up the verification callback.
      console.error(`[auth] could not grant membership to ${user.email}:`, error);
    }
  },
};
