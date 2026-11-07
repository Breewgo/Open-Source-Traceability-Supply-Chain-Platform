import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode } from "react";

// Small shared building blocks so every screen looks the same.

export function Screen({
  title,
  actions,
  back,
  wide = false,
  children,
}: {
  title: string;
  actions?: ReactNode;
  back?: { label: string; onClick: () => void }; // "← Management" above the title
  wide?: boolean; // for side-by-side layouts like the form builder
  children: ReactNode;
}) {
  return (
    <main className={`mx-auto w-full ${wide ? "max-w-5xl" : "max-w-2xl"} flex-1 px-4 py-6`}>
      {back && <BackButton {...back} />}
      <header className="mb-4 flex items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">{title}</h1>
        {actions && <div className="flex gap-2">{actions}</div>}
      </header>
      {children}
    </main>
  );
}

// A consistent way back to the previous screen, shown above a screen's title.
export function BackButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={`Back to ${label}`}
      className="-ml-1 mb-2 inline-flex items-center gap-1 rounded-md px-1 py-1 text-sm font-semibold text-green-800 hover:underline print:hidden"
    >
      <span aria-hidden="true">←</span> {label}
    </button>
  );
}

export function Card({ children, className = "" }: { children: ReactNode; className?: string }) {
  return (
    <section className={`mb-3 rounded-xl border border-zinc-200 bg-white p-4 ${className}`}>
      {children}
    </section>
  );
}

export function Button({
  variant = "primary",
  className = "",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "secondary" }) {
  const look =
    variant === "primary"
      ? "bg-green-700 text-white hover:bg-green-800"
      : "border border-zinc-300 bg-white text-zinc-900 hover:bg-green-50";
  return (
    <button
      type="button"
      className={`rounded-lg px-4 py-2.5 font-semibold transition-colors disabled:opacity-60 ${look} ${className}`}
      {...props}
    />
  );
}

export function Label({ htmlFor, children }: { htmlFor: string; children: ReactNode }) {
  return (
    <label htmlFor={htmlFor} className="mb-1 mt-3 block text-sm font-semibold">
      {children}
    </label>
  );
}

export function Input(props: InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2.5 text-base text-zinc-900"
      {...props}
    />
  );
}

export function ErrorText({ children }: { children?: ReactNode }) {
  if (!children) return null;
  return (
    <p role="alert" className="mt-1 text-sm text-red-700">
      {children}
    </p>
  );
}

export function Muted({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <p className={`text-sm text-zinc-600 ${className}`}>{children}</p>;
}
