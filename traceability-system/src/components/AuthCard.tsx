import type { ReactNode } from "react";
import Card from "@/components/MobileCard";

export const authInput = "w-full rounded-lg border border-gray-300 bg-tertiary px-3.5 py-3 text-gray-900 text-base font-normal";

// The green full-screen layout of the login page, shared by the password pages.
export default function AuthCard({ title, subtitle, children }: { title: string; subtitle: string; children: ReactNode }) {
  return (
    <main className="flex min-h-screen flex-col bg-primary px-5">
      <div className="flex flex-1 items-center justify-center py-8">
        <div className="flex w-full max-w-md flex-col items-center gap-4">
          <p className="text-4xl font-bold text-tertiary">Langers</p>
          <Card>
            <div className="flex flex-col gap-1">
              <h1 className="text-xl font-bold text-gray-900">{title}</h1>
              <p className="text-sm font-normal text-gray-600">{subtitle}</p>
            </div>
            {children}
          </Card>
        </div>
      </div>
    </main>
  );
}
