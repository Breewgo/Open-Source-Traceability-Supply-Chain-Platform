import { cameFromEmailLink, linkVerified, readAuthLink } from "@/lib/authLink";
import { siteUrl } from "@/lib/siteUrl";

it("reads invite, recovery and failed links", () => {
  expect(readAuthLink("#access_token=a&expires_in=3600&type=invite")).toEqual({ type: "invite", error: null, accessToken: "a" });
  expect(readAuthLink("#access_token=a&type=recovery")).toEqual({ type: "recovery", error: null, accessToken: "a" });
  expect(readAuthLink("#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired")).toEqual({
    type: null,
    error: "Email link is invalid or has expired",
    accessToken: null,
  });
  expect(readAuthLink("", "?error=server_error")).toEqual({ type: null, error: "server_error", accessToken: null });
  expect(readAuthLink("#access_token=a&type=magiclink").type).toBeNull();
  expect(cameFromEmailLink(readAuthLink(""))).toBe(false);
  expect(cameFromEmailLink(readAuthLink("#access_token=a&type=invite"))).toBe(true);
  expect(cameFromEmailLink(readAuthLink("#error=x"))).toBe(true);
});

it("ignores a link type typed into the address bar without a token", () => {
  expect(readAuthLink("#type=recovery")).toEqual({ type: null, error: null, accessToken: null });
  expect(cameFromEmailLink(readAuthLink("#type=invite"))).toBe(false);
});

it("trusts a link only once Supabase has signed in with its token", () => {
  const link = readAuthLink("#access_token=a&type=recovery");
  expect(linkVerified(link, { access_token: "a" })).toBe(true);
  expect(linkVerified(link, { access_token: "someone-else" })).toBe(false);
  expect(linkVerified(link, null)).toBe(false);
  expect(linkVerified(readAuthLink("#type=recovery"), { access_token: "a" })).toBe(false);
});

it("prefers the configured site address", () => {
  expect(siteUrl("http://192.168.1.118:3000", "https://fruit.vercel.app/")).toBe("https://fruit.vercel.app");
  expect(siteUrl("http://localhost:3000", "  ")).toBe("http://localhost:3000");
  expect(siteUrl("http://localhost:3000", undefined)).toBe("http://localhost:3000");
});
