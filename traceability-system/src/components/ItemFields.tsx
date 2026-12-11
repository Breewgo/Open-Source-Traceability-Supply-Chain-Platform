import { ADDRESS_PARTS, addressPart, readAddress } from "@/lib/address";
import { fieldValue, type FieldDefinition, type ItemFieldValue, type ItemFieldValues } from "@/lib/items";

type Props = {
  fields: FieldDefinition[];
  values: ItemFieldValues;
  onChange: (key: string, value: ItemFieldValue) => void;
  errors?: Record<string, string>;
  idPrefix?: string; // keeps ids unique when two forms are on one page
};

export const inputClasses =
  "w-full rounded-lg border border-gray-300 bg-tertiary px-3.5 py-3 text-base font-normal text-gray-900";

// The inputs for an item type's fields. The registration form and the form builder's
// preview both use this, so the preview is exactly what employees will fill in.
export default function ItemFields({ fields, values, onChange, errors = {}, idPrefix = "field-" }: Props) {
  return (
    <>
      {fields.map((def) => {
        const id = `${idPrefix}${def.key}`;
        const label = <>
          {def.label}
          {def.required && <span className="text-red-700"> *</span>}
          {!def.is_public && <span className="font-normal text-gray-500"> (private)</span>}
        </>;
        const error = Object.hasOwn(errors, def.key) && errors[def.key];
        if (def.field_type === "address") {
          const value = Object.hasOwn(values, def.key) ? values[def.key] : undefined;
          return (
            <fieldset key={def.key} className="grid gap-3 rounded-lg border border-gray-300 px-3 py-2.5 sm:grid-cols-2"
              aria-describedby={error ? `${id}-error` : undefined}>
              <legend className="px-1 text-sm font-medium text-gray-700">{label}</legend>
              {ADDRESS_PARTS.map(([part, partLabel]) => (
                <label key={part} className={`flex min-w-0 flex-col gap-1 text-sm font-medium text-gray-700 ${part === "name" || part === "street" ? "sm:col-span-2" : ""}`}>
                  {partLabel}
                  <input id={`${id}-${part}`} type="text" className={inputClasses} value={addressPart(value, part)}
                    onChange={(event) => onChange(def.key, { ...readAddress(value), [part]: event.target.value })} />
                </label>
              ))}
              {error && <p id={`${id}-error`} className="text-sm font-medium text-red-700 sm:col-span-2">{error}</p>}
            </fieldset>
          );
        }
        return (
          <div key={def.key} className="flex flex-col gap-1.5">
            <label htmlFor={id} className="text-sm font-medium text-gray-700">
              {label}
            </label>
            {def.field_type === "select" ? (
              <select id={id} value={fieldValue(values, def.key)} onChange={(e) => onChange(def.key, e.target.value)} className={inputClasses}>
                <option value="">Choose…</option>
                {def.options.map((o) => (
                  <option key={o} value={o}>
                    {o}
                  </option>
                ))}
              </select>
            ) : (
              <input
                id={id}
                type={def.field_type === "number" ? "number" : def.field_type === "date" ? "date" : "text"}
                inputMode={def.field_type === "number" ? "decimal" : undefined}
                value={fieldValue(values, def.key)}
                onChange={(e) => onChange(def.key, e.target.value)}
                className={inputClasses}
              />
            )}
            {error && <p className="text-sm font-medium text-red-700">{error}</p>}
          </div>
        );
      })}
    </>
  );
}
