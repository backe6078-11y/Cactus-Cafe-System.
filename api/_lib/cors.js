import process from "node:process";

const LOCAL_DEVELOPMENT_ORIGINS = new Set([
  "http://localhost:5173",
  "http://127.0.0.1:5173",
]);
const REQUIRED_ORIGINS = new Set([
  "https://cactus-cafev1.web.app",
]);

function parseOrigin(value) {
  try {
    const url = new URL(value.trim());
    if (
      !["http:", "https:"].includes(url.protocol)
      || url.pathname !== "/"
      || url.search
      || url.hash
    ) {
      return null;
    }

    return url.origin;
  } catch {
    return null;
  }
}

function isAllowedOrigin(origin) {
  const parsedOrigin = parseOrigin(origin);
  if (!parsedOrigin) return false;

  const configuredOrigins = (process.env.ALLOWED_ORIGINS || "")
    .split(",")
    .map(parseOrigin)
    .filter(Boolean);
  if (
    configuredOrigins.includes(parsedOrigin)
    || REQUIRED_ORIGINS.has(parsedOrigin)
    || LOCAL_DEVELOPMENT_ORIGINS.has(parsedOrigin)
  ) {
    return true;
  }

  return false;
}

export function handleCors(req, res) {
  const origin = req.headers.origin;
  res.setHeader("Vary", "Origin");

  if (origin && !isAllowedOrigin(origin)) {
    return res.status(403).json({ error: "Origin not allowed." });
  }

  if (origin) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type");
    res.setHeader("Access-Control-Max-Age", "600");
  }

  if (req.method === "OPTIONS") {
    if (!origin) {
      return res.status(403).json({ error: "Origin not allowed." });
    }
    return res.status(204).end();
  }

  return null;
}
