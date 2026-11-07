/**
 * @jest-environment jsdom
 */

import { render, screen } from "@testing-library/react";
import OfflinePage from "@/app/~offline/page";

describe("Offline Page", () => {
  it("should display the offline notification", () => {
    render(<OfflinePage />);

    expect(
      screen.getByText("You are currently offline.")
    ).toBeTruthy();
  });

  it("should inform users about unavailable internet connection", () => {
    render(<OfflinePage />);

    expect(
      screen.getByText(/Your internet connection is unavailable/i)
    ).toBeTruthy();
  });

  it("should provide offline-related information", () => {
    render(<OfflinePage />);

    expect(
      screen.getByText(/previously saved scans/i)
    ).toBeTruthy();
  });
});