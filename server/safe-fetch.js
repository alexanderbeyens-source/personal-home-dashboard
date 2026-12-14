import { lookup as dnsLookup } from "node:dns";
import http from "node:http";
import https from "node:https";
import { BlockList, isIP } from "node:net";
import { createBrotliDecompress, createGunzip, createInflate } from "node:zlib";

// Fetching a link the owner pastes (recipe import) means the server fetches a URL it does not
// know in advance. Without care that is a way into the server's own network (SSRF): this module
// only connects to public internet addresses. The check runs on the address the connection
// really uses (custom DNS lookup), on every redirect, and IP literals are checked directly.
// Only http(s) on the default ports, no credentials in the URL, limited size and time.

const BLOCKED = new BlockList();
for (const [network, prefix] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16],
  ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.88.99.0", 24], ["192.168.0.0", 16],
  ["198.18.0.0", 15], ["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 4], ["240.0.0.0", 4],
]) BLOCKED.addSubnet(network, prefix, "ipv4");
for (const [network, prefix] of [
  ["::", 128], ["::1", 128], ["64:ff9b::", 96], ["64:ff9b:1::", 48], ["100::", 64],
  ["2001::", 23], ["2001:db8::", 32], ["2002::", 16], ["fc00::", 7], ["fe80::", 10], ["ff00::", 8],
]) BLOCKED.addSubnet(network, prefix, "ipv6");

/** True for an address on the public internet; false for private, local and reserved ranges. */
export function isPublicAddress(address) {
  const family = isIP(address);
  if (family === 4) return !BLOCKED.check(address, "ipv4");
  if (family === 6) {
    // IPv4-mapped (::ffff:10.0.0.1) is judged by its IPv4 address.
    // URL parsing writes it in hex (::ffff:a00:1), DNS in dotted form.
    const mapped = /^(?:0{0,4}:){0,5}:?ffff:(?:(\d+\.\d+\.\d+\.\d+)|([0-9a-f]{1,4}):([0-9a-f]{1,4}))$/i.exec(address);
    if (mapped) {
      const ipv4 = mapped[1] ?? [mapped[2], mapped[3]].flatMap((part) => { const value = parseInt(part, 16); return [value >> 8, value & 255]; }).join(".");
      return !BLOCKED.check(ipv4, "ipv4");
    }
    return !BLOCKED.check(address, "ipv6");
  }
  return false;
}

export function linkError(message, extra = {}) {
  const error = new Error(message);
  error.status = 400;
  Object.assign(error, extra);
  return error;
}

// kind follows server/fetch-errors.js, so a failure is logged as a fixed classification.
function fetchError(kind, code = null) {
  const error = new Error("De link kon niet opgehaald worden.");
  error.status = 502;
  error.kind = kind;
  if (code) error.cause = { code };
  return error;
}

/** Parses a pasted link; only plain http(s) links to a host name or public address. */
export function parsePublicUrl(raw) {
  let url;
  try {
    url = new URL(String(raw ?? "").trim());
  } catch {
    throw linkError("Dit is geen geldige link.");
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") throw linkError("De link moet met http:// of https:// beginnen.");
  if (url.username || url.password) throw linkError("Links met een gebruikersnaam of wachtwoord worden niet opgehaald.");
  if (url.port && url.port !== (url.protocol === "https:" ? "443" : "80")) throw linkError("Links met een afwijkende poort worden niet opgehaald.");
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (isIP(host) ? !isPublicAddress(host) : !host.includes(".") || /\.(local|localhost|internal|lan|home|arpa)$/i.test(host)) {
    throw linkError("Deze link wijst niet naar een publieke website.");
  }
  url.hash = "";
  return url;
}

function guardedLookup(hostname, options, callback) {
  dnsLookup(hostname, { ...options, all: true }, (error, addresses) => {
    if (error) return callback(error);
    if (!addresses.length || addresses.some((entry) => !isPublicAddress(entry.address))) {
      const blocked = new Error("Blocked address.");
      blocked.code = "EBLOCKED";
      return callback(blocked);
    }
    if (options?.all) return callback(null, addresses);
    return callback(null, addresses[0].address, addresses[0].family);
  });
}

function decoded(response) {
  const encoding = String(response.headers["content-encoding"] ?? "").toLowerCase().trim();
  if (encoding === "gzip" || encoding === "x-gzip") return response.pipe(createGunzip());
  if (encoding === "deflate") return response.pipe(createInflate());
  if (encoding === "br") return response.pipe(createBrotliDecompress());
  return response;
}

function requestOnce(url, { accept, maxBytes, timeoutMs }) {
  return new Promise((resolve, reject) => {
    const client = url.protocol === "https:" ? https : http;
    const request = client.request(url, {
      method: "GET",
      lookup: guardedLookup,
      timeout: timeoutMs,
      headers: {
        accept,
        "accept-encoding": "gzip, deflate, br",
        "accept-language": "nl-BE,nl;q=0.9,en;q=0.7",
        "user-agent": "Mozilla/5.0 (compatible; NorthstarHomeDashboard/0.1; recipe import for one user)",
      },
    });
    const timer = setTimeout(() => request.destroy(fetchError("timeout")), timeoutMs);
    const finish = (fn, value) => {
      clearTimeout(timer);
      fn(value);
    };
    request.on("timeout", () => request.destroy(fetchError("timeout")));
    request.on("error", (error) => finish(reject, error.status ? error : fetchError("network", typeof error.code === "string" ? error.code : null)));
    request.on("response", (response) => {
      const { statusCode = 0, headers } = response;
      if (statusCode >= 300 && statusCode < 400 && headers.location) {
        response.resume();
        return finish(resolve, { status: statusCode, location: headers.location, headers, body: null });
      }
      const declared = Number(headers["content-length"]);
      if (Number.isFinite(declared) && declared > maxBytes && !headers["content-encoding"]) {
        response.destroy();
        return finish(reject, fetchError("size"));
      }
      const stream = decoded(response);
      const chunks = [];
      let total = 0;
      stream.on("data", (chunk) => {
        total += chunk.length;
        if (total > maxBytes) {
          stream.destroy();
          response.destroy();
          finish(reject, fetchError("size"));
          return;
        }
        chunks.push(chunk);
      });
      stream.on("error", () => finish(reject, fetchError("invalid-response")));
      stream.on("end", () => finish(resolve, { status: statusCode, location: null, headers, body: Buffer.concat(chunks, total) }));
    });
    request.end();
  });
}

/**
 * GETs a public URL with at most 4 redirects; returns { url, status, contentType, body }.
 * Every hop is checked again. Failures carry a fixed kind and never the URL (it is the owner's
 * input and must not end up in logs).
 */
export async function safeFetch(raw, { accept = "*/*", maxBytes = 3 * 1024 * 1024, timeoutMs = 12000 } = {}) {
  let url = raw instanceof URL ? raw : parsePublicUrl(raw);
  for (let hop = 0; hop <= 4; hop += 1) {
    const result = await requestOnce(url, { accept, maxBytes, timeoutMs });
    if (!result.location) {
      return { url: url.toString(), status: result.status, contentType: String(result.headers["content-type"] ?? "").toLowerCase(), body: result.body };
    }
    if (hop === 4) throw fetchError("invalid-response");
    try {
      url = parsePublicUrl(new URL(result.location, url).toString());
    } catch {
      throw fetchError("network", "EBLOCKED");
    }
  }
  throw fetchError("invalid-response");
}
