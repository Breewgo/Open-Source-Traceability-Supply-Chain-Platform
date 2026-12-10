"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import AdminFormDialog from "@/components/AdminFormDialog";
import { Button, ErrorText, Input, Label, Muted } from "@/components/ui";
import TraceItemPicker from "@/components/TraceItemPicker";
import { newLinkDraft, newLocationDraft, saveLink, saveLocation, type Location } from "@/lib/links";
import { updateTraceInstance, type TraceEvent, type TraceInstanceType } from "@/lib/traceData";

type Props = {
  client: SupabaseClient; traceType: TraceInstanceType; locations: Location[];
  record?: TraceEvent; returnFocusTo?: HTMLElement | null; onSaved: () => void; onCancel: () => void;
};

export default function TraceInstanceForm({ client, traceType, locations, record, returnFocusTo, onSaved, onCancel }: Props) {
  const [draft, setDraft] = useState(() => record ?? newLinkDraft({ parentItemId: "", childItemIds: [], traceTypeId: traceType.id }));
  const [locationChoice, setLocationChoice] = useState(record?.location_id ?? "");
  const [locationDraft, setLocationDraft] = useState(() => newLocationDraft(""));
  const [createdLocation, setCreatedLocation] = useState<Location | null>(null);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const pending = useRef(false);
  const active = useRef(true);
  useEffect(() => { active.current = true; return () => { active.current = false; }; }, []);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (pending.current) return;
    if (!draft.parent_item_id || !draft.child_item_ids.length) {
      setError("Select one parent item and at least one linked item.");
      return;
    }
    if (!record && !traceType.child_type_id) { setError("This parent type no longer accepts linked items."); return; }
    if (locationChoice === "new" && !locationDraft.name.trim()) { setError("Give the location a name."); return; }
    pending.current = true;
    setSaving(true);
    setError("");
    try {
      let locationId = locationChoice || null;
      if (locationChoice === "new") {
        const location = await saveLocation(client, locationDraft);
        if (!active.current) return;
        setCreatedLocation(location);
        setLocationChoice(location.location_id);
        locationId = location.location_id;
      }
      const submitted = { ...draft, location_id: locationId };
      setDraft(submitted);
      if (record) await updateTraceInstance(client, record, submitted);
      else await saveLink(client, submitted);
      if (active.current) onSaved();
    } catch (cause) {
      // Preserve all inputs and the event/location identities for an explicit retry.
      if (active.current) setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      pending.current = false;
      if (active.current) setSaving(false);
    }
  }

  const choices = [...locations, ...(createdLocation && !locations.some((l) => l.location_id === createdLocation.location_id) ? [createdLocation] : [])];
  const action = record ? "Edit" : "Create";
  const canPickItems = Boolean(traceType.parent_type_id && traceType.child_type_id);
  const oldLinkedItems = record?.children.filter((item) =>
    item.type_name !== traceType.child_name && draft.child_item_ids.includes(item.id));
  return (
    <AdminFormDialog title={`${action} ${traceType.name} instance`} wide busy={saving} onClose={onCancel}
      returnFocusTo={returnFocusTo}>
      <form aria-label={`${action} trace instance`} onSubmit={submit}>
        {!record && <Muted>Link registered items. The event time is captured when this form opens.</Muted>}
        <fieldset disabled={saving}>
          {(!record || canPickItems) && <TraceItemPicker client={client} typeId={traceType.parent_type_id} typeName={traceType.parent_name}
            label="Parent Item" selected={draft.parent_item_id ? [draft.parent_item_id] : []}
            onChange={([id]) => setDraft((previous) => ({ ...previous, parent_item_id: id }))} />}
          {canPickItems && traceType.child_type_id && <TraceItemPicker key={traceType.child_type_id} client={client}
            typeId={traceType.child_type_id} typeName={traceType.child_name ?? "Item"} label="Linked Items" multiple
            selected={draft.child_item_ids} onChange={(ids) => setDraft((previous) => ({ ...previous, child_item_ids: ids }))} />}
          {record && !canPickItems && <dl className="grid gap-2 break-all text-sm">
            <dt className="font-semibold">Parent Item</dt><dd>{record.parent.type_name} {record.parent.id}</dd>
            <dt className="font-semibold">Linked Items</dt>
            {record.children.map((item) => <dd key={item.id}>{item.type_name} {item.id}</dd>)}
          </dl>}
          {canPickItems && Boolean(oldLinkedItems?.length) && <ul className="mt-2 grid gap-2 text-sm">
            {oldLinkedItems?.map((item) => <li className="flex flex-wrap items-center justify-between gap-2 break-all" key={item.id}>
              <span>{item.type_name} {item.id}</span>
              <Button variant="secondary" aria-label={`Remove ${item.type_name} ${item.id}`}
                onClick={() => setDraft((previous) => ({ ...previous, child_item_ids: previous.child_item_ids.filter((id) => id !== item.id) }))}>
                Remove
              </Button>
            </li>)}
          </ul>}
          <Label htmlFor="trace-location">Location (optional)</Label>
          <select id="trace-location" className="w-full rounded-lg border border-zinc-300 p-3" value={locationChoice}
            onChange={(event) => setLocationChoice(event.target.value)}>
            <option value="">No location</option>
            {choices.map((location) => <option key={location.location_id} value={location.location_id}>{location.name}</option>)}
            {!createdLocation && <option value="new">Create a location…</option>}
          </select>
          {locationChoice === "new" && <div className="mt-3 rounded-lg bg-zinc-50 p-3">
            <Label htmlFor="trace-location-name">Location name</Label>
            <Input id="trace-location-name" maxLength={128} value={locationDraft.name}
              onChange={(event) => setLocationDraft({ ...locationDraft, name: event.target.value })} />
            <Label htmlFor="trace-location-type">Location type (optional)</Label>
            <Input id="trace-location-type" maxLength={32} value={locationDraft.location_type ?? ""}
              onChange={(event) => setLocationDraft({ ...locationDraft, location_type: event.target.value || null })} />
            <Label htmlFor="trace-location-address">Address (optional)</Label>
            <Input id="trace-location-address" maxLength={255} value={locationDraft.address ?? ""}
              onChange={(event) => setLocationDraft({ ...locationDraft, address: event.target.value || null })} />
            <Muted>A saved location remains available if linking fails.</Muted>
          </div>}
          <Label htmlFor="trace-notes">Notes (optional)</Label>
          <textarea id="trace-notes" className="w-full rounded-lg border border-zinc-300 p-3" rows={3}
            value={String(draft.details.note ?? "")} onChange={(event) => {
              const note = event.target.value;
              setDraft((previous) => ({ ...previous, details: { ...previous.details, note } }));
            }} />
          <ErrorText>{error}</ErrorText>
          <div className="mt-4 flex gap-3">
            <Button type="submit">{saving ? "Saving…" : record ? "Save changes" : "Save instance"}</Button>
            <Button variant="secondary" onClick={onCancel}>Cancel</Button>
          </div>
        </fieldset>
      </form>
    </AdminFormDialog>
  );
}
