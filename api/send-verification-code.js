import { createHmac, randomInt } from "node:crypto";
import { Buffer } from "node:buffer";
import process from "node:process";
import nodemailer from "nodemailer";
import { Timestamp } from "firebase-admin/firestore";

import { handleCors } from "./_lib/cors.js";
import { getAdminAuth, getAdminDb } from "./_lib/firebaseAdmin.js";

const RESEND_COOLDOWN_MS = 60 * 1000;
const SEND_WINDOW_MS = 60 * 60 * 1000;
const MAX_SENDS_PER_HOUR = 5;
const CODE_EXPIRY_MS = 10 * 60 * 1000;

function respond(res, status, body) {
  return res.status(status).json(body);
}

function logSafeFailure(label, stage, error) {
  console.error(label, {
    stage: typeof error?.stage === "string" ? error.stage : stage,
    name: typeof error?.name === "string" ? error.name : "Error",
    code: typeof error?.code === "string" ? error.code : "unknown",
  });
}

function stageError(stage, error) {
  const wrappedError = new Error(`Firebase Admin ${stage} failed.`);
  wrappedError.stage = stage;
  wrappedError.name = typeof error?.name === "string" ? error.name : "Error";
  wrappedError.code = typeof error?.code === "string"
    ? error.code
    : "unknown";
  return wrappedError;
}

async function getAuthenticatedAccount(req) {
  const authorization = req.headers.authorization || "";
  const match = authorization.trim().match(/^Bearer\s+(\S+)$/i);
  if (!match) return null;

  let adminAuth;
  try {
    adminAuth = getAdminAuth();
  } catch (error) {
    throw stageError("firebase-admin-initialize", error);
  }

  let decodedToken;
  try {
    decodedToken = await adminAuth.verifyIdToken(match[1]);
  } catch (error) {
    if (error?.code?.startsWith("auth/")) return null;
    throw stageError("verify-id-token", error);
  }

  if (
    typeof decodedToken.uid !== "string"
    || !decodedToken.uid
    || typeof decodedToken.email !== "string"
    || !decodedToken.email
  ) {
    return null;
  }

  return {
    uid: decodedToken.uid,
    email: decodedToken.email.trim().toLowerCase(),
  };
}

function getRequestBody(req) {
  if (req.body && typeof req.body === "object") return req.body;
  if (typeof req.body === "string") {
    try {
      return JSON.parse(req.body);
    } catch {
      return null;
    }
  }
  return null;
}

function hashCode(code) {
  const secret = process.env.OTP_HASH_SECRET;
  if (!secret || Buffer.byteLength(secret) < 32) {
    throw new Error("OTP_HASH_SECRET must contain at least 32 bytes.");
  }

  return createHmac("sha256", secret).update(code).digest("hex");
}

async function sendEmail(email, code) {
  const user = process.env.GMAIL_SMTP_USER;
  const pass = process.env.GMAIL_SMTP_APP_PASSWORD?.replace(/\s/g, "");
  if (!user || !pass) {
    throw new Error("Gmail SMTP credentials are not configured.");
  }

  const transporter = nodemailer.createTransport({
    host: "smtp.gmail.com",
    port: 465,
    secure: true,
    auth: { user, pass },
  });

  await transporter.sendMail({
    from: {
      name: "Cactus Café",
      address: user,
    },
    to: email,
    subject: "Your Cactus Café verification code",
    text: [
      "Hello,",
      "",
      `Your Cactus Café verification code is: ${code}`,
      "",
      "This code expires in 10 minutes. If you did not request it, you can ignore this email.",
      "",
      "Cactus Café",
    ].join("\n"),
    html: `<!doctype html>
<html lang="en">
  <body style="margin:0;background:#f4efe3;font-family:Arial,sans-serif;color:#173b2b">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="padding:32px 12px">
      <tr><td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:520px;background:#fffdf7;border:1px solid #e4d9c2;border-radius:16px">
          <tr><td style="padding:32px">
            <p style="margin:0 0 8px;color:#c64c31;font-size:12px;font-weight:bold;letter-spacing:2px">CACTUS CAFÉ</p>
            <h1 style="margin:0 0 16px;font-family:Georgia,serif;font-size:26px">Verify your email</h1>
            <p style="margin:0 0 24px;color:#536354;line-height:1.6">Use this 6-digit code to verify your Cactus Café account:</p>
            <p style="margin:0 0 24px;padding:18px;background:#f3f0df;border-radius:12px;text-align:center;font-size:32px;font-weight:bold;letter-spacing:8px">${code}</p>
            <p style="margin:0;color:#536354;line-height:1.6">This code expires in <strong>10 minutes</strong>. If you did not request it, you can safely ignore this email.</p>
          </td></tr>
        </table>
      </td></tr>
    </table>
  </body>
</html>`,
  });
}

export default async function handler(req, res) {
  const corsResponse = handleCors(req, res);
  if (corsResponse) return corsResponse;

  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return respond(res, 405, { error: "Method not allowed." });
  }

  let account;
  try {
    account = await getAuthenticatedAccount(req);
  } catch (error) {
    logSafeFailure("Email verification authentication failed:", "firebase-auth", error);
    return respond(res, 500, {
      error: "We could not confirm your account right now. Please try again.",
    });
  }

  if (!account) {
    return respond(res, 401, { error: "Please sign in again to verify your email." });
  }

  const body = getRequestBody(req);
  if (!body || Object.keys(body).length > 0) {
    return respond(res, 400, { error: "This request does not accept a body." });
  }

  const now = Date.now();
  const code = String(randomInt(100000, 1000000));
  let stage = "firebase-admin";
  let otpRef;
  let previousOtp;
  let reservationCreated = false;
  let codeHash;

  try {
    const db = getAdminDb();
    otpRef = db.collection("emailVerificationOtps").doc(account.uid);
    const userRef = db.collection("users").doc(account.uid);
    codeHash = hashCode(code);

    stage = "firestore-reservation";
    await db.runTransaction(async (transaction) => {
      const snapshot = await transaction.get(otpRef);
      const userSnapshot = await transaction.get(userRef);
      if (!userSnapshot.exists) {
        const error = new Error("Your customer profile could not be found.");
        error.status = 400;
        throw error;
      }

      const profile = userSnapshot.data();
      if (
        profile.emailOtpVerified === true
        && typeof profile.verifiedEmail === "string"
        && profile.verifiedEmail.toLowerCase() === account.email
      ) {
        const error = new Error("This email address is already verified.");
        error.status = 409;
        throw error;
      }

      const previous = snapshot.exists ? snapshot.data() : {};
      previousOtp = snapshot.exists ? previous : null;
      const previousSentAt = previous.lastSentAt?.toMillis?.() || 0;
      const cooldownMs = RESEND_COOLDOWN_MS - (now - previousSentAt);

      if (cooldownMs > 0) {
        const error = new Error("Please wait before requesting another code.");
        error.status = 429;
        error.cooldownSeconds = Math.ceil(cooldownMs / 1000);
        throw error;
      }

      const sendTimestamps = Array.isArray(previous.sendTimestamps)
        ? previous.sendTimestamps.filter(
          (sentAt) => Number.isFinite(sentAt) && sentAt > now - SEND_WINDOW_MS
        )
        : [];
      if (sendTimestamps.length >= MAX_SENDS_PER_HOUR) {
        const secondsUntilAllowed = Math.max(
          1,
          Math.ceil((sendTimestamps[0] + SEND_WINDOW_MS - now) / 1000)
        );
        const error = new Error(
          "The hourly code limit has been reached. Please try again later."
        );
        error.status = 429;
        error.cooldownSeconds = secondsUntilAllowed;
        throw error;
      }

      transaction.set(otpRef, {
        email: account.email,
        codeHash,
        expiresAt: Timestamp.fromMillis(now + CODE_EXPIRY_MS),
        attemptsLeft: 5,
        lastSentAt: Timestamp.fromMillis(now),
        sendTimestamps: [...sendTimestamps, now],
      });
    });

    reservationCreated = true;
    stage = "gmail-smtp-send";
    await sendEmail(account.email, code);
    return respond(res, 200, {
      message: `A verification code was sent to ${account.email}.`,
      expiresInSeconds: CODE_EXPIRY_MS / 1000,
      cooldownSeconds: RESEND_COOLDOWN_MS / 1000,
    });
  } catch (error) {
    if (reservationCreated && otpRef && codeHash) {
      try {
        const db = getAdminDb();
        await db.runTransaction(async (transaction) => {
          const currentSnapshot = await transaction.get(otpRef);
          if (
            !currentSnapshot.exists
            || currentSnapshot.data().codeHash !== codeHash
          ) {
            return;
          }

          if (previousOtp) {
            transaction.set(otpRef, previousOtp);
          } else {
            transaction.delete(otpRef);
          }
        });
      } catch (rollbackError) {
        logSafeFailure(
          "Email verification reservation rollback failed:",
          "firestore-rollback",
          rollbackError
        );
      }
    }

    if (error.status) {
      return respond(res, error.status, {
        error: error.message,
        cooldownSeconds: error.cooldownSeconds,
      });
    }

    logSafeFailure("Email verification code could not be sent:", stage, error);
    return respond(res, 500, {
      error: "We could not send your verification code. Please try again later.",
    });
  }
}
