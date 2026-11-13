/**
 * @jest-environment node
 */
import { renderToString } from "react-dom/server";
import SetPasswordScreen from "@/components/SetPasswordScreen";

jest.mock("next/navigation", () => ({ useRouter: () => ({ replace: jest.fn(), push: jest.fn() }) }));
jest.mock("@/lib/supabase", () => ({ supabase: null }));

// The server has no Supabase client and can't see the link, so it must render the
// same "Checking" state the browser starts with (otherwise React reports a
// hydration mismatch and the page flashes "expired").
it("renders 'Checking your link' on the server", () => {
  const html = renderToString(<SetPasswordScreen client={null} />);
  expect(html).toContain("Checking your link");
  expect(html).not.toContain("expired");
});
