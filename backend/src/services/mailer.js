import nodemailer from "nodemailer";
import { env } from "../config/env.js";
import { AppError } from "../utils/errors.js";

let transporter = null;
if (env.smtp.host && env.smtp.user && env.smtp.pass) {
  transporter = nodemailer.createTransport({
    host: env.smtp.host,
    port: Number(env.smtp.port) || 2525,
    secure: Boolean(env.smtp.secure),
    auth: { user: env.smtp.user, pass: env.smtp.pass },
    dnsTimeout: 10000,
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 15000,
  });
}

async function sendMail({ to, subject, text, html }) {
  const providerErrors = [];

  // 1. Primary: Brevo HTTP API (bypasses Render SMTP port blocks)
  const brevoApiKey = env.brevoApiKey || process.env.BREVO_API_KEY;
  if (brevoApiKey) {
    try {
      const response = await fetch("https://brevo.com", {
        method: "POST",
        headers: {
          accept: "application/json",
          "api-key": brevoApiKey,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          sender: {
            name: "CodePulse",
            email: env.smtp.from || process.env.EMAIL_FROM || "aryankrbjunitp@gmail.com",
          },
          to: [{ email: to }],
          subject,
          textContent: text,
          htmlContent: html,
        }),
        signal: AbortSignal.timeout(10000),
      });

      if (response.ok) return { delivered: true, mode: "brevo-api" };

      const providerMessage = (await response.text()).slice(0, 300);
      const failure = `Brevo returned HTTP ${response.status}: ${providerMessage}`;
      providerErrors.push(failure);
      console.warn(`[mailer] ${failure}; trying next provider.`);
    } catch (error) {
      const failure = error.code || error.message;
      providerErrors.push(`Brevo: ${failure}`);
      console.warn(`[mailer] Brevo request failed (${failure}); trying next provider.`);
    }
  }

  // 2. Secondary: Resend API
  if (env.resendApiKey) {
    try {
      const response = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${env.resendApiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from: env.resendFrom,
          to: [to],
          subject,
          text,
          html,
        }),
        signal: AbortSignal.timeout(10000),
      });

      if (response.ok) return { delivered: true, mode: "resend" };

      const providerMessage = (await response.text()).slice(0, 300);
      const failure = `Resend returned HTTP ${response.status}: ${providerMessage}`;
      providerErrors.push(failure);
      console.warn(`[mailer] ${failure}; trying SMTP fallback.`);
    } catch (error) {
      const failure = error.code || error.message;
      providerErrors.push(`Resend: ${failure}`);
      console.warn(
        `[mailer] Resend request failed (${failure}); trying SMTP fallback.`,
      );
    }
  }

  // 3. Fallback: Nodemailer SMTP Transporter
  if (!transporter) {
    if (env.nodeEnv === "production") {
      throw new AppError(
        503,
        providerErrors.length > 0
          ? "Email delivery is unavailable. Check BREVO_API_KEY, RESEND_API_KEY, or SMTP settings."
          : "Email delivery is not configured.",
        "EMAIL_DELIVERY_FAILED",
        { providers: providerErrors },
      );
    }
    console.warn(
      `[mailer] No email provider configured. Would send "${subject}" to ${to}.`,
    );
    return { delivered: false, mode: "development" };
  }

  try {
    await transporter.sendMail({
      from: env.smtp.from,
      to,
      subject,
      text,
      html,
    });
  } catch (error) {
    const isAuthError = error.code === "EAUTH" || error.responseCode === 535;
    throw new AppError(
      503,
      isAuthError
        ? "SMTP authentication failed. Check SMTP_USER and SMTP_PASS."
        : "Email delivery failed. Check the SMTP configuration.",
      "EMAIL_DELIVERY_FAILED",
      { providerCode: error.code, responseCode: error.responseCode, message: error.message },
    );
  }

  return { delivered: true, mode: "smtp" };
}

export async function sendEmailOtp(email, otp) {
  return sendMail({
    to: email,
    subject: "Your CodePulse verification code",
    text: `Your CodePulse verification code is ${otp}. It expires in ${env.emailOtpTtlMinutes} minutes.`,
    html: `<p>Your CodePulse verification code is <strong>${otp}</strong>.</p><p>It expires in ${env.emailOtpTtlMinutes} minutes.</p>`,
  });
}

// sendResetPassword Service
export async function sendPasswordReset(email, token) {
  const url = `${env.passwordResetUrl}?token=${encodeURIComponent(token)}`;
  return sendMail({
    to: email,
    subject: "Reset your CodePulse password",
    text: `Reset your password: ${url}`,
    html: `<p>Reset your password: <a href="${url}">${url}</a></p>`,
  });
}
