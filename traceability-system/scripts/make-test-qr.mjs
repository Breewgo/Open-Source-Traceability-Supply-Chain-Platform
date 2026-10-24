// Writes a printable QR code for the seeded test bin (see supabase/seed.sql).
//   npm run qr -- https://your-app.example.com
// Use the URL phones will reach the app at (your deployment, or your laptop's
// LAN address when testing locally).
import QRCode from "qrcode";

const TEST_BIN_ID = "00000000-0000-0000-0000-0000000b1001";
const [baseUrl, itemId = TEST_BIN_ID] = process.argv.slice(2);

if (!baseUrl || !/^https?:\/\//.test(baseUrl)) {
  console.error("Usage: npm run qr -- <app-url> [itemId]\n  e.g. npm run qr -- https://fruit.example.com");
  process.exit(1);
}

const url = `${baseUrl.replace(/\/+$/, "")}/trace/${itemId}`;
const out = `qr-${itemId}.svg`;
await QRCode.toFile(out, url, { type: "svg", margin: 4, width: 512 });
console.log(`Wrote ${out}\n  → ${url}`);
