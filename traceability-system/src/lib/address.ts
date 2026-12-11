export const ADDRESS_PARTS = [
  ["name", "Stop name (optional)"],
  ["street", "Street"],
  ["city", "City"],
  ["state", "State or region"],
  ["postal", "Postal code"],
  ["country", "Country"],
] as const;

type AddressPart = (typeof ADDRESS_PARTS)[number][0];
export type Address = Partial<Record<AddressPart, string>>;
export type AddressOption = { key: string; label: string; address: Address };

export function addressPart(value: unknown, key: AddressPart): string {
  if (!value || typeof value !== "object" || !Object.hasOwn(value, key)) return "";
  const part = (value as Record<AddressPart, unknown>)[key];
  return typeof part === "string" ? part : "";
}

export function readAddress(value: unknown): Address {
  const address: Address = {};
  for (const [key] of ADDRESS_PARTS) {
    const part = addressPart(value, key).trim();
    if (part) address[key] = part;
  }
  return address;
}

export function hasAddress(address: Address): boolean {
  return Boolean(address.street || address.city || address.state || address.postal || address.country);
}

export function formatAddress(value: unknown): string {
  const address = readAddress(value);
  if (!hasAddress(address)) return "";
  const locality = [address.city, [address.state, address.postal].filter(Boolean).join(" "), address.country]
    .filter(Boolean).join(", ");
  return [address.name, address.street, locality].filter(Boolean).join(" · ");
}

export function addressOptions(data: unknown, fields: { key: string; label: string }[]): AddressOption[] {
  if (!data || typeof data !== "object") return [];
  const values = data as Record<string, unknown>;
  return fields.flatMap(({ key, label }) => {
    if (!Object.hasOwn(values, key)) return [];
    const address = readAddress(values[key]);
    return hasAddress(address) ? [{ key, label, address }] : [];
  });
}

export function addressStopLabel({ address, label }: AddressOption): string {
  return address.name || [address.city, address.state].filter(Boolean).join(", ") || label;
}
