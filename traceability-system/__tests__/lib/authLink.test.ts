import { cameFromEmailLink, readAuthLink } from "@/lib/authLink";
import { siteUrl } from "@/lib/siteUrl";

it("reads invite, recovery and failed links", () => {
  expect(readAuthLink("#access_token=a&expires_in=3600&type=invite")).toEqual({ type: "invite", error: null });
  expect(readAuthLink("#access_token=a&type=recovery")).toEqual({ type: "recovery", error: null });
  expect(readAuthLink("#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired")).toEqual({
    type: null,
    error: "Email link is invalid or has expired",
  });
  expect(readAuthLink("", "?error=server_error")).toEqual({ type: null, error: "server_error" });
  expect(readAuthLink("#type=magiclink")).toEqual({ type: null, error: null });
  expect(cameFromEmailLink(readAuthLink(""))).toBe(false);
  expect(cameFromEmailLink(readAuthLink("#type=invite"))).toBe(true);
  expect(cameFromEmailLink(readAuthLink("#error=x"))).toBe(true);
});

it("prefers the configured site address", () => {
  expect(siteUrl("http://192.168.1.118:3000", "https://fruit.vercel.app/")).toBe("https://fruit.vercel.app");
  expect(siteUrl("http://localhost:3000", "  ")).toBe("http://localhost:3000");
  expect(siteUrl("http://localhost:3000", undefined)).toBe("http://localhost:3000");
});
