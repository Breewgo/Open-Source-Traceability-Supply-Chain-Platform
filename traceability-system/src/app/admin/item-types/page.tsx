"use client";

import { useRouter } from "next/navigation";
import ItemTypesScreen from "@/components/ItemTypesScreen";
import RequireRole from "@/components/RequireRole";
import { supabase } from "@/lib/supabase";

export default function ItemTypesPage() {
  const router = useRouter();
  return (
    <RequireRole role="admin">
      {() => <ItemTypesScreen client={supabase!} onBack={() => router.push("/admin")} />}
    </RequireRole>
  );
}
