/**
 * @jest-environment jsdom
 */
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import TeamScreen from "@/components/TeamScreen";
import * as team from "@/lib/team";

jest.mock("@/lib/team", () => ({ ...jest.requireActual("@/lib/team"), fetchTeam: jest.fn(), sendInvite: jest.fn(), cancelInvite: jest.fn(), removeMember: jest.fn() }));
const lib = jest.mocked(team);
const client = {} as never;

const ANA = { id: "u1", fullName: "Ana Admin", email: "ana@outlook.com", role: "admin" as const, createdAt: "", pending: false, removedAt: null };
const MARIA = { id: "u2", fullName: "Maria Lopez", email: "maria@gmail.com", role: "employee" as const, createdAt: "", pending: true, removedAt: null };

beforeEach(() => {
  jest.resetAllMocks();
  lib.fetchTeam.mockResolvedValue([ANA]);
});

const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

it("lists the team in a table and marks you", async () => {
  render(<TeamScreen client={client} currentUserId="u1" />);
  expect(screen.getByRole("heading", { name: "Users" })).toBeTruthy();
  const table = await screen.findByRole("table", { name: "Team members" });
  expect(await within(table).findByText((_, el) => el?.tagName === "TD" && el.textContent === "Ana Admin (you)")).toBeTruthy();
  expect(within(table).getByText("ana@outlook.com")).toBeTruthy();
  expect(within(table).getByText("Admin")).toBeTruthy();
  expect(screen.getByText((_, el) => el?.tagName === "FOOTER" && /^\d+ (person|people)/.test(el.textContent ?? ""))).toBeTruthy();
});

it("invites someone and shows them in the list", async () => {
  lib.sendInvite.mockResolvedValue("Invite sent to maria@gmail.com.");
  render(<TeamScreen client={client} currentUserId="u1" />);
  await screen.findByText("(you)");
  type("Name", "Maria Lopez");
  type("Email", "maria@gmail.com");
  lib.fetchTeam.mockResolvedValue([ANA, MARIA]);
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Send invite" })));

  expect(lib.sendInvite).toHaveBeenCalledWith(client, { fullName: "Maria Lopez", email: "maria@gmail.com", role: "employee" });
  expect(screen.getByRole("status").textContent).toMatch(/Invite sent to maria@gmail.com\. They'll get an email/);
  expect(screen.getByText("Maria Lopez")).toBeTruthy();
  expect((screen.getByLabelText("Name") as HTMLInputElement).value).toBe(""); // form cleared
});

it("can invite an admin", async () => {
  lib.sendInvite.mockResolvedValue("Invite sent to b@b.co.");
  render(<TeamScreen client={client} currentUserId="u1" />);
  type("Name", "Bo");
  type("Email", "b@b.co");
  fireEvent.change(screen.getByLabelText("Role"), { target: { value: "admin" } });
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Send invite" })));
  expect(lib.sendInvite).toHaveBeenCalledWith(client, { fullName: "Bo", email: "b@b.co", role: "admin" });
});

it("checks the form before sending and clears a message once fixed", async () => {
  render(<TeamScreen client={client} currentUserId="u1" />);
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Send invite" })));
  expect(screen.getByText("Enter their name.")).toBeTruthy();
  expect(screen.getByText("Enter their email.")).toBeTruthy();
  expect(lib.sendInvite).not.toHaveBeenCalled();
  type("Name", "Bo");
  expect(screen.queryByText("Enter their name.")).toBeNull();
});

it("shows the server's message next to the field it's about", async () => {
  lib.sendInvite.mockRejectedValueOnce(new team.InviteError("maria@gmail.com already has an account.", "email"));
  lib.sendInvite.mockRejectedValueOnce(new Error("Too many emails were sent recently."));
  render(<TeamScreen client={client} currentUserId="u1" />);
  type("Name", "Maria Lopez");
  type("Email", "maria@gmail.com");
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Send invite" })));
  expect(screen.getByText("maria@gmail.com already has an account.")).toBeTruthy();
  type("Email", "maria2@gmail.com");
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Send invite" })));
  expect(screen.getByText("Too many emails were sent recently.")).toBeTruthy();
  expect((screen.getByRole("button", { name: "Send invite" }) as HTMLButtonElement).disabled).toBe(false);
});

it("shows load errors", async () => {
  lib.fetchTeam.mockRejectedValue(new Error("JWT expired"));
  render(<TeamScreen client={client} currentUserId="u1" />);
  expect(await screen.findByText("JWT expired")).toBeTruthy();
});

describe("pending invites", () => {
  beforeEach(() => lib.fetchTeam.mockResolvedValue([ANA, MARIA]));

  it("marks people who haven't accepted and lets you resend", async () => {
    lib.sendInvite.mockResolvedValue("Invite sent to maria@gmail.com again.");
    render(<TeamScreen client={client} currentUserId="u1" />);
    expect(await screen.findByText("Pending")).toBeTruthy();
    expect(screen.getAllByText("Pending")).toHaveLength(1); // Ana has accepted
    expect(screen.queryByRole("button", { name: "Resend invite to Ana Admin" })).toBeNull();
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Resend invite to Maria Lopez" })));
    expect(lib.sendInvite).toHaveBeenCalledWith(client, { fullName: "Maria Lopez", email: "maria@gmail.com", role: "employee" });
    expect(screen.getByRole("status").textContent).toBe("Invite sent to maria@gmail.com again.");
  });

  it("cancels an invite after asking", async () => {
    lib.cancelInvite.mockResolvedValue("Invite to maria@gmail.com cancelled.");
    render(<TeamScreen client={client} currentUserId="u1" />);
    fireEvent.click(await screen.findByRole("button", { name: "Cancel invite to Maria Lopez" }));
    const dialog = screen.getByRole("alertdialog", { name: "Cancel invite to Maria Lopez?" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Keep it" }));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(lib.cancelInvite).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Cancel invite to Maria Lopez" }));
    lib.fetchTeam.mockResolvedValue([ANA]);
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Yes, cancel invite" })));
    expect(lib.cancelInvite).toHaveBeenCalledWith(client, "u2");
    expect(screen.getByRole("status").textContent).toBe("Invite to maria@gmail.com cancelled.");
    expect(screen.queryByText("Maria Lopez")).toBeNull();
  });

  it("shows a failed resend or cancel on that person's row", async () => {
    lib.sendInvite.mockRejectedValue(new Error("Too many emails were sent recently."));
    render(<TeamScreen client={client} currentUserId="u1" />);
    const resend = await screen.findByRole("button", { name: "Resend invite to Maria Lopez" });
    await act(async () => fireEvent.click(resend));
    expect(screen.getByRole("alert").textContent).toBe("Too many emails were sent recently.");
  });
});

describe("removing someone", () => {
  const ELI = { id: "u3", fullName: "Eli Ruiz", email: "eli@gmail.com", role: "employee" as const, createdAt: "", pending: false, removedAt: null };

  it("asks first, then removes them and refreshes the list", async () => {
    lib.fetchTeam.mockResolvedValue([ANA, ELI]);
    lib.removeMember.mockResolvedValue("Eli Ruiz was removed from the team.");
    render(<TeamScreen client={client} currentUserId="u1" />);
    fireEvent.click(await screen.findByRole("button", { name: "Remove Eli Ruiz" }));
    const dialog = screen.getByRole("alertdialog", { name: "Remove Eli Ruiz?" });
    expect(dialog.textContent).toMatch(/won't be able to sign in anymore\. Their past scans stay/);
    expect(lib.removeMember).not.toHaveBeenCalled();

    lib.fetchTeam.mockResolvedValue([ANA]);
    await act(async () => fireEvent.click(within(dialog).getByRole("button", { name: "Yes, remove Eli" })));
    expect(lib.removeMember).toHaveBeenCalledWith(client, "u3");
    expect(screen.getByRole("status").textContent).toBe("Eli Ruiz was removed from the team.");
    expect(screen.queryByText("Eli Ruiz")).toBeNull();
  });

  it("can back out, and never offers to remove yourself or a pending invite", async () => {
    lib.fetchTeam.mockResolvedValue([ANA, ELI, MARIA]);
    render(<TeamScreen client={client} currentUserId="u1" />);
    fireEvent.click(await screen.findByRole("button", { name: "Remove Eli Ruiz" }));
    fireEvent.click(screen.getByRole("button", { name: "Keep them" }));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(lib.removeMember).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: "Remove Ana Admin" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Remove Maria Lopez" })).toBeNull();
  });

  it("shows why it didn't work", async () => {
    lib.fetchTeam.mockResolvedValue([ANA, ELI]);
    lib.removeMember.mockRejectedValue(new Error("They aren't on your team anymore."));
    render(<TeamScreen client={client} currentUserId="u1" />);
    fireEvent.click(await screen.findByRole("button", { name: "Remove Eli Ruiz" }));
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Yes, remove Eli" })));
    expect(screen.getByText("They aren't on your team anymore.")).toBeTruthy();
  });
});

describe("searching and filtering (#10)", () => {
  const ELI = { id: "u3", fullName: "Eli Ruiz", email: "eli@gmail.com", role: "employee" as const, createdAt: "", pending: false, removedAt: "2026-11-10" };
  const rows = () => within(screen.getByRole("table", { name: "Team members" })).getAllByRole("row").slice(1).map((r) => r.textContent);

  it("searches by name or email and filters by role", async () => {
    lib.fetchTeam.mockResolvedValue([ANA, MARIA, ELI]);
    render(<TeamScreen client={client} currentUserId="u1" />);
    await screen.findByText("ana@outlook.com");
    expect(rows()).toHaveLength(2); // Eli was removed, so hidden by default
    fireEvent.change(screen.getByLabelText("Search users"), { target: { value: "GMAIL" } });
    expect(rows()).toEqual([expect.stringContaining("Maria Lopez")]);
    fireEvent.change(screen.getByLabelText("Search users"), { target: { value: "" } });
    fireEvent.change(screen.getByLabelText("Filter by role"), { target: { value: "admin" } });
    expect(rows()).toEqual([expect.stringContaining("Ana Admin")]);
    fireEvent.change(screen.getByLabelText("Search users"), { target: { value: "zzz" } });
    expect(screen.getByText("No one matches your search.")).toBeTruthy();
    expect(screen.getByText((_, el) => el?.tagName === "FOOTER").textContent).toMatch(/2 people · 1 pending · 1 removed · showing 0/);
  });

  it("shows removed people on request and can bring them back", async () => {
    lib.fetchTeam.mockResolvedValue([ANA, MARIA, ELI]);
    lib.sendInvite.mockResolvedValue("Eli Ruiz is back on your team. They can sign in with their old password.");
    render(<TeamScreen client={client} currentUserId="u1" />);
    await screen.findByText("ana@outlook.com");
    fireEvent.change(screen.getByLabelText("Filter by status"), { target: { value: "removed" } });
    expect(rows()).toEqual([expect.stringMatching(/Eli Ruiz.*Removed/)]);
    expect(screen.queryByRole("button", { name: "Remove Eli Ruiz" })).toBeNull();
    lib.fetchTeam.mockResolvedValue([ANA, MARIA, { ...ELI, removedAt: null }]);
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Bring back Eli Ruiz" })));
    expect(lib.sendInvite).toHaveBeenCalledWith(client, { fullName: "Eli Ruiz", email: "eli@gmail.com", role: "employee" });
    expect(screen.getByRole("status").textContent).toMatch(/Eli Ruiz is back on your team/);
    expect(screen.getByText("No one matches your search.")).toBeTruthy(); // no longer removed
  });
});
