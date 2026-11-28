// The manager dashboard's sections (src/app/admin/page.tsx). /admin?section=objects
// opens one directly, so other pages (the form builder, Register item, old links
// like /admin/team) can send admins back to the right place.
export const ADMIN_SECTIONS = ["Trace Data", "Object Data", "Production Pipeline", "Customer Reports", "Users"] as const;
export type AdminSection = (typeof ADMIN_SECTIONS)[number];

const slugs: Record<AdminSection, string> = {
  "Trace Data": "trace",
  "Object Data": "objects",
  "Production Pipeline": "pipeline",
  "Customer Reports": "reports",
  Users: "users",
};

export const adminSectionPath = (section: AdminSection) => `/admin?section=${slugs[section]}`;

export function sectionFromSearch(search: string): AdminSection {
  const slug = new URLSearchParams(search).get("section");
  return ADMIN_SECTIONS.find((s) => slugs[s] === slug) ?? "Trace Data";
}
