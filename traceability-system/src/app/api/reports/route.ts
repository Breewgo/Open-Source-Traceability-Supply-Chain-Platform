import { ReportError, submitCustomerReport } from "@/lib/reports";
import { parseItemId } from "@/lib/qr";
import { createAdminClient } from "@/lib/supabaseAdmin";

// POST /api/reports  { itemId, category, message, contact?, leave_blank? }
// A consumer reports a problem with an item or shipment from its trace page (#16). No login.
// Only this route can submit (the database function is granted to the service role
// alone), so the checks here can't be skipped; the function still checks every field
// and limits how many reports one product can get. "leave_blank" is a hidden field people never fill
// in; bots that do get a normal-looking reply and nothing is saved.
const MAX_BODY = 8_000; // bytes; a full report is well under this

export async function POST(request: Request) {
  if (Number(request.headers.get("content-length") ?? 0) > MAX_BODY) {
    return Response.json({ message: "That report is too long." }, { status: 413 });
  }
  let raw = "";
  try {
    raw = await request.text();
  } catch {
    // Unreadable body: treated as an empty report below.
  }
  if (new TextEncoder().encode(raw).length > MAX_BODY) return Response.json({ message: "That report is too long." }, { status: 413 });
  let body: Record<string, unknown> = {};
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object") body = parsed as Record<string, unknown>;
  } catch {
    // Bad JSON: treated as an empty report below.
  }
  const text = (key: string) => (typeof body[key] === "string" ? (body[key] as string) : "");
  if (text("leave_blank")) return Response.json({ message: "Thanks, we got your report." }, { status: 201 });

  const itemId = parseItemId(text("itemId"));
  if (!itemId) return Response.json({ message: "That item wasn't found." }, { status: 404 });
  const client = createAdminClient();
  if (!client) return Response.json({ message: "Reporting isn't available right now." }, { status: 503 });
  try {
    await submitCustomerReport(client, { itemId, category: text("category"), message: text("message"), contact: text("contact") });
    return Response.json({ message: "Thanks, we got your report." }, { status: 201 });
  } catch (e) {
    const status = e instanceof ReportError ? e.status : 500;
    // Only our own messages reach the public; anything unexpected gets a generic one.
    const message = e instanceof ReportError ? e.message : "We couldn't send your report. Please try again.";
    return Response.json({ message }, { status });
  }
}
