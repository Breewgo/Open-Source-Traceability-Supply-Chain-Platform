import { webcrypto } from "crypto";
import { newId } from "@/lib/uuid";

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe("newId", () => {
  it("uses crypto.randomUUID when the page is a secure context", () => {
    expect(newId({ randomUUID: () => "from-randomUUID", getRandomValues: (a: Uint8Array) => a } as never)).toBe("from-randomUUID");
  });

  it("builds a valid v4 UUID from getRandomValues on plain http", () => {
    const insecure = { getRandomValues: <T extends ArrayBufferView>(a: T) => webcrypto.getRandomValues(a as never) as T };
    const ids = new Set(Array.from({ length: 200 }, () => newId(insecure)));
    expect(ids.size).toBe(200);
    for (const id of ids) expect(id).toMatch(UUID_V4);
  });
});
