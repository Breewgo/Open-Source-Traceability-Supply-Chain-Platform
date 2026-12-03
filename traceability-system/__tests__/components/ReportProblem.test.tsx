/**
 * @jest-environment jsdom
 */
import { act, fireEvent, render, screen } from "@testing-library/react";
import ReportProblem from "@/components/ReportProblem";

const BIN = "00000000-0000-0000-0000-0000000b1001";
// jsdom has no Response; the component only needs ok, status and json().
const reply = (status: number, body: unknown) =>
  jest.fn(async (url: string, init?: RequestInit) => (void url, void init, { ok: status < 300, status, json: async () => body }));

function open(fetcher: typeof fetch) {
  render(<ReportProblem itemId={BIN} company="Langer Farms" fetcher={fetcher} />);
  fireEvent.click(screen.getByRole("button", { name: "Report a problem" }));
}

it("starts closed, then sends a report and thanks the customer", async () => {
  const fetcher = reply(201, { message: "Thanks, we got your report." });
  render(<ReportProblem itemId={BIN} company="Langer Farms" fetcher={fetcher as never} />);
  expect(screen.getByRole("heading", { name: "Something wrong with this product?" })).toBeTruthy();
  expect(screen.queryByLabelText("What happened?")).toBeNull();

  fireEvent.click(screen.getByRole("button", { name: "Report a problem" }));
  fireEvent.click(screen.getByLabelText("Damaged or spoiled"));
  fireEvent.change(screen.getByLabelText("What happened?"), { target: { value: "Brown arils" } });
  fireEvent.change(screen.getByLabelText("Email (optional)"), { target: { value: "pat@example.com" } });
  expect(screen.getByText("11/1000")).toBeTruthy();
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Send report" })));

  expect(fetcher).toHaveBeenCalledWith("/api/reports", expect.objectContaining({ method: "POST" }));
  expect(JSON.parse(fetcher.mock.calls[0][1]!.body as string)).toEqual({
    itemId: BIN,
    category: "damaged",
    message: "Brown arils",
    contact: "pat@example.com",
    leave_blank: "",
  });
  expect(screen.getByRole("heading", { name: "Thanks for letting us know" })).toBeTruthy();
  expect(screen.getByRole("status").textContent).toMatch(/We'll reply by email/);
  expect(document.activeElement).toBe(screen.getByRole("status")); // focus follows, so keyboard users aren't dropped
  expect(screen.getByText("Langer Farms has your report and will look into it.")).toBeTruthy();

  fireEvent.click(screen.getByRole("button", { name: "Report something else" }));
  expect((screen.getByLabelText("What happened?") as HTMLTextAreaElement).value).toBe(""); // a fresh form
  expect(document.activeElement).toBe(screen.getByLabelText("Taste or quality"));
});

it("points out what's missing without sending", () => {
  const fetcher = reply(201, {});
  open(fetcher as never);
  fireEvent.change(screen.getByLabelText("Email (optional)"), { target: { value: "nope" } });
  fireEvent.click(screen.getByRole("button", { name: "Send report" }));
  expect(screen.getByText("Choose what went wrong.")).toBeTruthy();
  expect(screen.getByText("Tell us what happened.")).toBeTruthy();
  expect(screen.getByText("That email doesn't look right.")).toBeTruthy();
  expect(fetcher).not.toHaveBeenCalled();
  fireEvent.click(screen.getByLabelText("Something else"));
  expect(screen.queryByText("Choose what went wrong.")).toBeNull(); // clears as you fix it
});

it("shows the server's reason, or an offline message, and keeps what was typed", async () => {
  open(reply(429, { message: "This product has had a lot of reports in the last hour." }) as never);
  fireEvent.click(screen.getByLabelText("Taste or quality"));
  fireEvent.change(screen.getByLabelText("What happened?"), { target: { value: "Sour" } });
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Send report" })));
  expect(screen.getByText(/a lot of reports/)).toBeTruthy();
  expect((screen.getByLabelText("What happened?") as HTMLTextAreaElement).value).toBe("Sour");
});

it("explains a failed connection", async () => {
  const offline = jest.fn(async () => {
    throw new TypeError("Failed to fetch");
  });
  open(offline as never);
  fireEvent.click(screen.getByLabelText("Taste or quality"));
  fireEvent.change(screen.getByLabelText("What happened?"), { target: { value: "Sour" } });
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Send report" })));
  expect(screen.getByText(/You seem to be offline/)).toBeTruthy();
});

it("can be closed again, returning focus to the button", () => {
  open(reply(201, {}) as never);
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(screen.queryByLabelText("What happened?")).toBeNull();
  expect(document.activeElement).toBe(screen.getByRole("button", { name: "Report a problem" }));
});

it("thanks without promising a reply when no email was left", async () => {
  open(reply(201, {}) as never);
  fireEvent.click(screen.getByLabelText("Something else"));
  fireEvent.change(screen.getByLabelText("What happened?"), { target: { value: "Odd smell" } });
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Send report" })));
  expect(screen.getByRole("status").textContent).toMatch(/No reply is needed/);
});

it("sends once even if Send is pressed twice quickly", async () => {
  let finish: (v: unknown) => void = () => {};
  const fetcher = jest.fn(() => new Promise((r) => (finish = r)));
  open(fetcher as never);
  fireEvent.click(screen.getByLabelText("Something else"));
  fireEvent.change(screen.getByLabelText("What happened?"), { target: { value: "Odd smell" } });
  const form = screen.getByRole("button", { name: "Send report" }).closest("form")!;
  fireEvent.submit(form);
  fireEvent.submit(form);
  expect(fetcher).toHaveBeenCalledTimes(1);
  await act(async () => finish({ ok: true, status: 201, json: async () => ({}) }));
});

it("clears the last failure when a retry works, and points at what to fix", async () => {
  const fetcher = jest
    .fn()
    .mockRejectedValueOnce(new TypeError("Failed to fetch"))
    .mockResolvedValueOnce({ ok: true, status: 201, json: async () => ({}) });
  open(fetcher as never);
  fireEvent.click(screen.getByRole("button", { name: "Send report" }));
  expect(document.activeElement).toBe(screen.getByLabelText("Taste or quality")); // first problem
  fireEvent.click(screen.getByLabelText("Taste or quality"));
  fireEvent.change(screen.getByLabelText("What happened?"), { target: { value: "Sour" } });
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Send report" })));
  expect(screen.getByText(/You seem to be offline/)).toBeTruthy();
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Send report" })));
  fireEvent.click(screen.getByRole("button", { name: "Report something else" }));
  expect(screen.queryByText(/You seem to be offline/)).toBeNull(); // the fresh form has no old error
});

it("hides a field browsers won't autofill, so real reports aren't dropped", () => {
  open(reply(201, {}) as never);
  const trap = document.querySelector<HTMLInputElement>("input[name=leave_blank]")!;
  expect(trap.getAttribute("autocomplete")).toBe("off");
  expect(trap.closest("[aria-hidden=true]")).toBeTruthy();
});
