export const normalizeEmailAddress = (email) => (
  typeof email === "string" ? email.trim().toLowerCase() : ""
);
