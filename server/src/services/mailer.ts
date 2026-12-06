import logger from "../config/logger.js";
import nodemailer from "nodemailer";

/** SMTP is selected explicitly; existing Brevo installations retain their transport. */
async function sendSmtpEmail(params: SendEmailParams): Promise<boolean> {
  const user = process.env.SMTP_USER;
  const pass = process.env.SMTP_PASS;
  if (!user || !pass || !process.env.SMTP_HOST) {
    logger.error('[Mailer] SMTP configuration is incomplete');
    return false;
  }
  const port = Number(process.env.SMTP_PORT || 465);
  const transport = nodemailer.createTransport({
    host: process.env.SMTP_HOST, port, secure: port === 465,
    requireTLS: port !== 465, auth: { user, pass },
    connectionTimeout: 15000, greetingTimeout: 15000, socketTimeout: 30000,
  });
  try {
    const result = await transport.sendMail({
      from: { name: process.env.EMAIL_FROM_NAME || 'Searchcraft', address: process.env.EMAIL_FROM || user },
      to: params.to, subject: params.subject, html: params.html,
      text: params.text ?? stripHtml(params.html),
    });
    const accepted = result.accepted?.length > 0 && !result.rejected?.length;
    logger.info(`[Mailer] SMTP ${accepted ? 'accepted' : 'rejected'} message ${result.messageId}`);
    return accepted;
  } catch (error) {
    // Never log SMTP credentials or the complete transport/error object.
    logger.error(`[Mailer] SMTP send failed: ${(error as { code?: string }).code || 'unknown'}`);
    return false;
  } finally { transport.close(); }
}

const BREVO_API_URL = "https://api.brevo.com/v3/smtp/email";
const TAG = "[Mailer]";

export interface SendEmailParams {
  to: string;
  subject: string;
  html: string;
  text?: string;
}

/**
 * Low-level email send via Brevo. Returns true on success.
 * If BREVO_API_KEY is missing, logs a warning and no-ops (other channels unaffected).
 */
export async function sendEmail(params: SendEmailParams): Promise<boolean> {
  if (process.env.EMAIL_TRANSPORT === 'smtp') return sendSmtpEmail(params);
  const apiKey = process.env.BREVO_API_KEY;
  const from = process.env.EMAIL_FROM ?? "noreply@searchcraftdigital.com";
  const fromName = process.env.EMAIL_FROM_NAME ?? "Searchcraft";

  if (!apiKey) {
    logger.warn(`${TAG} BREVO_API_KEY not configured — skipping email to ${params.to}`);
    return false;
  }

  logger.info(
    `${TAG} → sending "${params.subject}" to ${params.to} as "${fromName}" <${from}> (apiKey ${apiKey.slice(0, 10)}…, len=${apiKey.length})`,
  );

  try {
    const res = await fetch(BREVO_API_URL, {
      method: "POST",
      headers: {
        "api-key": apiKey,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({
        sender: { name: fromName, email: from },
        to: [{ email: params.to }],
        subject: params.subject,
        textContent: params.text ?? stripHtml(params.html),
        htmlContent: params.html,
      }),
    });

    if (!res.ok) {
      // Capture the raw body so the exact Brevo reason is always visible
      // (most common: sender email/domain not verified, or invalid api-key).
      const body = await res.text().catch(() => "");
      logger.error(
        `${TAG} Brevo REJECTED email to ${params.to} — HTTP ${res.status} ${res.statusText} :: ${body}`,
      );
      if (res.status === 400 && /sender/i.test(body)) {
        logger.error(
          `${TAG} HINT: the sender <${from}> is not a verified sender in this Brevo account. ` +
            `Verify it (or the domain) at Brevo → Senders, or set EMAIL_FROM to an already-verified address.`,
        );
      }
      return false;
    }

    const ok = (await res.json().catch(() => ({}))) as { messageId?: string };
    logger.info(`${TAG} Brevo ACCEPTED email to ${params.to} (messageId=${ok.messageId ?? "n/a"})`);
    return true;
  } catch (err) {
    logger.error(`${TAG} Network/error sending to ${params.to}: ${(err as Error).message}`);
    return false;
  }
}

function stripHtml(html: string): string {
  return html.replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim();
}

/** Legacy helper used by existing auth flow — routes through notify().
 *  Returns true when the email channel was actually delivered. */
export async function sendOtpEmail(email: string, code: string): Promise<boolean> {
  const { notify } = await import("./notificationService.js");
  const delivered = await notify({
    userId: null,
    overrideEmail: email,
    event: "auth.otp",
    data: { code },
  });
  return delivered.includes("email");
}
