"use client";

import AdminFormDialog from "@/components/AdminFormDialog";
import { Button } from "@/components/ui";
import type { TraceEvent } from "@/lib/traceData";

export default function TraceInstanceDetails({
  record, name, onClose, returnFocusTo,
}: {
  record: TraceEvent;
  name: string;
  onClose: () => void;
  returnFocusTo?: HTMLElement | null;
}) {
  return (
    <AdminFormDialog title={`${name} instance`} onClose={onClose} returnFocusTo={returnFocusTo}>
      <section aria-label="Trace details">
        <dl className="grid gap-2 break-words text-sm">
          <dt className="font-semibold">Trace ID</dt><dd className="break-all font-mono">{record.link_id}</dd>
          <dt className="font-semibold">Parent Item</dt>
          <dd className="break-all"><a className="text-green-800 underline" href={`/trace/${record.parent.id}`}>{record.parent.type_name} {record.parent.id}</a></dd>
          <dt className="font-semibold">Linked Items ({record.child_count})</dt>
          <dd><ul className="space-y-1">{record.children.map((child) => <li key={child.id} className="break-all">
            <a className="text-green-800 underline" href={`/trace/${child.id}`}>{child.type_name} {child.id}</a>
          </li>)}</ul></dd>
          <dt className="font-semibold">Recorded by</dt><dd>{record.actor_name} ({record.linked_by})</dd>
          <dt className="font-semibold">Location</dt><dd>{record.location_name ?? "No location"}{record.location_id && ` (${record.location_id})`}</dd>
          <dt className="font-semibold">Linked at</dt><dd><time dateTime={record.linked_at}>{new Date(record.linked_at).toLocaleString()}</time></dd>
          <dt className="font-semibold">Synced at</dt><dd><time dateTime={record.synced_at}>{new Date(record.synced_at).toLocaleString()}</time></dd>
          <dt className="font-semibold">Details</dt><dd><pre className="whitespace-pre-wrap break-all">{JSON.stringify(record.details, null, 2)}</pre></dd>
        </dl>
        <Button variant="secondary" className="mt-4" onClick={onClose}>Close details</Button>
      </section>
    </AdminFormDialog>
  );
}
