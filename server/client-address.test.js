import { describe, expect, it } from "vitest";
import { clientAddress } from "./client-address.js";

const from = (headers, remoteAddress = "10.0.0.1") => clientAddress({ headers, socket: { remoteAddress } });

describe("clientAddress", () => {
  it("uses the address Cloudflare filled in, whatever the forwarded list says", () => {
    expect(from({ "cf-connecting-ip": "198.51.100.7", "x-forwarded-for": "203.0.113.1, 172.68.0.1" })).toBe("198.51.100.7");
    expect(from({ "cf-connecting-ip": "2001:db8::7" })).toBe("2001:db8::7");
  });

  it("falls back to the last forwarded address, then the connection", () => {
    expect(from({ "x-forwarded-for": "203.0.113.1, 198.51.100.9" })).toBe("198.51.100.9");
    expect(from({ "cf-connecting-ip": "geen adres", "x-forwarded-for": "198.51.100.9" })).toBe("198.51.100.9");
    expect(from({})).toBe("10.0.0.1");
    expect(clientAddress({ headers: {}, socket: {} })).toBe("unknown");
  });
});
