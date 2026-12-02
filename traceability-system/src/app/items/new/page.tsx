"use client";

import { useRouter } from "next/navigation";
import RegisterItem from "@/components/RegisterItem";
import RequireRole from "@/components/RequireRole";
import { BackButton } from "@/components/ui";
import { adminSectionPath } from "@/lib/adminSections";
import { homePathFor } from "@/lib/session";
import { supabase } from "@/lib/supabase";

// Signed-in users can register items. The admin role can print labels.
export default function RegisterItemPage() {
  const router = useRouter();
  return (
    <RequireRole>
      {({ session, profile }) => (
        <main className="flex min-h-dvh flex-col items-center gap-4 bg-gray-100 px-5 py-6">
          <div className="flex w-full max-w-md flex-col gap-1 print:hidden">
            <div>
              <BackButton
                label={profile.role === "admin" ? "Object Data" : "Scanner"}
                onClick={() => router.push(profile.role === "admin" ? adminSectionPath("Object Data") : homePathFor(profile))}
              />
            </div>
            <p className="text-xs font-medium text-gray-600">Items / New</p>
            <h1 className="text-2xl font-bold text-gray-900">Register an item</h1>
          </div>
          <RegisterItem client={supabase!} userId={session.user.id} companyId={profile.company_id}
            canPrintLabels={profile.role === "admin"} />
        </main>
      )}
    </RequireRole>
  );
}
