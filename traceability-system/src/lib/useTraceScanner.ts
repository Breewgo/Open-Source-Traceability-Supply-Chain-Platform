"use client";

import { useEffect, useMemo, useSyncExternalStore } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { LinkQueue } from "./linkQueue";
import { parseItemId } from "./qr";
import type { ScanEvent } from "./scanFeedback";
import { lookupScannedItem, readScanCatalog, refreshScanCatalog, type ScanCatalog } from "./scanCatalog";
import { newTraceScanDraft, readTraceScanDraft, saveTraceScanDraft, updateBatchItems, type TraceScanDraft } from "./traceScanDrafts";
import type { TraceType } from "./traceData";

export type ScanPhase = "parent" | "children";
type State = { catalog: ScanCatalog | null; batch: TraceScanDraft | null; phase: ScanPhase | null;
  loading: boolean; saving: boolean; checking: number; storageError: boolean; error: string; notice: string };
const message = (cause: unknown) => cause instanceof Error ? cause.message : String(cause);

// The trace type this person was last working on, so leaving the scanner (Help, History,
// Settings) and coming back reopens it with its draft. A per-device convenience: storage
// can be unavailable, and then the scanner just starts on the first type.
const lastTypeKey = (scope: LinkQueue["scope"]) => `traceability.scanType.${scope.userId}.${scope.companyId}`;
function rememberType(scope: LinkQueue["scope"], typeId: string) {
  try { localStorage.setItem(lastTypeKey(scope), typeId); } catch { /* not saved; fine */ }
}
function rememberedType(scope: LinkQueue["scope"], types: TraceType[]): TraceType | undefined {
  try {
    const id = localStorage.getItem(lastTypeKey(scope));
    return types.find((type) => type.id === id) ?? types[0];
  } catch {
    return types[0];
  }
}

// One controller per authenticated queue. Async callbacks retain this identity,
// so an old account/scan phase cannot write into the next one's screen.
class TraceScanner {
  state: State = { catalog: null, batch: null, phase: null, loading: true, saving: false,
    checking: 0, storageError: false, error: "", notice: "" };
  active = false;
  online = false;
  epoch = 0;
  configRequest = 0;
  pending = new Set<string>();
  writes: Promise<void> = Promise.resolve();
  listeners = new Set<() => void>();
  constructor(readonly client: SupabaseClient, readonly queue: LinkQueue, readonly onQueued: () => void) {}
  start = () => { this.active = true; };
  connection = (online: boolean) => { this.online = online; };
  subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; };
  snapshot = () => this.state;
  /** Told how each scan went, for vibration/sound feedback (see scanFeedback.ts). */
  private onOutcome: ((outcome: ScanEvent, code: string) => void) | null = null;
  private adding = new Set<string>(); // items between appearing in the batch and their save finishing
  listenForOutcomes = (listener: ((outcome: ScanEvent, code: string) => void) | null) => { this.onOutcome = listener; };
  private outcome(outcome: ScanEvent, code: string) {
    try { this.onOutcome?.(outcome, code); } catch { /* feedback must never break scanning */ }
  }
  emit(patch: Partial<State>) {
    if (!this.active) return;
    this.state = { ...this.state, ...patch };
    this.listeners.forEach((listener) => listener());
  }
  stop = () => { this.active = false; this.epoch++; this.configRequest++; };
  valid() {
    const batch = this.state.batch;
    const current = this.state.catalog?.types.find((type) => type.id === batch?.traceType.id);
    return Boolean(batch && current?.child_type_id && current.parent_type_id === batch.traceType.parent_type_id &&
      current.child_type_id === batch.traceType.child_type_id);
  }
  storageFailed = (cause: unknown) => {
    this.epoch++;
    this.pending.clear();
    this.emit({ error: `Couldn't save the draft on this device: ${message(cause)}`, storageError: true, phase: null, checking: 0 });
  };
  persist(batch: TraceScanDraft, replace = false) {
    this.emit({ batch });
    const job = this.writes.then(() => saveTraceScanDraft(batch, replace));
    this.writes = job;
    void job.catch(this.storageFailed); // Retain the draft and expose Retry saving.
    return job;
  }
  refresh = async () => {
    const request = ++this.configRequest;
    this.emit({ loading: true, error: "" });
    let cached: ScanCatalog | null = null;
    try {
      cached = await readScanCatalog(this.queue.scope);
      const catalog = this.online ? await refreshScanCatalog(this.client, this.queue.scope) : cached;
      if (!this.active || request !== this.configRequest) return;
      if (!catalog) throw new Error("Connect once to load your company's trace types before scanning offline.");
      this.emit({ catalog, loading: false });
      if (!this.state.batch && catalog.types.length) await this.choose(rememberedType(this.queue.scope, catalog.types)!);
      else if (this.state.batch && !this.valid()) this.setPhase(null);
    } catch (cause) {
      if (!this.active || request !== this.configRequest) return;
      // Cached definitions provide the explicit offline recovery path. Every
      // submitted item is still checked by the server before a link is committed.
      this.emit({ catalog: cached ?? this.state.catalog, loading: false, error: message(cause) });
      if (cached && !this.state.batch && cached.types.length) await this.choose(rememberedType(this.queue.scope, cached.types)!);
      this.emit({ error: message(cause) });
    }
  };
  choose = async (type: TraceType) => {
    if (this.state.saving || this.state.storageError) return;
    const previous = this.state.batch;
    const epoch = ++this.epoch;
    this.pending.clear();
    this.emit({ phase: null, loading: true, checking: 0, error: "", notice: "" });
    try {
      await this.writes;
      const saved = await readTraceScanDraft(this.queue.scope, type.id);
      if (!this.active || epoch !== this.epoch) return;
      const batch = saved ?? newTraceScanDraft(this.queue.scope, type);
      rememberType(this.queue.scope, type.id);
      this.emit({ batch });
      if (!saved) await this.persist(batch);
      if (this.active && epoch === this.epoch) this.emit({ loading: false, phase: this.valid() ? batch.parent ? "children" : "parent" : null });
    } catch (cause) {
      if (this.active && epoch === this.epoch) this.emit({ batch: this.state.batch ?? previous, loading: false, error: message(cause) });
      else if (this.active && this.state.storageError) this.emit({ loading: false });
    }
  };
  selectType = (id: string) => {
    const type = this.state.catalog?.types.find((candidate) => candidate.id === id);
    if (type) void this.choose(type);
  };
  setPhase = (phase: ScanPhase | null) => {
    if (this.state.saving || this.state.storageError) return;
    if (phase && !this.valid()) return;
    if (phase === "children" && !this.state.batch?.parent) {
      this.emit({ error: "Scan the parent item first." }); return;
    }
    this.epoch++;
    this.pending.clear();
    this.emit({ phase, checking: 0, error: "" });
  };
  scan = async (value: string, manualPhase?: ScanPhase): Promise<boolean> => {
    const batch = this.state.batch;
    const phase = manualPhase ?? this.state.phase;
    if (!this.active || !batch || !phase || this.state.loading || this.state.saving || this.state.storageError || !this.valid()) return false;
    const id = parseItemId(value);
    if (!id) { this.emit({ error: "That isn't an item QR code or UUID." }); this.outcome("rejected", value); return false; }
    if (phase === "children" && !batch.parent) { this.emit({ error: "Scan the parent item first." }); this.outcome("rejected", value); return false; }
    // Already in the batch. The parent's code often stays in the camera frame while children
    // are scanned, so only a repeated child gets the "already added" buzz.
    if (phase === "children" && id === batch.parent?.id) return true;
    if (phase === "children" && batch.children.some((item) => item.id === id)) {
      // Not while it's still being added: the camera keeps seeing it during the save.
      this.outcome(this.adding.has(id) ? "seen" : "duplicate", id);
      return true;
    }
    const epoch = this.epoch;
    const key = `${epoch}:${phase}:${id}`;
    if (this.pending.has(key) || (phase === "parent" && this.pending.size)) {
      this.outcome("seen", id); // still being looked up
      return false;
    }
    this.outcome("seen", id); // starting a lookup counts as a sighting too
    this.pending.add(key);
    this.emit({ checking: this.pending.size, error: "", notice: "" });
    const expected = phase === "parent" ? { id: batch.traceType.parent_type_id, name: batch.traceType.parent_name }
      : { id: batch.traceType.child_type_id!, name: batch.traceType.child_name ?? "Item" };
    const scannedAt = new Date();
    let marked = false; // only this call's own mark is cleared below
    try {
      const item = await lookupScannedItem(this.client, this.queue.scope, id, expected, this.online, scannedAt);
      if (!this.active || epoch !== this.epoch || this.state.storageError) return false;
      const current = this.state.batch!;
      if (phase === "parent" && current.children.length && current.parent?.id !== id) {
        throw new Error("Remove the child items before changing this batch's parent.");
      }
      const next = phase === "parent" ? updateBatchItems(current, item, current.children)
        : updateBatchItems(current, current.parent, current.children.some((child) => child.id === id) ? current.children : [...current.children, item]);
      this.adding.add(id);
      marked = true;
      const saving = this.persist(next);
      if (phase === "parent" && this.state.phase === "parent") this.emit({ phase: "children" });
      await saving;
      // Saved: tell the worker even if they tapped a scan button meanwhile (that starts
      // a new epoch but doesn't undo this item).
      const kept = this.state.batch?.parent?.id === id || this.state.batch?.children.some((child) => child.id === id);
      if (this.active && kept) this.outcome("added", id); // not if it was removed while saving
      return true;
    } catch (cause) {
      if (this.active && epoch === this.epoch) { this.emit({ error: message(cause) }); this.outcome("rejected", id); }
      else if (this.active && this.state.storageError) this.outcome("rejected", id); // the draft couldn't be saved
      return false; // Retained draft/error is the recovery path, including storage failures.
    } finally {
      if (marked) this.adding.delete(id);
      this.pending.delete(key);
      this.emit({ checking: this.pending.size });
    }
  };
  removeChild = (id: string) => {
    if (this.state.saving || this.state.storageError || !this.state.batch) return;
    this.setPhase(null);
    const batch = this.state.batch;
    void this.persist(updateBatchItems(batch, batch.parent, batch.children.filter((child) => child.id !== id)));
  };
  metadata = (locationId: string | null, note: string) => {
    if (this.state.saving || this.state.storageError || !this.state.batch) return;
    const batch = this.state.batch;
    void this.persist({ ...batch, link: { ...batch.link, location_id: locationId, details: { ...batch.link.details, note } } });
  };
  retryStorage = async () => {
    const batch = this.state.batch;
    if (!batch || this.state.saving) return;
    try {
      await saveTraceScanDraft(batch);
      this.writes = Promise.resolve();
      this.emit({ error: "", storageError: false, loading: false });
    } catch (cause) { this.storageFailed(cause); }
  };
  startNew = async () => {
    if (!this.state.batch || this.state.saving || this.state.storageError) return;
    const type = this.state.catalog?.types.find((entry) => entry.id === this.state.batch!.traceType.id);
    if (!type) return;
    this.setPhase(null);
    try { await this.persist(newTraceScanDraft(this.queue.scope, type), true); }
    catch (cause) { this.storageFailed(cause); }
  };
  submit = async () => {
    const batch = this.state.batch;
    if (!batch || this.state.saving || this.state.storageError || this.pending.size || !this.valid()) return false;
    if (!batch.parent || !batch.children.length) { this.emit({ error: "Scan one parent and at least one child item." }); return false; }
    this.setPhase(null);
    this.emit({ saving: true, error: "" });
    let saved = false;
    try {
      await this.writes;
      await this.queue.enqueue(batch);
      saved = true;
      if (!this.active) return saved;
      this.onQueued();
      const fresh = newTraceScanDraft(this.queue.scope, batch.traceType);
      this.emit({ notice: `${batch.children.length} ${batch.traceType.child_name ?? "item"} item(s) saved on this device for syncing.` });
      await this.persist(fresh);
    } catch (cause) {
      // A rejected handoff keeps the editable batch. A rejected new-draft save
      // keeps the already-queued batch plus a recoverable empty draft on screen.
      this.emit({ error: message(cause) });
    } finally { this.emit({ saving: false }); }
    return saved;
  };
}

export function useTraceScanner({ client, queue, online, onQueued, onOutcome }: {
  client: SupabaseClient; queue: LinkQueue; online: boolean; onQueued: () => void;
  onOutcome?: (outcome: ScanEvent, code: string) => void;
}) {
  const controller = useMemo(() => new TraceScanner(client, queue, onQueued), [client, queue, onQueued]);
  useEffect(() => {
    controller.listenForOutcomes(onOutcome ?? null);
    return () => controller.listenForOutcomes(null);
  }, [controller, onOutcome]);
  const state = useSyncExternalStore(controller.subscribe, controller.snapshot, controller.snapshot);
  useEffect(() => { controller.start(); return controller.stop; }, [controller]);
  useEffect(() => {
    controller.connection(online);
    const first = setTimeout(controller.refresh, 0);
    return () => clearTimeout(first);
  }, [controller, online]);
  return { ...state, configured: Boolean(state.batch && state.catalog?.types.some((type) => type.id === state.batch!.traceType.id &&
    type.child_type_id && type.parent_type_id === state.batch!.traceType.parent_type_id && type.child_type_id === state.batch!.traceType.child_type_id)),
    selectType: controller.selectType, scan: controller.scan, setPhase: controller.setPhase, removeChild: controller.removeChild,
    metadata: controller.metadata, retryStorage: controller.retryStorage, startNew: controller.startNew,
    submit: controller.submit, refresh: controller.refresh };
}
