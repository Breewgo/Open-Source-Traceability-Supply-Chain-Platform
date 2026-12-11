import "server-only";

export type GeocodeAddress = {
  street?: string | null;
  city?: string | null;
  state?: string | null;
  postal?: string | null;
  country?: string | null;
};

export type Coordinates = { latitude: number; longitude: number };

const NOMINATIM_URL = "https://nominatim.openstreetmap.org/search";
const NOMINATIM_USER_AGENT = "Traceability System (https://github.com/cse120-ucm/F26-CSE-407)";
const MIN_REQUEST_INTERVAL = 1500;
const geocodeCache = new Map<string, Promise<Coordinates>>();
let geocodeQueue: Promise<void> = Promise.resolve();
let lastGeocodeStartedAt = 0;

function rateLimited<T>(fn: () => Promise<T>): Promise<T> {
  const result = geocodeQueue.then(async () => {
    const wait = MIN_REQUEST_INTERVAL - (Date.now() - lastGeocodeStartedAt);
    if (wait > 0) await new Promise<void>((resolve) => setTimeout(resolve, wait));
    lastGeocodeStartedAt = Date.now();
    return fn();
  });
  geocodeQueue = result.then(() => undefined, () => undefined);
  return result;
}

function addressKey(address: GeocodeAddress): string {
  return [address.street, address.city, address.state, address.postal, address.country]
    .map((part) => part?.trim().toLowerCase() ?? "")
    .join("|");
}

export async function geocodeAddress(address: GeocodeAddress): Promise<Coordinates> {
  const key = addressKey(address);
  const cached = geocodeCache.get(key);
  if (cached) return cached;

  if (![address.street, address.city, address.state, address.postal, address.country].some(Boolean)) {
    throw new Error("A truck location is missing its address.");
  }

  const request = rateLimited(async () => {
    const url = new URL(NOMINATIM_URL);
    if (address.street) url.searchParams.set("street", address.street);
    if (address.city) url.searchParams.set("city", address.city);
    if (address.state) url.searchParams.set("state", address.state);
    if (address.postal) url.searchParams.set("postalcode", address.postal);
    if (address.country) url.searchParams.set("country", address.country);
    url.searchParams.set("format", "json");
    url.searchParams.set("limit", "1");

    const response = await fetch(url, {
      headers: { "User-Agent": NOMINATIM_USER_AGENT },
      next: { revalidate: 60 * 60 * 24 * 7 },
    });
    if (!response.ok) throw new Error(`Nominatim returned HTTP ${response.status}.`);

    const results: unknown = await response.json();
    const first = Array.isArray(results) ? results[0] : null;
    if (!first || typeof first !== "object") {
      throw new Error("A truck location could not be geocoded.");
    }

    const { lat, lon } = first as { lat?: unknown; lon?: unknown };
    const latitude = typeof lat === "string" ? Number(lat) : NaN;
    const longitude = typeof lon === "string" ? Number(lon) : NaN;
    if (
      !Number.isFinite(latitude) ||
      !Number.isFinite(longitude) ||
      latitude < -90 ||
      latitude > 90 ||
      longitude < -180 ||
      longitude > 180
    ) {
      throw new Error("Nominatim returned invalid truck address coordinates.");
    }
    return { latitude, longitude };
  }).catch((error: unknown) => {
    geocodeCache.delete(key);
    throw error;
  });

  geocodeCache.set(key, request);
  return request;
}
