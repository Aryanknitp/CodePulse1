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

function parseSender(sender) {
  const formattedSender = String(sender || "").match(
    /^\s*(.*?)\s*<([^<>]+)>\s*$/,
  );
  const email = (formattedSender ? formattedSender[2] : sender || "").trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error("EMAIL_FROM must contain a valid sender email address.");
  }

  const name = formattedSender?.[1]?.replace(/^["']|["']$/g, "").trim();
  return { name: name || "CodePulse", email };
}

function reportProviderAcceptance(provider, messageId) {
  console.info("[mailer] Email provider accepted the message.", {
    provider,
    messageId: messageId || undefined,
  });
  return { accepted: true, mode: provider, messageId };
}

async function sendMail({ to, subject, text, html }) {
  const providerErrors = [];

  // 1. Primary: Brevo HTTP API (bypasses Render SMTP port blocks)
  const brevoApiKey = env.brevoApiKey;
  if (brevoApiKey) {
    try {
      const sender = parseSender(env.smtp.from || env.smtp.user);
      const response = await fetch("https://api.brevo.com/v3/smtp/email", {
        method: "POST",
        headers: {
          accept: "application/json",
          "api-key": brevoApiKey,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          sender,
          to: [{ email: to }],
          subject,
          textContent: text,
          htmlContent: html,
        }),
        signal: AbortSignal.timeout(10000),
      });

      if (response.ok) {
        let result = {};
        try {
          result = await response.json();
        } catch {
          // A successful HTTP status still means Brevo accepted the request.
        }
        return reportProviderAcceptance("brevo-api", result?.messageId);
      }

      const providerMessage = (await response.text()).slice(0, 300);
      const failure = `Brevo returned HTTP ${response.status}: ${providerMessage}`;
      providerErrors.push(failure);
      console.warn(`[mailer] ${failure}; trying next provider.`);
    } catch (error) {
      const failure = error.code || error.message;
      providerErrors.push(`Brevo: ${failure}`);
      console.warn(
        `[mailer] Brevo request failed (${failure}); trying next provider.`,
      );
    }
  }

  // 2. Secondary: Resend API
  if (env.resendApiKey && !env.resendFrom) {
    providerErrors.push(
      "RESEND_FROM_EMAIL is required when RESEND_API_KEY is set.",
    );
    console.warn(`[mailer] ${providerErrors[providerErrors.length - 1]}`);
  } else if (env.resendApiKey) {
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

      if (response.ok) {
        let result = {};
        try {
          result = await response.json();
        } catch {
          // A successful HTTP status still means Resend accepted the request.
        }
        return reportProviderAcceptance("resend", result?.id);
      }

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
    throw new AppError(
      503,
      providerErrors.length > 0
        ? "Email delivery is unavailable. Check the email provider configuration."
        : "Email delivery is not configured.",
      "EMAIL_DELIVERY_FAILED",
      { providers: providerErrors },
    );
  }

  let smtpResult;
  try {
    smtpResult = await transporter.sendMail({
      from: env.smtp.from || env.smtp.user,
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
      {
        providers: providerErrors,
        smtp: {
          providerCode: error.code,
          responseCode: error.responseCode,
          message: error.message,
        },
      },
    );
  }

  return reportProviderAcceptance("smtp", smtpResult.messageId);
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
