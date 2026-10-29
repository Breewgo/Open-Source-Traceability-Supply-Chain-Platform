// Random v4 UUID for records created on the device.
// crypto.randomUUID() only exists in secure contexts (HTTPS or localhost), so a phone
// opening the dev server at http://<laptop-ip>:3000 doesn't have it. getRandomValues
// works everywhere, so fall back to building the UUID from it.
type CryptoLike = Pick<Crypto, "getRandomValues"> & { randomUUID?: () => string };

export function newId(cryptoImpl: CryptoLike = globalThis.crypto): string {
  if (typeof cryptoImpl.randomUUID === "function") return cryptoImpl.randomUUID();
  const b = cryptoImpl.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40; // version 4
  b[8] = (b[8] & 0x3f) | 0x80; // RFC 4122 variant
  const h = Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
