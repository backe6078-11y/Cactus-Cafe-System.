import { createHmac, timingSafeEqual } from "node:crypto";
import { Buffer } from "node:buffer";
import process from "node:process";
import { FieldValue } from "firebase-admin/firestore";

import { handleCors } from "./_lib/cors.js";
import { getAdminAuth, getAdminDb } from "./_lib/firebaseAdmin.js";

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

function stageError(stage, error) {
  const wrappedError = new Error(`Firebase Admin ${stage} failed.`);
  wrappedError.stage = stage;
  wrappedError.name = typeof error?.name === "string" ? error.name : "Error";
  wrappedError.code = typeof error?.code === "string"
    ? error.code
    : "unknown";
  return wrappedError;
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
    logSafeFailure(
      "Email verification authentication failed:",
      "firebase-auth",
      error
    );
    return respond(res, 500, {
      error: "We could not confirm your account right now. Please try again.",
    });
  }

  if (!account) {
    return respond(res, 401, { error: "Please sign in again to verify your email." });
  }

  const body = getRequestBody(req);
  if (
    !body
    || Object.keys(body).some((key) => key !== "code")
    || typeof body.code !== "string"
    || !/^\d{6}$/.test(body.code)
  ) {
    return respond(res, 400, { error: "Enter the 6-digit verification code." });
  }

  try {
    const db = getAdminDb();
    const otpRef = db.collection("emailVerificationOtps").doc(account.uid);
    const userRef = db.collection("users").doc(account.uid);
    const submittedHash = hashCode(body.code);

    const result = await db.runTransaction(async (transaction) => {
      const otpSnapshot = await transaction.get(otpRef);
      if (!otpSnapshot.exists) {
        return { status: 400, body: { error: "No active code was found. Request a new code." } };
      }

      const otp = otpSnapshot.data();
      if (otp.email !== account.email) {
        return { status: 400, body: { error: "Your email changed. Request a new code." } };
      }

      if (!otp.expiresAt || otp.expiresAt.toMillis() <= Date.now()) {
        return { status: 400, body: { error: "That code has expired. Request a new one." } };
      }

      if (!Number.isInteger(otp.attemptsLeft) || otp.attemptsLeft <= 0) {
        return { status: 429, body: { error: "No attempts remain. Request a new code." } };
      }

      const savedHash = typeof otp.codeHash === "string"
        && /^[a-f0-9]{64}$/.test(otp.codeHash)
        ? Buffer.from(otp.codeHash, "hex")
        : Buffer.alloc(0);
      const suppliedHash = Buffer.from(submittedHash, "hex");
      const matches = savedHash.length === suppliedHash.length
        && timingSafeEqual(savedHash, suppliedHash);

      if (!matches) {
        const attemptsLeft = otp.attemptsLeft - 1;
        if (attemptsLeft === 0) {
          transaction.update(otpRef, { attemptsLeft });
          return {
            status: 400,
            body: {
              error: "That code is incorrect. No attempts remain; request a new code.",
              attemptsLeft,
            },
          };
        }

        transaction.update(otpRef, { attemptsLeft });
        return {
          status: 400,
          body: {
            error: "That code is incorrect. Please try again.",
            attemptsLeft,
          },
        };
      }

      const userSnapshot = await transaction.get(userRef);
      if (!userSnapshot.exists) {
        throw new Error("The authenticated user's profile does not exist.");
      }

      transaction.delete(otpRef);
      transaction.update(userRef, {
        emailOtpVerified: true,
        emailOtpVerifiedAt: FieldValue.serverTimestamp(),
        verifiedEmail: account.email,
      });
      return {
        status: 200,
        body: { message: "Your email has been verified." },
      };
    });

    return respond(res, result.status, result.body);
  } catch (error) {
    logSafeFailure(
      "Email verification could not be completed:",
      "firestore-verification",
      error
    );
    return respond(res, 500, {
      error: "We could not verify your code right now. Please try again.",
    });
  }
}
