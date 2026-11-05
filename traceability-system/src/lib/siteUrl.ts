// The app's public address for links in emails. Set NEXT_PUBLIC_SITE_URL (e.g. your
// Vercel URL) so invite and reset links always point at the address listed under
// Supabase → Authentication → URL Configuration, whichever address the admin used.
export function siteUrl(fallbackOrigin: string, configured = process.env.NEXT_PUBLIC_SITE_URL) {
  const url = configured?.trim().replace(/\/+$/, "");
  return url || fallbackOrigin;
}
