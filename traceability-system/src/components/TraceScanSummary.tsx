"use client";

import type { ReactNode } from "react";
import Button from "@/components/ButtonMobile";
import { Card, Muted } from "@/components/ui";
import { scanItemId, type ScannedItem, type TraceScanDraft } from "@/lib/traceScanDrafts";
import type { ScanPhase } from "@/lib/useTraceScanner";

type Props = {
  batch: TraceScanDraft;
  phase: ScanPhase | null;
  disabled: boolean;
  checking: number;
  saving: boolean;
  onScanParent: () => void;
  onScanChildren: () => void;
  onRemove: (id: string) => void;
  onManualAdd: () => void;
  onProceed: () => void;
  onSubmit: () => void;
  children?: ReactNode;
};
export const pluralItems = (name: string) => /s$/i.test(name) ? name
  : /(ch|sh|x|z)$/i.test(name) ? `${name}es` : /[^aeiou]y$/i.test(name) ? `${name.slice(0, -1)}ies` : `${name}s`;

function ItemId({ item }: { item: ScannedItem }) {
  return <span className="break-all" title={item.id}>
    <span aria-hidden="true">{scanItemId(item)}</span><span className="sr-only">{item.id}</span>
    {!item.verified && <span className="mt-1 block text-xs font-normal text-amber-800">Awaiting verification</span>}
  </span>;
}

export default function TraceScanSummary({ batch, phase, disabled, checking, saving,
  onScanParent, onScanChildren, onRemove, onManualAdd, onProceed, onSubmit, children }: Props) {
  const parentName = batch.traceType.parent_name;
  const childName = batch.traceType.child_name ?? "Item";
  return (
    <>
      <Card className="mb-0!">
        <section aria-label="Batch summary" aria-live="polite">
          <h2 className="text-xs font-semibold uppercase text-[#65766d]">Summary</h2>
          <div className="mt-1 max-h-32 overflow-y-auto break-words text-sm font-medium text-gray-900">
            {batch.parent ? <>
              <span title={batch.parent.id}>{parentName} ID: {scanItemId(batch.parent)}</span>
              {batch.children.map((item, index) => <span key={item.id} title={item.id}> · {childName} {index + 1}: {scanItemId(item)}</span>)}
            </> : `Scan a ${parentName} and add ${pluralItems(childName)} to build this batch.`}
          </div>
          <Muted className="mt-1 font-normal">{batch.children.length} {batch.children.length === 1 ? childName : pluralItems(childName)} in this batch</Muted>
        </section>
      </Card>
      <div className="grid grid-cols-2 gap-3">
        <Button variant="secondary" disabled={disabled} onClick={onScanParent}>Scan {parentName}</Button>
        <Button variant="secondary" disabled={disabled || !batch.parent} onClick={onScanChildren}>Add {pluralItems(childName)}</Button>
      </div>
      {children}
      <Card className="mb-0!">
        <div className="-m-4 overflow-hidden rounded-xl">
          <table className="w-full table-fixed text-left text-sm font-normal">
            <caption className="sr-only">Scanned batch items</caption>
            <thead className="border-b border-gray-200 bg-gray-100 text-xs font-semibold uppercase text-[#65766d]">
              <tr><th className="w-[45%] min-[380px]:w-[53%] px-4 py-3" scope="col">Item</th><th className="px-3 py-3" scope="col">ID</th><th className="w-12" scope="col"><span className="sr-only">Remove</span></th></tr>
            </thead>
            <tbody className="divide-y divide-gray-200 bg-white">
              <tr><th scope="row" className="break-words px-4 py-4 font-medium">{parentName} ID</th>
                <td className="px-3 py-4" colSpan={2}>{batch.parent ? <ItemId item={batch.parent} /> : "Not scanned"}</td></tr>
              {batch.children.map((item, index) => <tr key={item.id}>
                <th scope="row" className="break-words px-4 py-4 font-medium">{childName} {index + 1}</th>
                <td className="px-3 py-4"><ItemId item={item} /></td>
                <td className="pr-3"><button type="button" disabled={disabled} aria-label={`Remove ${childName} ${index + 1}`}
                  className="grid size-8 place-items-center rounded-lg bg-gray-100 text-xl text-gray-500 disabled:opacity-50"
                  onClick={() => onRemove(item.id)}>×</button></td>
              </tr>)}
            </tbody>
          </table>
          <button type="button" disabled={disabled} onClick={onManualAdd}
            className="w-full border-t border-gray-200 bg-white px-4 py-3.5 text-sm font-semibold text-[#286b50] disabled:opacity-50">+ Manual Add</button>
        </div>
      </Card>
      {checking > 0 && <Muted className="font-normal" >Checking {checking} QR code(s)…</Muted>}
      <Button disabled={disabled || Boolean(checking) || !batch.parent || !batch.children.length}
        onClick={phase ? onProceed : onSubmit}>{saving ? "Saving…" : phase ? "Proceed" : "Submit"}</Button>
    </>
  );
}
