import { env } from "../config/env.js";
import { AppError } from "../utils/errors.js";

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
  if (!env.brevoApiKey) {
    throw new AppError(
      503,
      "Brevo email is not configured. Set BREVO_API_KEY in the backend environment.",
      "EMAIL_DELIVERY_FAILED",
      { provider: "brevo", reason: "missing_api_key" },
    );
  }

  let sender;
  try {
    sender = parseSender(env.emailFrom);
  } catch {
    throw new AppError(
      503,
      "Brevo email is not configured correctly. Set EMAIL_FROM to a valid sender verified in Brevo.",
      "EMAIL_DELIVERY_FAILED",
      {
        provider: "brevo",
        reason: "invalid_sender",
      },
    );
  }

  let response;
  try {
    response = await fetch("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      headers: {
        accept: "application/json",
        "api-key": env.brevoApiKey,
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
  } catch (error) {
    console.error("[mailer] Brevo API request failed.", {
      code: error.code,
      message: error.message,
    });
    throw new AppError(
      503,
      "Could not connect to Brevo. Check the Render service logs and try again.",
      "EMAIL_DELIVERY_FAILED",
      { provider: "brevo", reason: error.code || "request_failed" },
    );
  }

  if (!response.ok) {
    const providerMessage = (await response.text()).slice(0, 300);
    console.error("[mailer] Brevo rejected the email request.", {
      status: response.status,
      response: providerMessage,
    });
    throw new AppError(
      503,
      response.status === 401
        ? "Brevo rejected BREVO_API_KEY. Replace it with a valid active Brevo API key in Render."
        : "Brevo rejected the email request. Check the sender and Brevo account configuration.",
      "EMAIL_DELIVERY_FAILED",
      { provider: "brevo", status: response.status },
    );
  }

  let result = {};
  try {
    result = await response.json();
  } catch {
    // Brevo's successful HTTP status confirms it accepted the request.
  }
  return reportProviderAcceptance("brevo-api", result?.messageId);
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
