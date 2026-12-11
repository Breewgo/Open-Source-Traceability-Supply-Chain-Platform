"use client";

import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import Link from "next/link";
import type { SupabaseClient } from "@supabase/supabase-js";
import AdminFormDialog from "@/components/AdminFormDialog";
import Button from "@/components/ButtonMobile";
import Card from "@/components/MobileCard";
import ItemFields, { inputClasses } from "@/components/ItemFields";
import ObjectQrPrint from "@/components/ObjectQrPrint";
import {
  fetchFieldDefinitions,
  fetchItemTypes,
  registerItem,
  traceUrl,
  validateItemData,
  type FieldDefinition,
  type ItemFieldValues,
  type ItemType,
} from "@/lib/items";
import { qrSvgDataUrl } from "@/lib/qrImage";
import { newId } from "@/lib/uuid";

type Props = {
  client: SupabaseClient;
  userId: string;
  companyId: string;
  canPrintLabels?: boolean;
  origin?: string; // where the app is served; the QR code links back to it
  dialog?: { type: ItemType; onClose: () => void; onRegistered: () => void };
};

// Signed-in users register items. Admins can print a label for the item's consumer page.
export default function RegisterItem({ client, userId, companyId, canPrintLabels = false, origin, dialog }: Props) {
  const uid = useId();
  const [types, setTypes] = useState<ItemType[] | null>(null);
  const [typeId, setTypeId] = useState(dialog?.type.id ?? "");
  const [fields, setFields] = useState<FieldDefinition[] | null>(null);
  const [values, setValues] = useState<ItemFieldValues>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [loadError, setLoadError] = useState("");
  const [submitError, setSubmitError] = useState("");
  const [saving, setSaving] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [created, setCreated] = useState<{
    id: string; type: string; url: string; isRoute: boolean; data: Record<string, unknown>; fields: FieldDefinition[];
  } | null>(null);
  const [qr, setQr] = useState("");
  const [qrError, setQrError] = useState("");
  const [generating, setGenerating] = useState(false);
  const pending = useRef(false);
  const registrationId = useRef<string | null>(null);
  const needsTypes = !dialog && !types;

  useEffect(() => {
    if (!needsTypes) return;
    let active = true;
    fetchItemTypes(client).then(
      (loaded) => active && setTypes(loaded),
      (e: Error) => active && setLoadError(e.message),
    );
    return () => { active = false; };
  }, [client, needsTypes, attempt]);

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
  }, [client, typeId, attempt]);

  function chooseType(id: string) {
    setTypeId(id);
    setFields(null);
    setValues({});
    setErrors({});
    setLoadError("");
    setSubmitError("");
    registrationId.current = null;
  }

  async function generateQr(url: string) {
    setGenerating(true);
    setQrError("");
    try {
      setQr(await qrSvgDataUrl(url));
    } catch (cause) {
      setQrError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setGenerating(false);
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!fields || pending.current) return;
    setSubmitError("");
    const { errors: errs, data } = validateItemData(fields, values);
    setErrors(errs);
    if (Object.keys(errs).length) return;
    pending.current = true;
    setSaving(true);
    let id: string;
    try {
      registrationId.current ??= newId();
      id = await registerItem(client, { id: registrationId.current, itemTypeId: typeId, data, userId, companyId });
    } catch (e) {
      setSubmitError(e instanceof Error ? e.message : String(e));
      return;
    } finally {
      pending.current = false;
      setSaving(false);
    }
    const type = dialog?.type.name ?? types?.find((t) => t.id === typeId)?.name ?? "Item";
    const isRoute = type.trim().toLowerCase() === "route";
    const url = traceUrl(origin ?? window.location.origin, id);
    setCreated({ id, type, url, isRoute, data, fields });
    dialog?.onRegistered();
    if (canPrintLabels) await generateQr(url);
  }

  function startOver() {
    setCreated(null);
    setValues({});
    setErrors({});
    setQr("");
    setQrError("");
    registrationId.current = null;
  }

  function shell(body: ReactNode) {
    if (!dialog) return body;
    return (
      <AdminFormDialog title={`Register ${dialog.type.name}`} busy={saving || generating} onClose={dialog.onClose}>
        {body}
      </AdminFormDialog>
    );
  }

  if (created) {
    return shell(
      <Card>
        <div className="flex flex-col items-center gap-3 text-center">
          <h2 className="text-xl font-bold text-gray-900">{created.isRoute ? "Route item registered" : `${created.type} registered`}</h2>
          {canPrintLabels && (
            <>
              {/* eslint-disable-next-line @next/next/no-img-element -- generated data URL, nothing to optimize */}
              {qr && <img src={qr} alt={`QR code for ${created.type} ${created.id}`} className="size-56 max-w-full bg-white object-contain" />}
              {generating && <p role="status" className="text-sm">Creating QR code…</p>}
              {qrError && <p role="alert" className="text-sm text-red-700">Item saved. QR code failed to generate. {qrError}</p>}
            </>
          )}
          <p className="break-all font-mono text-sm text-gray-900">{created.id}</p>
          <p className="text-xs font-normal text-gray-600">
            {created.isRoute ? (
              <>Choose this Route item in Shipping route to record its shipment. Scanning its QR opens its{" "}
                <a href={created.url} className="underline">consumer shipment page</a>.</>
            ) : canPrintLabels ? (
              <>Print this label and stick it on the {created.type.toLowerCase()}. Scanning it opens{" "}
                <a href={created.url} className="underline">its consumer page</a>.</>
            ) : <a href={created.url} className="underline">View consumer page</a>}
          </p>
        </div>
        <div className="flex flex-col gap-2 print:hidden">
          {canPrintLabels && qrError && <Button onClick={() => generateQr(created.url)}>Retry QR code</Button>}
          {canPrintLabels && qr && (
            <ObjectQrPrint records={[{ id: created.id, data: created.data, type: { name: created.type, fields: created.fields } }]}
              origin={origin} buttonLabel="Print label" />
          )}
          <Button variant="secondary" disabled={generating} onClick={startOver}>
            Register another
          </Button>
          {dialog && <Button variant="secondary" disabled={generating} onClick={dialog.onClose}>Done</Button>}
        </div>
      </Card>
    );
  }

  return shell(
    <form onSubmit={handleSubmit} noValidate>
      <Card>
        <fieldset disabled={saving}>
        {!dialog && <div className="flex flex-col gap-1.5">
          <label htmlFor={`${uid}-item-type`} className="text-sm font-medium text-gray-700">
            Item type
          </label>
          <select id={`${uid}-item-type`} value={typeId} onChange={(e) => chooseType(e.target.value)} className={inputClasses} disabled={!types}>
            <option value="">{types ? "Choose a type…" : "Loading…"}</option>
            {types?.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </div>}

        {typeId && !fields && !loadError && <p className="text-sm font-normal text-gray-600">Loading fields…</p>}
        {fields?.length === 0 && <p className="text-sm font-normal text-gray-600">This type has no fields yet.</p>}

        {fields && (
          <ItemFields
            idPrefix={uid}
            fields={fields}
            values={values}
            errors={errors}
            onChange={(key, value) => setValues((v) => ({ ...v, [key]: value }))}
          />
        )}
        </fieldset>

        {(loadError || submitError) && (
          <p role="alert" className="text-sm font-medium text-red-700">
            {loadError || submitError}
          </p>
        )}
        {loadError && <Button variant="secondary" onClick={() => { setLoadError(""); setAttempt((value) => value + 1); }}>
          Retry loading form
        </Button>}

        <Button type="submit" disabled={!fields || saving}>
          {saving ? "Saving…" : canPrintLabels
            ? dialog?.type.name.trim().toLowerCase() === "route" ? "Register Route item and create QR code" : "Register and create QR code"
            : typeId && (dialog?.type.name ?? types?.find((type) => type.id === typeId)?.name)?.trim().toLowerCase() === "route"
              ? "Register Route item"
              : "Register item"}
        </Button>
        {!dialog && <p className="text-center text-xs font-normal text-gray-600">
          Needs a connection. <Link href="/employee" className="underline">Back to scanning</Link>
        </p>}
      </Card>
    </form>
  );
}
