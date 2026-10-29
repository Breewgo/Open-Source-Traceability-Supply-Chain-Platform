// What's inside a bin's QR code: the public consumer URL for that item,
//   https://<app>/trace/<itemId>
// One printed code serves both sides: a consumer's phone camera opens the URL,
// and the employee scanner reads the item id back out of it.

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const BARE_ID = new RegExp(`^${UUID}$`, "i");
const TRACE_PATH = new RegExp(`/trace/(${UUID})/?$`, "i");

// Accepts a trace URL or a bare item id (typed by hand). Returns the id in
// lowercase, or null if the text isn't one of ours.
export function parseItemId(text: unknown): string | null {
  const s = String(text ?? "").trim();
  if (BARE_ID.test(s)) return s.toLowerCase();
  const m = pathOf(s)?.match(TRACE_PATH);
  return m ? m[1].toLowerCase() : null;
}

// The URL's path, ignoring any ?query or #hash. Some scanner apps drop the
// "https://", so "fruit.example.com/trace/<id>" is read as a URL too.
function pathOf(s: string): string | null {
  for (const candidate of [s, `https://${s}`]) {
    try {
      return new URL(candidate).pathname;
    } catch {
      // not a URL; try the next form
    }
  }
  return null;
}
