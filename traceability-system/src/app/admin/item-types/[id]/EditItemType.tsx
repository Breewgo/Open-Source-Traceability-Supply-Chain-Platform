"use client";

import { useRouter } from "next/navigation";
import ItemTypeBuilder from "@/components/ItemTypeBuilder";
import RequireRole from "@/components/RequireRole";
import { supabase } from "@/lib/supabase";

export default function EditItemType({ id }: { id: string }) {
  const router = useRouter();
  return (
    <RequireRole role="admin">
      {({ profile }) => (
        <ItemTypeBuilder
          key={id}
          client={supabase!}
          companyId={profile.company_id}
          typeId={id}
          onDone={() => router.push("/admin/item-types")}
        />
      )}
    </RequireRole>
  );
}
