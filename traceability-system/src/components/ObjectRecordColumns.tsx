"use client";

import { useState, type ReactNode } from "react";
import { toKey, type ItemTypeSummary } from "@/lib/itemTypes";
import { itemFieldText } from "@/lib/items";
import { shortObjectId, type ObjectRecordDetails } from "@/lib/objectRecords";

type Column = {
  id: string;
  label: string;
  shownByDefault: boolean;
  className: string;
  render: (record: ObjectRecordDetails) => ReactNode;
};
type Layout = { key: string; overrides: URLSearchParams; sessionOnly: boolean };
export type ObjectColumnField = Pick<ItemTypeSummary["fields"][number], "key" | "label">;

function readLayout(key: string): Layout {
  const empty = new URLSearchParams();
  if (typeof window === "undefined") return { key, overrides: empty, sessionOnly: false };
  try {
    const stored = window.localStorage.getItem(key);
    return { key, overrides: new URLSearchParams(stored ?? ""), sessionOnly: false };
  } catch (error) {
    if (!(error instanceof DOMException)) throw error;
    // Storage may be blocked. Column choices still work for this visit.
    return { key, overrides: empty, sessionOnly: true };
  }
}

function fieldText(record: ObjectRecordDetails, key: string): string {
  return Object.hasOwn(record.data, key) ? itemFieldText(record.data[key]) : "";
}

function nameFieldFor(typeName: string, fields: ObjectColumnField[]) {
  const nameKeys = ["name", `${toKey(typeName)}_name`];
  return fields.find(({ key, label }) => nameKeys.includes(key) || nameKeys.includes(toKey(label))) ??
    fields.find(({ key }) => key.endsWith("_name"));
}

export function useObjectRecordColumns(typeId: string, typeName: string, userId: string, fields: ObjectColumnField[]) {
  const key = `traceability.object-columns:${encodeURIComponent(userId)}:${encodeURIComponent(typeId)}`;
  const [layout, setLayout] = useState(() => readLayout(key));
  if (layout.key !== key) setLayout(readLayout(key));

  const nameField = nameFieldFor(typeName, fields);
  const orderedFields = nameField ? [nameField, ...fields.filter((field) => field !== nameField)] : fields;
  const columns: Column[] = [
    ...orderedFields.map(({ key, label }, index) => ({
      id: `field:${key}`,
      label,
      shownByDefault: index < (nameField ? 1 : 2),
      className: "min-w-32 max-w-72 wrap-anywhere font-medium",
      render: (record: ObjectRecordDetails) => fieldText(record, key) || "—",
    })),
    {
      id: "created", label: "Created", shownByDefault: true, className: "whitespace-nowrap font-mono",
      render: ({ created_at }) => <time dateTime={created_at}>{new Date(created_at).toLocaleString()}</time>,
    },
    {
      id: "short-id", label: `${typeName} ID`, shownByDefault: false, className: "whitespace-nowrap font-medium",
      render: (record) => <abbr title={record.id} className="no-underline">{shortObjectId(record)}</abbr>,
    },
    {
      id: "uuid", label: "UUID", shownByDefault: false, className: "whitespace-nowrap font-mono text-xs",
      render: ({ id }) => id,
    },
  ];
  const choices = columns.map((column) => {
    const override = layout.overrides.get(column.id);
    return { ...column, visible: override === null ? column.shownByDefault : override === "1" };
  });

  function toggleColumn(id: string, visible: boolean) {
    const overrides = new URLSearchParams(layout.overrides);
    overrides.set(id, visible ? "1" : "0");
    try {
      window.localStorage.setItem(key, overrides.toString());
      setLayout({ key, overrides, sessionOnly: false });
    } catch (error) {
      if (!(error instanceof DOMException)) throw error;
      setLayout({ key, overrides, sessionOnly: true });
    }
  }

  return {
    choices, toggleColumn, sessionOnly: layout.sessionOnly, visible: choices.filter((column) => column.visible),
    recordLabel: (record: ObjectRecordDetails) => (nameField && fieldText(record, nameField.key)) || record.id,
    matches: (record: ObjectRecordDetails, query: string) => record.id.toLowerCase().includes(query) ||
      fields.some((field) => fieldText(record, field.key).toLowerCase().includes(query)),
  };
}

export default function ObjectRecordColumns({ choices, onToggle, sessionOnly }: {
  choices: { id: string; label: string; visible: boolean }[];
  onToggle: (id: string, visible: boolean) => void;
  sessionOnly: boolean;
}) {
  return (
    <details className="relative">
      <summary className="cursor-pointer list-none rounded-lg border border-zinc-300 bg-white px-4 py-2.5 font-semibold hover:bg-green-50">
        Columns <span aria-hidden="true">⌄</span>
      </summary>
      <fieldset className="absolute left-0 z-20 mt-1 grid max-h-72 w-52 gap-1 overflow-auto rounded-lg border border-gray-200 bg-white p-2 shadow-lg">
        <legend className="sr-only">Visible columns</legend>
        {choices.map(({ id, label, visible }) => (
          <label key={id} className="flex cursor-pointer items-start gap-2 rounded px-2 py-1.5 text-sm hover:bg-gray-100">
            <input type="checkbox" className="mt-0.5 size-4 shrink-0 accent-primary" checked={visible}
              onChange={(event) => onToggle(id, event.target.checked)} />
            <span className="min-w-0 wrap-anywhere">{label}</span>
          </label>
        ))}
        {sessionOnly && <p role="status" className="px-2 text-xs text-gray-600">Column choices apply during this visit.</p>}
      </fieldset>
    </details>
  );
}
