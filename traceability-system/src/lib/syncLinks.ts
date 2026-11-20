import type { SupabaseClient } from "@supabase/supabase-js";
import { LinkError, saveLink } from "./links";
import type { LinkQueue } from "./linkQueue";

export type LinkSyncResult = { synced: number; failed: number; blocked: number; skipped: boolean; error?: string };
type Options = { queue: LinkQueue; client: Pick<SupabaseClient, "rpc" | "from"> | null;
  isOnline?: () => boolean; isActive?: () => boolean };
const inFlight = new WeakMap<LinkQueue, Promise<LinkSyncResult>>();

export async function syncLinks({ queue, client, isOnline = () => navigator.onLine !== false, isActive = () => true }: Options): Promise<LinkSyncResult> {
  const result: LinkSyncResult = { synced: 0, failed: 0, blocked: 0, skipped: false };
  if (!client || !isOnline() || !isActive()) return { ...result, skipped: true };
  for (const record of await queue.list()) {
    if (!isOnline() || !isActive()) break;
    if (record.status === "blocked") { result.blocked++; continue; }
    try {
      await saveLink(client, record.batch.link, queue.scope);
    } catch (cause) {
      const blocked = cause instanceof LinkError && /^(22|23|42|PGRST20)/.test(cause.code ?? "");
      const message = cause instanceof Error ? cause.message : String(cause);
      // Keep the immutable batch. Network failures retry later; rejected inputs
      // remain visible for an explicit retry instead of an endless request loop.
      await queue.recordFailure(record.id, message, blocked);
      result.failed++;
      result.blocked += Number(blocked);
      result.error = message;
      if (!blocked) break;
      continue;
    }
    await queue.remove(record.id);
    result.synced++;
  }
  return result;
}

export function syncLinksOnce(options: Options): Promise<LinkSyncResult> {
  const running = inFlight.get(options.queue);
  if (running) return running;
  const job = syncLinks(options).finally(() => { inFlight.delete(options.queue); });
  inFlight.set(options.queue, job);
  return job;
}
