"use client";

import { useRouter } from "next/navigation";
import ItemTypeBuilder from "@/components/ItemTypeBuilder";
import RequireRole from "@/components/RequireRole";
import { adminSectionPath } from "@/lib/adminSections";
import { supabase } from "@/lib/supabase";

export default function NewItemTypePage() {
  const router = useRouter();
  return (
    <RequireRole role="admin">
      {({ profile }) => (
        <ItemTypeBuilder client={supabase!} companyId={profile.company_id} onDone={() => router.push(adminSectionPath("Object Data"))} />
      )}
    </RequireRole>
  );
}
