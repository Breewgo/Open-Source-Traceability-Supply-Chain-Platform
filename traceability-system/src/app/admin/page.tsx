"use client";

import { useRouter } from "next/navigation";
import RequireRole from "@/components/RequireRole";
import { Button, Card, Muted, Screen } from "@/components/ui";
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
          <Card>
            <h2 className="mb-1 text-lg font-semibold">Recent Scans</h2>
            <Muted className="mb-3">Bins scanned by employees, updated live as their phones sync.</Muted>
            <Button onClick={() => router.push("/admin/scans")}>View recent scans</Button>
          </Card>
          <Card>
            <h2 className="mb-1 text-lg font-semibold">Items</h2>
            <Muted className="mb-3">Register a bin, truck or batch and print its QR code.</Muted>
            <Button onClick={() => router.push("/items/new")}>Register item</Button>
          </Card>
          <Card>
            <h2 className="mb-1 text-lg font-semibold">Item Types &amp; Forms</h2>
            <Muted className="mb-3">Choose what each kind of item records. Each type&apos;s fields become its registration form.</Muted>
            <Button onClick={() => router.push("/admin/item-types")}>Edit item types</Button>
          </Card>
          <Card>
            <h2 className="mb-1 text-lg font-semibold">Team</h2>
            <Muted className="mb-3">See who has access and invite new employees or admins.</Muted>
            <Button onClick={() => router.push("/admin/team")}>Manage team</Button>
          </Card>
          <Card>
            <h2 className="mb-1 text-lg font-semibold">Field App</h2>
            <Muted className="mb-3">Open the employee scanner.</Muted>
            <Button variant="secondary" onClick={() => router.push("/employee")}>Open scanner</Button>
          </Card>
        </Screen>
      )}
    </RequireRole>
  );
}
