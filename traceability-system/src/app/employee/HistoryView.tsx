"use client";

import { useState } from "react";
import Button from "@/components/ButtonMobile";
import { Card, ErrorText, Muted } from "@/components/ui";
import type { QueuedLink } from "@/lib/linkQueue";
import { scanItemId } from "@/lib/traceScanDrafts";

export default function HistoryViewPage({ pending, online, onRetry }: {
    pending: QueuedLink[]; online: boolean; onRetry: (id: string) => Promise<void>;
}) {
    const [retrying, setRetrying] = useState("");
    const [error, setError] = useState("");
    async function retry(id: string) {
        if (retrying) return;
        setRetrying(id);
        setError("");
        try { await onRetry(id); }
        catch (cause) {
            // Keep the batch visible and offer another explicit retry.
            setError(cause instanceof Error ? cause.message : String(cause));
        } finally { setRetrying(""); }
    }
    return <section className="flex flex-col gap-4">
        <div className="flex flex-col gap-1">
            <p className="text-xs font-medium text-[#65766d]">Employee / History</p>
            <h1 className="text-2xl font-bold text-gray-900">Waiting to sync</h1>
        </div>
        <ErrorText>{error}</ErrorText>
        {!pending.length ? <Muted className="font-normal">All your submitted linking batches have reached the server.</Muted> : <>
            {!online && <Muted className="font-normal">You&apos;re offline. These batches are saved on this device and will sync when you reconnect.</Muted>}
            <ul aria-label="Queued linking batches" className="flex flex-col gap-3">
                {pending.map((record) => <li key={record.id}>
                    <Card className="mb-0!">
                        <h2 className="font-semibold">{record.batch.traceType.name} · {record.batch.traceType.parent_name} {record.batch.parent && scanItemId(record.batch.parent)}</h2>
                        <p className="mt-1 text-xs font-normal text-[#65766d]">{record.status === "blocked" ? "Needs attention" : "Waiting to sync"} · {new Date(record.batch.link.linked_at).toLocaleString()}</p>
                        <details className="mt-2 text-sm font-normal">
                            <summary>{record.batch.children.length} child item(s) · View batch</summary>
                            <p className="mt-2 break-all">{record.batch.traceType.parent_name}: {record.batch.link.parent_item_id}</p>
                            <ul className="mt-1 list-inside list-disc break-all">{record.batch.children.map((item) => <li key={item.id}>{item.typeName}: {item.id}</li>)}</ul>
                            {Boolean(record.batch.link.details.note) && <p className="mt-2 whitespace-pre-wrap break-words">{String(record.batch.link.details.note)}</p>}
                        </details>
                        <ErrorText>{record.last_error}</ErrorText>
                        {record.last_error && <div className="mt-3"><Button size="sm" variant="secondary" disabled={!online || Boolean(retrying)}
                            onClick={() => retry(record.id)}>{retrying === record.id ? "Retrying…" : "Retry batch"}</Button></div>}
                    </Card>
                </li>)}
            </ul>
        </>}
    </section>;
}
