"use client";

import { useRouter } from "next/navigation";
import RequireRole from "@/components/RequireRole";
import TeamScreen from "@/components/TeamScreen";
import { supabase } from "@/lib/supabase";

export default function TeamPage() {
  const router = useRouter();
  return (
    <RequireRole role="admin">
      {({ profile }) => <TeamScreen client={supabase!} currentUserId={profile.id} onBack={() => router.push("/admin")} />}
    </RequireRole>
  );
}
