import { cancelInvite } from "@/lib/invites";
import { bearerToken, createAdminClient, notConfigured } from "@/lib/supabaseAdmin";

// DELETE /api/invites/<user id>   (Authorization: Bearer <admin's access token>)
// Cancels an invite that hasn't been accepted yet.
export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const admin = createAdminClient();
  if (!admin) return notConfigured();
  const { id } = await params;
  const result = await cancelInvite({ admin, accessToken: bearerToken(request), userId: id });
  return Response.json(result.body, { status: result.status });
}
