"use client";

import { useRouter } from "next/navigation";
import ItemTypeBuilder from "@/components/ItemTypeBuilder";
import RequireRole from "@/components/RequireRole";
import { supabase } from "@/lib/supabase";

export default function NewItemTypePage() {
  const router = useRouter();
  return (
    <RequireRole role="admin">
      {({ profile }) => (
        <ItemTypeBuilder client={supabase!} companyId={profile.company_id} onDone={() => router.push("/admin/item-types")} />
      )}
    </RequireRole>
  );
}
