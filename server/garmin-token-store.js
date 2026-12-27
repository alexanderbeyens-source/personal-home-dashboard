// Keeps Garmin's 24-hour token in the private data repository, so a restart does not cost a new one
// (Garmin allows only a few a day). Encrypted with a key derived from GARMIN_API_KEY: without that
// key the file is useless, and after replacing the key the old token is simply ignored.
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";
import { upstreamError } from "./fetch-errors.js";

export const TOKEN_STORE_PATH = "garmin/token.json";
const CIPHER = "aes-256-gcm";

export function createGarminTokenStore({ apiKey, github }) {
  const key = Buffer.from(hkdfSync("sha256", apiKey, "northstar", "garmin-token-v1", 32));
  let sha = null;

  function encrypt(value) {
    const iv = randomBytes(12);
    const cipher = createCipheriv(CIPHER, key, iv, { authTagLength: 16 });
    const data = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
    return `${JSON.stringify({ versie: 1, iv: iv.toString("base64"), tag: cipher.getAuthTag().toString("base64"), data: data.toString("base64") }, null, 2)}\n`;
  }

  // Another key or a damaged file: the same as no token.
  function decrypt(text) {
    try {
      const { iv, tag, data } = JSON.parse(text);
      const decipher = createDecipheriv(CIPHER, key, Buffer.from(iv, "base64"), { authTagLength: 16 });
      decipher.setAuthTag(Buffer.from(tag, "base64"));
      return Buffer.concat([decipher.update(Buffer.from(data, "base64")), decipher.final()]).toString("utf8");
    } catch {
      return null;
    }
  }

  async function load() {
    const { status, json } = await github("GET");
    if (status === 404) {
      sha = null;
      return null;
    }
    if (status !== 200 || typeof json?.sha !== "string") throw upstreamError("GitHub returned an error status.", { status });
    sha = json.sha;
    return decrypt(Buffer.from(json.content ?? "", "base64").toString("utf8"));
  }

  async function save(value) {
    for (let attempt = 1; ; attempt += 1) {
      const { status, json } = await github("PUT", {
        message: "Garmin-token vernieuwd via Northstar (versleuteld)",
        content: Buffer.from(encrypt(value)).toString("base64"),
        ...(sha ? { sha } : {}),
      });
      if (status === 200 || status === 201) {
        sha = json?.content?.sha ?? null;
        return;
      }
      if (attempt === 2 || (status !== 409 && status !== 422)) throw upstreamError("GitHub returned an error status.", { status });
      await load();
    }
  }

  return { load, save };
}
