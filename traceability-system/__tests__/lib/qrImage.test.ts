import { qrSvgDataUrl } from "@/lib/qrImage";

it("makes an SVG QR code as a data URL", async () => {
  const url = await qrSvgDataUrl("https://fruit.example.com/trace/abc");
  expect(url.startsWith("data:image/svg+xml;charset=utf-8,")).toBe(true);
  const svg = decodeURIComponent(url.split(",")[1]);
  expect(svg).toMatch(/^<svg[\s\S]*<\/svg>\s*$/);
});

it("gives different codes for different items", async () => {
  expect(await qrSvgDataUrl("https://x/trace/a")).not.toBe(await qrSvgDataUrl("https://x/trace/b"));
});
