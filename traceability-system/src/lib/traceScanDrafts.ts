import { changeTrace, getTrace } from "../../lib/database.js";
import { newLinkDraft, type LinkDraft } from "./links";
import type { TraceType } from "./traceData";

export type ScanScope = { userId: string; companyId: string };
export type ScannedItem = { id: string; typeId: string | null; typeName: string; verified: boolean; scannedAt: string };
export type TraceScanDraft = ScanScope & {
  id: string;
  kind: "link-draft";
  traceType: TraceType;
  link: LinkDraft & { trace_type_id: string };
  parent: ScannedItem | null;
  children: ScannedItem[];
};

export const scanStorageKey = (scope: ScanScope, category: string, id = "") =>
  JSON.stringify(["link-scanning", scope.companyId, scope.userId, category, id]);

export function newTraceScanDraft(scope: ScanScope, traceType: TraceType): TraceScanDraft {
  return { ...scope, id: scanStorageKey(scope, "draft", traceType.id), kind: "link-draft", traceType: structuredClone(traceType),
    link: { ...newLinkDraft({ parentItemId: "", childItemIds: [], traceTypeId: traceType.id }), trace_type_id: traceType.id },
    parent: null, children: [] };
}

export async function readTraceScanDraft(scope: ScanScope, traceTypeId: string): Promise<TraceScanDraft | null> {
  const saved = await getTrace(scanStorageKey(scope, "draft", traceTypeId)) as TraceScanDraft | undefined;
  if (!saved) return null;
  if (saved.kind !== "link-draft" || saved.userId !== scope.userId || saved.companyId !== scope.companyId) {
    throw new Error("This draft is not available to your account.");
  }
  return saved;
}

export async function saveTraceScanDraft(batch: TraceScanDraft, replace = false): Promise<void> {
  const captured = structuredClone(batch);
  await changeTrace(batch.id, (current: TraceScanDraft | undefined) => {
    if (current && (!replace && current.link.link_id !== batch.link.link_id)) {
      throw new Error("This draft changed in another window. Reload before editing.");
    }
    return captured;
  });
}

export function updateBatchItems(batch: TraceScanDraft, parent: ScannedItem | null, children: ScannedItem[]): TraceScanDraft {
  return { ...batch, parent, children, link: { ...batch.link,
    parent_item_id: parent?.id ?? "", child_item_ids: children.map((item) => item.id),
    linked_at: parent?.scannedAt ?? batch.link.linked_at } };
}

export const scanItemId = (item: ScannedItem) => item.id.slice(-8);
