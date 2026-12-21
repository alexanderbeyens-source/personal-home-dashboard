// Who may use what (v2, fase 3; docs/recepten.md §17). The owner signs in with GitHub and may use
// everything. A second user signs in with Google and only gets the tab Recepten: every other API
// route answers 403 on the server, not just in the menu. Everything not listed is refused.

export const ROLES = ["eigenaar", "recepten"];
export const OWNER_SESSION_SECONDS = 30 * 24 * 60 * 60;
export const RECIPES_SESSION_SECONDS = 30 * 24 * 60 * 60;

const EMAIL = /^[^\s@,]{1,64}@[^\s@,]{1,190}\.[a-z]{2,}$/;

/** "a@gmail.com, B@gmail.com" → ["a@gmail.com", "b@gmail.com"]; null when anything is malformed. */
export function parseAllowedEmails(value) {
  if (typeof value !== "string" || !value.trim()) return null;
  const emails = value.split(",").map((email) => email.trim().toLowerCase()).filter(Boolean);
  if (!emails.length || emails.length > 10 || emails.some((email) => !EMAIL.test(email))) return null;
  return [...new Set(emails)];
}

/** Google is optional: on only when the client and a valid list of addresses are configured. */
export function googleConfigFromEnv(env) {
  const clientId = env.AUTH_GOOGLE_ID?.trim();
  const clientSecret = env.AUTH_GOOGLE_SECRET?.trim();
  const emails = parseAllowedEmails(env.ALLOWED_GOOGLE_EMAILS);
  if (!clientId && !clientSecret && !env.ALLOWED_GOOGLE_EMAILS?.trim()) return { enabled: false, invalid: false };
  if (!clientId || !clientSecret || !emails) return { enabled: false, invalid: true };
  return { enabled: true, invalid: false, clientId, clientSecret, emails };
}

/** Sign-in: GitHub only for the owner's id, Google only for a verified address on the list. */
export function allowSignIn({ provider, profile, ownerGithubId, googleEmails }) {
  if (provider === "github") return String(profile?.id ?? "") === ownerGithubId;
  if (provider === "google") {
    const email = typeof profile?.email === "string" ? profile.email.trim().toLowerCase() : "";
    return profile?.email_verified === true && Boolean(email) && (googleEmails ?? []).includes(email);
  }
  return false;
}

/**
 * The minimal session token: who (the owner's GitHub id, or the Google address, which only lives
 * in the encrypted cookie) and until when. geldigTot is renewed on every session check, so both
 * the owner and the second user keep a sliding 30 days.
 */
export function minimalToken({ token, account, profile, nowSeconds }) {
  const next = { ...token };
  delete next.sub;
  delete next.name;
  delete next.email;
  delete next.picture;
  if (account?.provider === "github" && profile?.id !== undefined) {
    next.githubUserId = String(profile.id);
    delete next.googleEmail;
  } else if (account?.provider === "google" && typeof profile?.email === "string") {
    next.googleEmail = profile.email.trim().toLowerCase();
    delete next.githubUserId;
  }
  const seconds = next.googleEmail ? RECIPES_SESSION_SECONDS : OWNER_SESSION_SECONDS;
  next.geldigTot = nowSeconds + seconds;
  return next;
}

/**
 * The user behind a decoded token, checked again against the settings on every request: removing
 * an address from ALLOWED_GOOGLE_EMAILS ends that access at once. A token from before this change
 * (no geldigTot) relies on the expiry of its cookie (at most 30 days).
 */
export function userFromToken(token, { ownerGithubId, googleEmails, nowSeconds }) {
  if (!token || typeof token !== "object") return null;
  if (typeof token.geldigTot === "number" && token.geldigTot < nowSeconds) return null;
  if (token.githubUserId !== undefined) {
    return String(token.githubUserId) === ownerGithubId ? { id: "eigenaar", rol: "eigenaar" } : null;
  }
  if (typeof token.googleEmail === "string" && (googleEmails ?? []).includes(token.googleEmail)) {
    // A Google session never lives longer than 30 days, whatever the cookie says.
    if (typeof token.geldigTot !== "number" || token.geldigTot > nowSeconds + RECIPES_SESSION_SECONDS) return null;
    return { id: "recepten", rol: "recepten" };
  }
  return null;
}

/** What the browser gets: the role, never an address or account id. */
export const sessionUser = (user) => (user ? { id: user.id, rol: user.rol } : null);

/** Whether a role may use an API route. The owner may use everything; anything unknown is refused. */
export function mayUse(rol, method, pathname) {
  if (rol === "eigenaar") return true;
  if (rol !== "recepten") return false;
  if (pathname === "/api/recepten/ai/limiet") return false;
  if (pathname === "/api/recepten" || pathname.startsWith("/api/recepten/")) return method === "GET" || method === "POST";
  if (pathname.startsWith("/api/voeding/")) return method === "GET";
  return false;
}

/** Who did something, stored in `door` of the week and the shopping list (not shown). */
export const doorOf = (user) => (user?.rol === "recepten" ? "partner" : user ? "eigenaar" : null);
