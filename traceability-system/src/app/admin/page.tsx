"use client";

import { useRouter, useSearchParams } from "next/navigation";
import RequireRole from "@/components/RequireRole";
import { Button, Card, Muted } from "@/components/ui";
import { signOut } from "@/lib/session";
import { Suspense, useEffect, useRef, useState } from "react";
import TraceDataLive from "@/components/TraceDataLive";
import ItemTypesScreen from "@/components/ItemTypesScreen";
import ProductionPipelineScreen from "@/components/ProductionPipelineScreen";
import TeamScreen from "@/components/TeamScreen";
import ReportsScreen from "@/components/ReportsScreen";
import { supabase } from "@/lib/supabase";
import { OpenReportsBadge, OpenReportsProvider, useOpenReports } from "@/components/OpenReports";
import { ADMIN_SECTIONS, adminSectionPath, sectionFromSearch, type AdminSection } from "@/lib/adminSections";

// All sections.
const sections = ADMIN_SECTIONS;
type Section = AdminSection;

// Management home. useSearchParams needs a Suspense boundary around it.
export default function AdminHome() {
  return (
    <Suspense fallback={<p className="p-6 text-center text-gray-500">Loading…</p>}>
      <AdminDashboard />
    </Suspense>
  );
}

function AdminDashboard() {
  const router = useRouter();
  // ?section=… picks the section. Next keeps this page alive between visits, so
  // follow the address when it changes (e.g. the form builder sending you back).
  const urlSection = sectionFromSearch(useSearchParams()?.toString() ?? "");
  const [section, setSection] = useState<Section>(urlSection);
  const [seenUrlSection, setSeenUrlSection] = useState<Section>(urlSection);
  const [menuOpen, setMenuOpen] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  if (urlSection !== seenUrlSection) {
    setSeenUrlSection(urlSection);
    setSection(urlSection);
    setShowSettings(false);
  }
  const [signingOut, setSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState<string | null>(null);
  const accountMenu = useRef<HTMLDivElement>(null);
  const settingsHeading = useRef<HTMLHeadingElement>(null);
  const signOutInFlight = useRef(false);

  useEffect(() => {
    if (!menuOpen) return;
    function closeOutside(event: PointerEvent) {
      if (event.target instanceof Node && !accountMenu.current?.contains(event.target)) {
        setMenuOpen(false);
      }
    }
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setMenuOpen(false);
        accountMenu.current?.querySelector("button")?.focus();
      }
    }
    document.addEventListener("pointerdown", closeOutside);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOutside);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [menuOpen]);

  useEffect(() => {
    if (showSettings) settingsHeading.current?.focus();
  }, [showSettings]);

  function openSection(next: Section) {
    setSection(next);
    setShowSettings(false);
    // Keep the address in step so reloading, or coming back from another page, lands here.
    // Pass null, not history.state: Next only syncs its router (and useSearchParams)
    // with replaceState calls that don't carry its own internal state.
    window.history.replaceState(null, "", adminSectionPath(next));
  }

  async function handleSignOut() {
    if (signOutInFlight.current) return;
    signOutInFlight.current = true;
    setSigningOut(true);
    setSignOutError(null);
    try {
      await signOut();
      router.replace("/login");
    } catch (error) {
      // Keep the account controls available so the user can retry.
      signOutInFlight.current = false;
      setSigningOut(false);
      setSignOutError(error instanceof Error ? error.message : String(error));
    }
  }

  return (
    <RequireRole role="admin">
      {({ profile }) => (
        <OpenReportsProvider key={profile.id} client={supabase} refreshKey={showSettings ? "Settings" : section}>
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
                              aria-pressed={!showSettings && section === item}
                              onClick={() => openSection(item)}
                              className={`rounded-lg px-4 py-3 text-left font-semibold ${
                                  !showSettings && section === item ? "ring-2 ring-white" : ""
                              }`}
                          >
                              {item}
                              {item === "Reports" && <OpenReportsBadge />}
                          </Button>
                      ))}
                  </nav>

                  <div className="mt-4 border-t border-white/30 pt-4">
                      <Button
                          type="button"
                          variant="secondary"
                          onClick={() => router.push("/employee")}
                          className="rounded-lg px-4 py-3 text-left font-semibold md:w-full"
                      >
                          Field App
                      </Button>
                  </div>
              </aside>

              <div className={`min-w-0 flex-1`}>
                  <header className={`flex items-center justify-between border-b border-gray-200 bg-tertiary px-6 py-4`}>
                      <Muted className={`text-sm font-normal text-gray-600`}>
                          Management / {showSettings ? "Settings" : section}
                      </Muted>
                      <div
                          ref={accountMenu}
                          className="relative"
                          onBlur={(event) => {
                              if (!event.currentTarget.contains(event.relatedTarget)) setMenuOpen(false);
                          }}
                      >
                          <Button
                              aria-label={`Account menu for ${profile.full_name?.trim() || "Admin"}`}
                              aria-expanded={menuOpen}
                              aria-controls="admin-account-menu"
                              onClick={() => setMenuOpen((open) => !open)}
                              className="grid size-11 place-items-center focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                              style={{ backgroundColor: "var(--color-primary)", borderRadius: "50%", padding: 0 }}
                          >
                              {(profile.full_name?.trim() || "Admin").split(/\s+/).map((word) => word.charAt(0)).join("").toUpperCase()}
                          </Button>
                          {menuOpen && (
                              <nav
                                  id="admin-account-menu"
                                  aria-label="Account"
                                  className="absolute right-0 z-20 mt-2 flex w-48 flex-col gap-1 rounded-xl border border-gray-200 bg-white p-2 shadow-lg"
                              >
                                  <Button
                                      variant="secondary"
                                      disabled={signingOut}
                                      onClick={() => {
                                          setMenuOpen(false);
                                          setShowSettings(true);
                                          settingsHeading.current?.focus();
                                      }}
                                      className="w-full text-left text-sm"
                                  >
                                      Settings
                                  </Button>
                                  <Button
                                      variant="secondary"
                                      onClick={handleSignOut}
                                      disabled={signingOut}
                                      className="w-full text-left text-sm text-red-700"
                                  >
                                      {signingOut ? "Logging out…" : "Log out"}
                                  </Button>
                              </nav>
                          )}
                      </div>
                  </header>
                  {signOutError && <p role="alert" className="px-6 pt-4 text-sm text-red-700">Could not log out: {signOutError}</p>}
                  {/* Content to display below the header to the right of the sidebar */}
                  {showSettings && (
                      <main className="flex flex-col gap-4 p-6">
                          <h1 ref={settingsHeading} tabIndex={-1} className="text-3xl font-bold">Settings</h1>
                          <Card className="max-w-xl">
                              <dl className="flex flex-col gap-4">
                                  <div className="flex justify-between gap-4">
                                      <dt className="text-gray-500">Signed in as</dt>
                                      <dd>{profile.full_name?.trim() || "Admin"}</dd>
                                  </div>
                                  <div className="flex justify-between gap-4">
                                      <dt className="text-gray-500">Role</dt>
                                      <dd className="capitalize">{profile.role}</dd>
                                  </div>
                              </dl>
                          </Card>
                          <Button
                              variant="secondary"
                              className="self-start"
                              onClick={() => {
                                  setShowSettings(false);
                                  accountMenu.current?.querySelector("button")?.focus();
                              }}
                          >
                              Back to {section}
                          </Button>
                      </main>
                  )}
                  {!showSettings && section === "Trace Data" && (
                      <TraceDataLive client={supabase!} />
                  )}
                  {!showSettings && section === "Object Data" && (
                      <ItemTypesScreen client={supabase!} companyId={profile.company_id} userId={profile.id} />
                  )}
                  {!showSettings && section == "Production Pipeline" && (
                      <ProductionPipelineScreen client={supabase!} onBack={() => router.push("/admin")} />
                  )}
                  {!showSettings && section === "Reports" && (
                      <ReportsWithBadge />
                  )}
                  {!showSettings && section === "Users" && (
                      <TeamScreen client={supabase!} currentUserId={profile.id} />
                  )}

              </div>

          </div>
        </OpenReportsProvider>
      )}
    </RequireRole>
  );
}

// The Reports screen keeps the sidebar's open-report count current while it's showing.
function ReportsWithBadge() {
  const { set } = useOpenReports();
  return <ReportsScreen client={supabase!} onOpenCounts={set} />;
}
