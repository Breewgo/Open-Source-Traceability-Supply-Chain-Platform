import { inviteEmployee } from "@/lib/invites";
import { siteUrl } from "@/lib/siteUrl";
import { bearerToken, createAdminClient, notConfigured } from "@/lib/supabaseAdmin";

// POST /api/invites  { fullName, email, role }   (Authorization: Bearer <admin's access token>)
// Sends (or re-sends) a Supabase invite email and creates the person's profile in the admin's company.
export async function POST(request: Request) {
  const admin = createAdminClient();
  if (!admin) return notConfigured();
  let input: unknown = {};
  try {
    input = await request.json();
  } catch {
    // Missing or bad JSON: validation reports the empty fields.
  }
  const result = await inviteEmployee({
    admin,
    accessToken: bearerToken(request),
    input,
    redirectTo: `${siteUrl(new URL(request.url).origin)}/set-password`,
  });
  return Response.json(result.body, { status: result.status });
}
