import nextJest from "next/jest.js";

// next/jest compiles TypeScript/TSX with Next's SWC and loads .env files like the app does.
const createJestConfig = nextJest({ dir: "./" });

/** @type {import('jest').Config} */
const config = {
  // Unit tests run in Node. Component tests opt into a browser-like DOM with a
  // `@jest-environment jsdom` docblock at the top of the file.
  testEnvironment: "node",
  testMatch: ["<rootDir>/__tests__/**/*.test.{ts,tsx}"],
  moduleNameMapper: { "^@/(.*)$": "<rootDir>/src/$1" },
  collectCoverageFrom: ["src/**/*.{ts,tsx}", "!src/**/*.d.ts"],
  // README "Definition of Passing": new code keeps at least 70% coverage.
  // Add each new file here.
  coverageThreshold: Object.fromEntries(
    [
      "./src/lib/supabase.ts",
      "./src/lib/session.ts",
      "./src/components/LoginScreen.tsx",
      "./src/components/RequireRole.tsx",
      "./src/lib/uuid.ts",
      "./src/lib/scanQueue.ts",
      "./src/lib/syncScans.ts",
      "./src/lib/useScanSync.ts",
      "./src/lib/qr.ts",
      "./src/lib/recentScans.ts",
      "./src/lib/trace.ts",
      "./src/app/employee/QRView.tsx",
      "./src/app/employee/HistoryView.tsx",
      "./src/app/employee/SettingsView.tsx",
      "./src/app/employee/page.tsx",
      "./src/lib/printLabel.ts",
      "./src/components/TraceView.tsx",
      "./src/app/trace/[itemId]/page.tsx",
      "./src/components/TraceMap.tsx",
      "./src/components/TraceMapCanvas.tsx",
      "./src/lib/traceMap.ts",
      "./src/lib/items.ts",
      "./src/lib/links.ts",
      "./src/lib/traceData.ts",
      "./src/lib/useTraceData.ts",
      "./src/lib/traceScanDrafts.ts",
      "./src/lib/scanCatalog.ts",
      "./src/lib/linkQueue.ts",
      "./src/lib/syncLinks.ts",
      "./src/lib/useLinkSync.ts",
      "./src/lib/useTraceScanner.ts",
      "./src/components/TraceScanSummary.tsx",
      "./src/components/ExpoQRScanner.tsx",
      "./src/lib/qrImage.ts",
      "./src/components/RegisterItem.tsx",
      "./src/components/ItemFields.tsx",
      "./src/lib/itemTypes.ts",
      "./src/components/ItemTypeBuilder.tsx",
      "./src/components/ItemTypesScreen.tsx",
      "./src/components/ObjectRecordsTable.tsx",
      "./src/components/ObjectQrPrint.tsx",
      "./src/lib/objectRecords.ts",
      "./src/lib/invites.ts",
      "./src/lib/team.ts",
      "./src/app/api/invites/route.ts",
      "./src/components/TeamScreen.tsx",
      "./src/lib/reports.ts",
      "./src/components/ReportProblem.tsx",
      "./src/components/ReportsScreen.tsx",
      "./src/app/employee/HelpView.tsx",
      "./src/app/api/reports/route.ts",
      "./src/components/TraceDataLive.tsx",
      "./src/components/TraceDataScreen.tsx",
      "./src/components/TraceTypeForm.tsx",
      "./src/components/TraceItemPicker.tsx",
      "./src/components/TraceInstanceForm.tsx",
      "./src/components/TraceInstanceDetails.tsx",
      "./src/lib/adminSections.ts",
      "./src/components/SetPasswordScreen.tsx",
      "./src/components/ForgotPasswordScreen.tsx",
      "./src/components/AuthCard.tsx",
      "./src/lib/authLink.ts",
      "./src/lib/siteUrl.ts",
      "./src/lib/supabaseAdmin.ts",
      "./src/app/api/invites/[id]/route.ts",
      "./src/app/api/team/[id]/route.ts",
    ].map((file) => [file, { lines: 70, statements: 70 }])
  ),
};

export default createJestConfig(config);
