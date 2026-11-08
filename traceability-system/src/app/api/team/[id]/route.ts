import { removeMember } from "@/lib/invites";
import { bearerToken, createAdminClient, notConfigured } from "@/lib/supabaseAdmin";

// DELETE /api/team/<user id>   (Authorization: Bearer <admin's access token>)
// Removes someone who has accepted their invite: they can't sign in anymore and
// lose access, but their past scans stay. See removeMember in src/lib/invites.ts.
export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const admin = createAdminClient();
  if (!admin) return notConfigured();
  const { id } = await params;
  const result = await removeMember({ admin, accessToken: bearerToken(request), userId: id });
  return Response.json(result.body, { status: result.status });
}
