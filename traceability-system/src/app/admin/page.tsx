"use client";

import { useRouter } from "next/navigation";
import RequireRole from "@/components/RequireRole";
import { Button, Muted, Screen } from "@/components/ui";
import { signOut } from "@/lib/session";

// Management home.
export default function AdminHome() {
  const router = useRouter();

  async function handleSignOut() {
    await signOut();
    router.replace("/login");
  }

  return (
    <RequireRole role="admin">
      {({ profile }) => (
        <Screen title="Management" actions={<Button variant="secondary" onClick={handleSignOut}>Sign out</Button>}>
          <Muted className="mb-3">Signed in as {profile.full_name || "admin"}</Muted>
        </Screen>
      )}
    </RequireRole>
  );
}
