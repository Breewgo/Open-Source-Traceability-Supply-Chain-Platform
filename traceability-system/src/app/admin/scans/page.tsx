"use client";

import { useRouter } from "next/navigation";
import AdminScansScreen from "@/components/AdminScansScreen";
import RequireRole from "@/components/RequireRole";
import { supabase } from "@/lib/supabase";

export default function AdminScansPage() {
  const router = useRouter();
  return (
    <RequireRole role="admin">
      {() => <AdminScansScreen client={supabase!} onBack={() => router.push("/admin")} />}
    </RequireRole>
  );
}
