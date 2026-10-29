import { parseItemId } from "@/lib/qr";

const ID = "00000000-0000-0000-0000-0000000b1001";

describe("parseItemId", () => {
  it.each([
    [`https://fruit.example.com/trace/${ID}`],
    [`http://192.168.1.20:3000/trace/${ID}/`],
    [`https://fruit.example.com/trace/${ID}?utm_source=label`],
    [`  ${ID}  `],
    [ID.toUpperCase()],
  ])("reads the item id from %s", (text) => {
    expect(parseItemId(text)).toBe(ID);
  });

  it.each([
    [""],
    [null],
    ["hello"],
    [`${ID}x`],
    [`https://fruit.example.com/items/${ID}`],
    [`https://fruit.example.com/trace/${ID}/extra`],
    ["https://fruit.example.com/trace/not-a-uuid"],
  ])("rejects %p", (text) => {
    expect(parseItemId(text)).toBeNull();
  });
});
