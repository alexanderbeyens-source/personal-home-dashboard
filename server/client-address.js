import { isIP } from "node:net";

/**
 * The visitor's address, only used to count requests for the rate limits.
 *
 * Render's public addresses sit behind Cloudflare, which writes `CF-Connecting-IP` itself on every
 * request and replaces what a visitor sent. The last address in `X-Forwarded-For` can be a Cloudflare
 * server that differs per request, and the first one is whatever the visitor typed. Without the
 * Cloudflare header (locally), the last forwarded address or the connection itself is used.
 */
export function clientAddress(request) {
  const visitor = request.headers["cf-connecting-ip"];
  if (typeof visitor === "string" && isIP(visitor.trim())) return visitor.trim();
  const forwarded = request.headers["x-forwarded-for"];
  const forwardedValues = Array.isArray(forwarded) ? forwarded : [forwarded];
  const address = forwardedValues
    .filter(Boolean)
    .flatMap((value) => value.split(","))
    .at(-1)
    ?.trim();
  return address || request.socket.remoteAddress || "unknown";
}
