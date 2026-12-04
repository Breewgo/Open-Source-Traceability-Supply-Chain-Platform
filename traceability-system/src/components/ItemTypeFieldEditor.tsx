import { Card, ErrorText, Muted } from "@/components/ui";
import { FIELD_TYPES, keyOf, parseOptions, type DraftField, type FieldType } from "@/lib/itemTypes";

const control = "w-full rounded-lg border border-zinc-300 bg-white px-3 py-2.5 text-base text-zinc-900";
const labelText = "mb-1 block text-sm font-semibold";

type FieldEditorProps = {
  uid: string;
  field: DraftField;
  index: number;
  count: number;
  error?: string;
  onChange: (patch: Partial<DraftField>) => void;
  onMove: (by: -1 | 1) => void;
  onRemove: () => void;
};

export default function ItemTypeFieldEditor({ uid, field, index, count, error, onChange, onMove, onRemove }: FieldEditorProps) {
  const id = (name: string) => `${uid}${field.localId}-${name}`;
  const name = field.label.trim() || `Field ${index + 1}`;
  const saved = Boolean(field.id);
  const key = keyOf(field);
  const options = parseOptions(field.optionsText);

  return (
    <Card>
      <div className="mb-2 flex items-center justify-between gap-2">
        <p className="font-semibold">Field {index + 1}</p>
        <div className="flex gap-1">
          <IconButton label={`Move ${name} up`} onClick={() => onMove(-1)} disabled={index === 0}>
            ↑
          </IconButton>
          <IconButton label={`Move ${name} down`} onClick={() => onMove(1)} disabled={index === count - 1}>
            ↓
          </IconButton>
          <IconButton label={`Remove ${name}`} onClick={onRemove} danger>
            ✕
          </IconButton>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_10rem]">
        <div>
          <label htmlFor={id("label")} className={labelText}>
            Label
          </label>
          <input
            id={id("label")}
            value={field.label}
            onChange={(e) => onChange({ label: e.target.value })}
            placeholder="e.g. Harvest Date"
            className={control}
          />
          {key && (
            <Muted className="mt-1 text-xs">
              Saved as <code>{key}</code>
              {saved ? " (fixed once saved)" : ""}
            </Muted>
          )}
        </div>
        <div>
          <label htmlFor={id("type")} className={labelText}>
            Type
          </label>
          <select
            id={id("type")}
            value={field.field_type}
            onChange={(e) => onChange({ field_type: e.target.value as FieldType })}
            disabled={saved}
            className={control}
          >
            {FIELD_TYPES.map((t) => (
              <option key={t.value} value={t.value}>
                {t.label}
              </option>
            ))}
          </select>
        </div>
      </div>
      {saved && <Muted className="mt-1 text-xs">To change a saved field&apos;s type, remove it and add a new field.</Muted>}

      {field.field_type === "select" && (
        <div className="mt-3">
          <label htmlFor={id("options")} className={labelText}>
            Choices (separate with commas)
          </label>
          <input
            id={id("options")}
            value={field.optionsText}
            onChange={(e) => onChange({ optionsText: e.target.value })}
            placeholder="Wonderful, Granada, Parfianka"
            className={control}
          />
          {options.length > 0 && (
            <ul aria-label={`${name} choices`} className="mt-2 flex flex-wrap gap-1.5">
              {options.map((o) => (
                <li key={o} className="rounded-full bg-zinc-100 px-2.5 py-0.5 text-xs">
                  {o}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      <div className="mt-3 flex flex-wrap gap-x-6 gap-y-2">
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            className="size-4 accent-green-700"
            checked={field.required}
            onChange={(e) => onChange({ required: e.target.checked })}
          />
          Required
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            className="size-4 accent-green-700"
            checked={field.is_public}
            onChange={(e) => onChange({ is_public: e.target.checked })}
          />
          Show on the consumer page
        </label>
      </div>
      <ErrorText>{error}</ErrorText>
    </Card>
  );
}

function IconButton({
  label,
  onClick,
  disabled,
  danger,
  children,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  danger?: boolean;
  children: string;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      disabled={disabled}
      className={`size-8 rounded-md border border-zinc-300 text-sm disabled:opacity-30 ${danger ? "text-red-700" : ""}`}
    >
      {children}
    </button>
  );
}
