"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import type { SupabaseClient } from "@supabase/supabase-js";
import Button from "@/components/ButtonMobile";
import Card from "@/components/MobileCard";
import {
  fetchFieldDefinitions,
  fetchItemTypes,
  registerItem,
  traceUrl,
  validateItemData,
  type FieldDefinition,
  type ItemType,
} from "@/lib/items";
import { qrSvgDataUrl } from "@/lib/qrImage";
import type { Profile } from "@/lib/session";

type Props = {
  client: SupabaseClient;
  userId: string;
  profile: Profile;
  origin?: string; // where the app is served; the QR code links back to it
};

const inputClasses = "w-full rounded-lg border border-gray-300 bg-tertiary px-3.5 py-3 text-base font-normal text-gray-900";

// Item Registration and QR Generation (#21): pick a type, fill in its fields, save,
// then print the QR code. The code opens the item's consumer page and is what
// employees scan in the field.
export default function RegisterItem({ client, userId, profile, origin }: Props) {
  const [types, setTypes] = useState<ItemType[] | null>(null);
  const [typeId, setTypeId] = useState("");
  const [fields, setFields] = useState<FieldDefinition[] | null>(null);
  const [values, setValues] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [loadError, setLoadError] = useState("");
  const [submitError, setSubmitError] = useState("");
  const [saving, setSaving] = useState(false);
  const [created, setCreated] = useState<{ id: string; type: string; url: string; qr: string } | null>(null);

  useEffect(() => {
    fetchItemTypes(client).then(setTypes, (e) => setLoadError(e.message));
  }, [client]);

  useEffect(() => {
    if (!typeId) return;
    let active = true;
    fetchFieldDefinitions(client, typeId).then(
      (defs) => active && setFields(defs),
      (e) => active && setLoadError(e.message)
    );
    return () => {
      active = false;
    };
  }, [client, typeId]);

  function chooseType(id: string) {
    setTypeId(id);
    setFields(null);
    setValues({});
    setErrors({});
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!fields) return;
    setSubmitError("");
    const { errors: errs, data } = validateItemData(fields, values);
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setSaving(true);
    try {
      const id = await registerItem(client, { itemTypeId: typeId, data, userId, companyId: profile.company_id });
      const url = traceUrl(origin ?? window.location.origin, id);
      const qr = await qrSvgDataUrl(url);
      setCreated({ id, type: types?.find((t) => t.id === typeId)?.name ?? "Item", url, qr });
    } catch (e) {
      setSubmitError(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  }

  function startOver() {
    setCreated(null);
    setValues({});
    setErrors({});
  }

  if (created) {
    return (
      <Card>
        <div className="flex flex-col items-center gap-3 text-center">
          <h2 className="text-xl font-bold text-gray-900">{created.type} registered</h2>
          {/* eslint-disable-next-line @next/next/no-img-element -- generated data URL, nothing to optimize */}
          <img src={created.qr} alt={`QR code for ${created.type} ${created.id}`} className="size-56 bg-white" />
          <p className="font-mono text-sm text-gray-900">{created.id}</p>
          <p className="text-xs font-normal text-gray-600">
            Print this label and stick it on the {created.type.toLowerCase()}. Scanning it opens{" "}
            <a href={created.url} className="underline">its consumer page</a>.
          </p>
        </div>
        <div className="flex flex-col gap-2 print:hidden">
          <Button onClick={() => window.print()}>Print label</Button>
          <Button variant="secondary" onClick={startOver}>
            Register another
          </Button>
        </div>
      </Card>
    );
  }

  return (
    <form onSubmit={handleSubmit} noValidate>
      <Card>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="item-type" className="text-sm font-medium text-gray-700">
            Item type
          </label>
          <select id="item-type" value={typeId} onChange={(e) => chooseType(e.target.value)} className={inputClasses} disabled={!types}>
            <option value="">{types ? "Choose a type…" : "Loading…"}</option>
            {types?.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </div>

        {typeId && !fields && !loadError && <p className="text-sm font-normal text-gray-600">Loading fields…</p>}
        {fields?.length === 0 && <p className="text-sm font-normal text-gray-600">This type has no fields yet.</p>}

        {fields?.map((def) => (
          <div key={def.key} className="flex flex-col gap-1.5">
            <label htmlFor={`field-${def.key}`} className="text-sm font-medium text-gray-700">
              {def.label}
              {def.required && <span className="text-red-700"> *</span>}
              {!def.is_public && <span className="font-normal text-gray-500"> (private)</span>}
            </label>
            {def.field_type === "select" ? (
              <select
                id={`field-${def.key}`}
                value={values[def.key] ?? ""}
                onChange={(e) => setValues((v) => ({ ...v, [def.key]: e.target.value }))}
                className={inputClasses}
              >
                <option value="">Choose…</option>
                {def.options.map((o) => (
                  <option key={o} value={o}>
                    {o}
                  </option>
                ))}
              </select>
            ) : (
              <input
                id={`field-${def.key}`}
                type={def.field_type === "number" ? "number" : def.field_type === "date" ? "date" : "text"}
                inputMode={def.field_type === "number" ? "decimal" : undefined}
                value={values[def.key] ?? ""}
                onChange={(e) => setValues((v) => ({ ...v, [def.key]: e.target.value }))}
                className={inputClasses}
              />
            )}
            {errors[def.key] && <p className="text-sm font-medium text-red-700">{errors[def.key]}</p>}
          </div>
        ))}

        {(loadError || submitError) && (
          <p role="alert" className="text-sm font-medium text-red-700">
            {loadError || submitError}
          </p>
        )}

        <Button type="submit" disabled={!fields || saving}>
          {saving ? "Saving…" : "Register and create QR code"}
        </Button>
        <p className="text-center text-xs font-normal text-gray-600">
          Needs a connection. <Link href="/employee" className="underline">Back to scanning</Link>
        </p>
      </Card>
    </form>
  );
}
