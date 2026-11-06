"use client";

import { useRouter } from "next/navigation";
import RequireRole from "@/components/RequireRole";
import { Button, Card, Muted, Screen } from "@/components/ui";
import { signOut } from "@/lib/session";
import {useState} from "react";
import TraceDataScreen from "@/components/TraceDataScreen";
import ItemTypesScreen from "@/components/ItemTypesScreen";
import { supabase } from "@/lib/supabase";

// All sections.
const sections = ["Trace Data", "Object Data", "Customer Reports", "Users"] as const;
type Section = (typeof sections)[number];

// Management home.
export default function AdminHome() {
  const router = useRouter();
  const [section, setSection] = useState<Section>("Trace Data");

  async function handleSignOut() {
    await signOut();
    router.replace("/login");
  }

  return (
    <RequireRole role="admin">
      {({ profile }) => (
          <div className={`flex min-h-dvh flex-col bg-gray-100 text-gray-900 md:flex-row`}>
              <aside className={`shrink-0 bg-primary p-4 text-tertiary md:w-64`}>
                  <div className={`border-b border-white/30 px-3 py-4 text-4xl font-bold`}>
                      Langers
                  </div>

                  <p className ="px-3 pt-4 pb-2 text-xs text-gray-300">
                      Manager Dashboard
                  </p>

                  <nav aria-label={`Manager Dashboard`} className={`flex flex-wrap gap-2 md:flex-col`}>
                      {sections.map((item) => (
                          <Button
                              key={item}
                              type={`button`}
                              variant={`secondary`}
                              aria-pressed={section === item}
                              onClick={() => setSection(item)}
                              className={`rounded-lg px-4 py-3 text-left font-semibold ${
                                  section === item ? "ring-2 ring-white" : ""
                              }`}
                          >
                              {item}
                          </Button>
                      ))}
                  </nav>
              </aside>

              <div className={`min-w-0 flex-1`}>
                  <header className={`flex items-center justify-between border-b border-gray-200 bg-tertiary px-6 py-4`}>
                      <Muted className={`text-sm font-normal text-gray-600`}>
                          Management / {section}
                      </Muted>
                      <span className={`grid size-11 place-items-center rounded-full bg-primary font-bold text-tertiary`}>
                          {(profile.full_name || "Admin").trim().split(/\s+/).map((word) => word.charAt(0)).join("").toUpperCase()}
                      </span>
                  </header>
                  {/* Content to display below the header to the right of the sidebar */}
                  {section === "Trace Data" && (
                      <TraceDataScreen />
                  )}
                  {section === "Object Data" && (
                      <ItemTypesScreen client={supabase!} onBack={() => router.push("/admin")} />
                  )}

              </div>

          </div>
      )}
    </RequireRole>
  );
}
