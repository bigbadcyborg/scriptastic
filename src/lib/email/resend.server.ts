/**
 * Transactional email over Resend's HTTP API (server-only).
 *
 * A plain `fetch` rather than the `resend` SDK: this is a single POST, and the
 * SDK would be a runtime dependency earning its place on one call.
 *
 * `russellsullivan.com` is already a verified Resend sending domain — DKIM at
 * `resend._domainkey` and the bounce MX at `send.` — so `EMAIL_FROM` must stay
 * on that domain or Resend refuses the send.
 *
 * Every failure is reported, never thrown. A verification email that does not
 * arrive must not take the sign-up request down with it; the caller logs and
 * the user can ask for another.
 */

const RESEND_ENDPOINT = "https://api.resend.com/emails";

const DEFAULT_FROM = "Scriptastic <noreply@russellsullivan.com>";

export type SendEmailInput = {
  readonly to: string;
  readonly subject: string;
  readonly html: string;
  readonly text: string;
};

/** True when a key is configured; sending is skipped (not failed) without one. */
export const emailConfigured = () => Boolean(process.env.RESEND_API_KEY?.trim());

export async function sendEmail({ to, subject, html, text }: SendEmailInput): Promise<boolean> {
  const apiKey = process.env.RESEND_API_KEY?.trim();

  if (!apiKey) {
    console.warn("[email] RESEND_API_KEY is not set — skipping send to", to);
    return false;
  }

  const from = process.env.EMAIL_FROM?.trim() || DEFAULT_FROM;

  let response: Response;
  try {
    response = await fetch(RESEND_ENDPOINT, {
      method: "POST",
      headers: {
        authorization: `Bearer ${apiKey}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ from, to, subject, html, text }),
    });
  } catch (error) {
    console.error("[email] send failed before reaching Resend:", error);
    return false;
  }

  // Resend answers 200 with an id, or a non-2xx carrying the reason. A refused
  // send — unverified domain, bad from-address, bad key — looks like a normal
  // response, so the status has to be inspected or failures report as sent.
  if (!response.ok) {
    const detail = await response.text().catch(() => "<no body>");
    console.error(`[email] Resend rejected the send to ${to} (${response.status}): ${detail}`);
    return false;
  }

  return true;
}
