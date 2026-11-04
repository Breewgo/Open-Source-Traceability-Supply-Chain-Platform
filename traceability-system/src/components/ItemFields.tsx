import { fieldValue, type FieldDefinition } from "@/lib/items";

type Props = {
  fields: FieldDefinition[];
  values: Record<string, string>;
  onChange: (key: string, value: string) => void;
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
        return (
          <div key={def.key} className="flex flex-col gap-1.5">
            <label htmlFor={id} className="text-sm font-medium text-gray-700">
              {def.label}
              {def.required && <span className="text-red-700"> *</span>}
              {!def.is_public && <span className="font-normal text-gray-500"> (private)</span>}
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
            {Object.hasOwn(errors, def.key) && <p className="text-sm font-medium text-red-700">{errors[def.key]}</p>}
          </div>
        );
      })}
    </>
  );
}
