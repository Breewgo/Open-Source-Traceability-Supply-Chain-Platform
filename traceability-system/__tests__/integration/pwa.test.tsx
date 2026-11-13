/**
 * @jest-environment jsdom
 */

import { render, screen } from "@testing-library/react";
import RootLayout from "@/app/layout";

// Mock SerwistProvider
jest.mock("@serwist/turbopack/react", () => ({
  SerwistProvider: ({
    children,
    swUrl,
  }: {
    children: React.ReactNode;
    swUrl: string;
  }) => (
    <div data-testid="serwist-provider" data-sw-url={swUrl}>
      {children}
    </div>
  ),
}));

// Mock Next.js fonts
jest.mock("next/font/google", () => ({
  Geist: () => ({
    variable: "--font-geist-sans",
  }),
  Geist_Mono: () => ({
    variable: "--font-geist-mono",
  }),
}));

describe("PWA Integration", () => {
  it("should render the root layout successfully", () => {
    render(
      <RootLayout params={Promise.resolve({})}>
        <div>Test Application</div>
      </RootLayout>
    );

    expect(
      screen.getByText("Test Application")
    ).toBeTruthy();
  });

  it("should include the SerwistProvider", () => {
    render(
      <RootLayout params={Promise.resolve({})}>
        <div>Test Application</div>
      </RootLayout>
    );

    expect(
      screen.getByTestId("serwist-provider")
    ).toBeTruthy();
  });

  it("should use the correct service worker URL", () => {
    render(
      <RootLayout params={Promise.resolve({})}>
        <div>Test Application</div>
      </RootLayout>
    );

    const provider = screen.getByTestId("serwist-provider");

    expect(provider.getAttribute("data-sw-url")).toBe(
      "/serwist/sw.js"
    );
  });

  it("should render application children inside the SerwistProvider", () => {
    render(
      <RootLayout params={Promise.resolve({})}>
        <div data-testid="application-content">
          Fruit Traceability Dashboard
        </div>
      </RootLayout>
    );

    const provider = screen.getByTestId("serwist-provider");
    const content = screen.getByTestId("application-content");

    expect(provider.contains(content)).toBe(true);
  });

  it("should preserve the application language attribute", () => {
    render(
      <RootLayout params={Promise.resolve({})}>
        <div>Test Application</div>
      </RootLayout>
    );

    expect(
      document.documentElement.getAttribute("lang")
    ).toBe("en");
  });
});