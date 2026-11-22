import { changeTrace, commitTraceDraft, listTraces } from "../../lib/database.js";
import type { ScanScope, TraceScanDraft } from "./traceScanDrafts";

export type QueuedLink = ScanScope & { id: string; kind: "queued-link"; batch: TraceScanDraft;
  status: "pending" | "blocked"; attempts: number; last_error: string | null };
export type LinkQueue = {
  scope: ScanScope;
  enqueue(batch: TraceScanDraft): Promise<QueuedLink>;
  list(): Promise<QueuedLink[]>;
  remove(id: string): Promise<void>;
  recordFailure(id: string, message: string, blocked: boolean): Promise<void>;
  retry(id: string): Promise<void>;
};

const owns = (record: QueuedLink, scope: ScanScope) =>
  record.kind === "queued-link" && record.userId === scope.userId && record.companyId === scope.companyId;

export function linkQueueFor(userId: string, companyId: string): LinkQueue {
  const scope = { userId, companyId };
  async function change(id: string, apply: (record: QueuedLink) => QueuedLink | null) {
    await changeTrace(id, (record: QueuedLink | undefined) => {
      if (!record) return undefined;
      if (!owns(record, scope)) throw new Error("This batch is not available to your account.");
      return apply(record);
    });
  }
  return {
    scope,
    async enqueue(batch) {
      if (batch.userId !== userId || batch.companyId !== companyId) throw new Error("This batch belongs to another account.");
      if (!batch.parent || !batch.children.length || batch.link.parent_item_id !== batch.parent.id ||
        JSON.stringify(batch.link.child_item_ids) !== JSON.stringify(batch.children.map((item) => item.id)) ||
        batch.children.some((item) => item.id === batch.parent!.id) ||
        new Set(batch.link.child_item_ids).size !== batch.children.length) {
        throw new Error("Select one parent and at least one distinct child item.");
      }
      const queued: QueuedLink = { ...scope, id: batch.link.link_id, kind: "queued-link",
        batch: structuredClone(batch), status: "pending", attempts: 0, last_error: null };
      return await commitTraceDraft(batch.id, queued) as QueuedLink;
    },
    async list() {
      return (await listTraces() as unknown[]).filter((record): record is QueuedLink =>
        typeof record === "object" && record !== null && owns(record as QueuedLink, scope))
        .sort((a, b) => a.batch.link.linked_at.localeCompare(b.batch.link.linked_at) || a.id.localeCompare(b.id));
    },
    remove: (id) => change(id, () => null),
    recordFailure: (id, message, blocked) => change(id, (record) => ({ ...record, attempts: record.attempts + 1,
      last_error: message, status: blocked ? "blocked" : "pending" })),
    retry: (id) => change(id, (record) => ({ ...record, status: "pending", last_error: null })),
  };
}
