"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import AdminFormDialog from "@/components/AdminFormDialog";
import { Button, ErrorText, Input, Label, Muted } from "@/components/ui";
import type { ItemTypeSummary } from "@/lib/itemTypes";
import { newTraceTypeDraft, saveTraceType } from "@/lib/traceData";

type Props = { client: SupabaseClient; itemTypes: ItemTypeSummary[]; onSaved: (id: string) => void; onCancel: () => void };

export default function TraceTypeForm({ client, itemTypes, onSaved, onCancel }: Props) {
  const [draft, setDraft] = useState(newTraceTypeDraft);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const pending = useRef(false);
  const active = useRef(true);
  useEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
  const eligible = itemTypes.filter((type) => type.childTypeId && itemTypes.some((child) => child.id === type.childTypeId));

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (pending.current) return;
    if (!draft.name.trim() || draft.name.trim().length > 64) {
      setError("Give the trace a name of 1 to 64 characters.");
      return;
    }
    if (!eligible.some((type) => type.id === draft.parent_type_id)) {
      setError("Choose a parent item type that accepts linked items.");
      return;
    }
    pending.current = true;
    setSaving(true);
    setError("");
    try {
      const saved = await saveTraceType(client, draft);
      if (active.current) onSaved(saved.id);
    } catch (cause) {
      // Keep this draft's identity and values so Save can retry the same request.
      if (active.current) setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      pending.current = false;
      if (active.current) setSaving(false);
    }
  }

  return (
    <AdminFormDialog title="Add Trace" busy={saving} onClose={onCancel}>
      <form aria-label="Add trace" onSubmit={submit}>
        <Muted>Name a linking workflow, such as Harvest: Field → Bin.</Muted>
        <fieldset disabled={saving}>
          <Label htmlFor="trace-name">Trace name</Label>
          <Input id="trace-name" maxLength={64} value={draft.name}
            onChange={(event) => setDraft({ ...draft, name: event.target.value })} />
          <Label htmlFor="trace-parent-type">Parent Item type</Label>
          <select id="trace-parent-type" className="w-full rounded-lg border border-zinc-300 p-3"
            value={draft.parent_type_id} onChange={(event) => setDraft({ ...draft, parent_type_id: event.target.value })}>
            <option value="">Choose an item type</option>
            {eligible.map((type) => <option key={type.id} value={type.id}>
              {type.name} → {itemTypes.find((child) => child.id === type.childTypeId)!.name}
            </option>)}
          </select>
          {!eligible.length && <Muted>Add an object type that contains another type in Object Data first.</Muted>}
          <ErrorText>{error}</ErrorText>
          <div className="mt-4 flex gap-3">
            <Button type="submit" disabled={!eligible.length}>{saving ? "Saving…" : "Save trace"}</Button>
            <Button variant="secondary" onClick={onCancel}>Cancel</Button>
          </div>
        </fieldset>
      </form>
    </AdminFormDialog>
  );
}
