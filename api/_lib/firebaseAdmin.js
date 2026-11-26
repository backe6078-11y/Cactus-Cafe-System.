import process from "node:process";
import { cert, getApps, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";

const ADMIN_APP_NAME = "cactus-cafe-otp-admin";
let adminApp;

function readEnvironmentValue(name) {
  const rawValue = process.env[name];
  if (typeof rawValue !== "string") return "";

  const value = rawValue.trim();
  const quote = value[0];
  if (
    (quote === "\"" || quote === "'")
    && value.endsWith(quote)
  ) {
    return value.slice(1, -1).trim();
  }

  return value;
}

function createConfigurationError(code) {
  const error = new Error("Firebase Admin configuration is invalid.");
  error.code = code;
  return error;
}

function loadLocalEnvironmentIfNeeded() {
  const requiredNames = [
    "FIREBASE_PROJECT_ID",
    "FIREBASE_CLIENT_EMAIL",
    "FIREBASE_PRIVATE_KEY",
  ];
  const missingValues = requiredNames.some(
    (name) => !readEnvironmentValue(name)
  );
  const isProduction =
    process.env.NODE_ENV === "production"
    && process.env.VERCEL_ENV !== "development";

  if (!missingValues || isProduction) return;

  for (const name of requiredNames) {
    if (!readEnvironmentValue(name)) {
      delete process.env[name];
    }
  }

  if (typeof process.loadEnvFile !== "function") {
    throw createConfigurationError("firebase/env-file-loading-unsupported");
  }

  try {
    process.loadEnvFile(".env.local");
  } catch (error) {
    if (error?.code !== "ENOENT") {
      throw createConfigurationError("firebase/env-file-load-failed");
    }
  }
}

function getAdminApp() {
  if (adminApp) return adminApp;

  loadLocalEnvironmentIfNeeded();

  const projectId = readEnvironmentValue("FIREBASE_PROJECT_ID");
  const clientEmail = readEnvironmentValue("FIREBASE_CLIENT_EMAIL");
  const configuredPrivateKey = readEnvironmentValue("FIREBASE_PRIVATE_KEY");
  const missingVariables = [
    ["FIREBASE_PROJECT_ID", projectId],
    ["FIREBASE_CLIENT_EMAIL", clientEmail],
    ["FIREBASE_PRIVATE_KEY", configuredPrivateKey],
  ]
    .filter(([, value]) => !value)
    .map(([name]) => name);

  if (missingVariables.length > 0) {
    throw createConfigurationError("firebase/admin-env-missing");
  }

  const privateKey = configuredPrivateKey
    .replace(/\\r\\n/g, "\n")
    .replace(/\\n/g, "\n")
    .replace(/\r\n?/g, "\n");

  if (
    !privateKey.includes("-----BEGIN PRIVATE KEY-----")
    || !privateKey.includes("-----END PRIVATE KEY-----")
  ) {
    throw createConfigurationError("firebase/admin-private-key-format");
  }

  const existingApp = getApps().find(
    (app) => app.name === ADMIN_APP_NAME
  );
  if (existingApp) {
    if (existingApp.options.projectId !== projectId) {
      throw createConfigurationError("firebase/admin-project-mismatch");
    }

    adminApp = existingApp;
    return adminApp;
  }

  try {
    adminApp = initializeApp(
      {
        credential: cert({ projectId, clientEmail, privateKey }),
        projectId,
      },
      ADMIN_APP_NAME
    );
  } catch {
    throw createConfigurationError("firebase/admin-initialize-failed");
  }

  return adminApp;
}

export function getAdminAuth() {
  return getAuth(getAdminApp());
}

export function getAdminDb() {
  return getFirestore(getAdminApp());
}
