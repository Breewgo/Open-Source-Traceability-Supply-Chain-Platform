import { Card, Muted } from "@/components/ui"; // adjust to wherever your shared components live

type Stop = {
  title: string;
  place: string;
  date: string;
};

/* CHANGE THIS LATER AS THIS IS CURRENTLY HARD CODED */

const product = {
  name: "Pomegranate Concentrate",
  lot: "HV-0412",
  size: "32 fl oz",
};

const facts = [
  { label: "Grown in", value: "Fresno, CA" },
  { label: "Harvested", value: "Sep 1, 2026" },
  { label: "Processed", value: "Sep 5, 2026" },
];

const stops: Stop[] = [
  { title: "Picked at Langer Farms", place: "Field 22 · Fresno, CA", date: "Sep 1" },
  { title: "Received at the factory", place: "123 Fruit Ln · Fresno, CA", date: "Sep 3" },
  { title: "Processed & bottled", place: "123 Process Rd · Fresno, CA", date: "Sep 5" },
];

/* CHANGE THIS LATER AS THIS IS CURRENTLY HARD CODED */


/* Any and all mentions of langers are placeholders for now */

export default function TracePage() {
  return (
    <main className="mx-auto w-full max-w-md flex-1 bg-zinc-100 dark:bg-zinc-950">
      <header className="bg-green-900 px-6 pb-6 pt-12 text-white">
        <div className="flex items-center justify-between">
          <span className="text-3xl font-bold">Langers</span>
          <span className="rounded-full bg-green-700 px-3.5 py-1.5 text-sm">Verified trace</span>
        </div>

        <p className="mt-6 text-white/70">You scanned</p>
        <h1 className="text-4xl font-bold leading-tight">{product.name}</h1>
        <p className="mt-1 text-white/70">
          Lot #{product.lot} · {product.size}
        </p>

        <div className="mt-5 grid grid-cols-3 gap-2">
          {facts.map((fact) => (
            <div key={fact.label} className="rounded-xl bg-white/10 p-3">
              <p className="text-xs text-white/70">{fact.label}</p>
              <p className="font-bold">{fact.value}</p>
            </div>
          ))}
        </div>
      </header>

      <section className="px-6 py-6">
        <h2 className="text-2xl font-bold">Its journey to you</h2>
        <Muted className="mb-4">Every stop this product made, from our orchard to processing.</Muted>

        <Card>
          <ol className="divide-y divide-zinc-200 dark:divide-zinc-800">
            {stops.map((stop, i) => (
              <li key={stop.title} className="flex items-center gap-4 py-3">
                <span
                  aria-hidden="true"
                  className={`h-12 w-12 flex-none rounded-full ${
                    i === stops.length - 1 ? "bg-green-900" : "bg-green-700"
                  }`}
                />
                <div className="flex-1">
                  <p className="font-semibold">{stop.title}</p>
                  <Muted>{stop.place}</Muted>
                </div>
                <span className="font-medium">{stop.date}</span>
              </li>
            ))}
          </ol>
        </Card>

        <a
          href="/report"
          className="block rounded-xl border border-red-200 bg-white py-4 text-center font-semibold text-red-700 dark:border-red-900 dark:bg-zinc-900 dark:text-red-400"
        >
          Report an issue
        </a>
      </section>

      <footer className="px-6 py-8 text-center">
        <Muted>Traced with Langers · Grown in California</Muted> 
        <Muted>No app or account needed</Muted>
      </footer>
    </main>
  );
}
