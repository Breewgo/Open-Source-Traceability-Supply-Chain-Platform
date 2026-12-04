import { geocodeAddress, type GeocodeAddress } from "@/lib/geocodeAddress";
import { parseItemId } from "@/lib/qr";
import { bearerToken, createAdminClient } from "@/lib/supabaseAdmin";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function readAddress(input: unknown): GeocodeAddress {
  if (!isRecord(input)) return {};
  const address: GeocodeAddress = {};
  for (const key of ["street", "city", "state", "postal", "country"] as const) {
    const value = input[key];
    if (typeof value === "string" && value.trim()) address[key] = value.trim();
  }
  return address;
}

export async function POST(request: Request) {
  const admin = createAdminClient();
  if (!admin) {
    return Response.json({ message: "Stop geocoding isn't configured on this server." }, { status: 503 });
  }

  const token = bearerToken(request);
  if (!token) return Response.json({ message: "Sign in again to record route stops." }, { status: 401 });
  const caller = await admin.auth.getUser(token);
  if (caller.error || !caller.data.user) {
    return Response.json({ message: "Sign in again to record route stops." }, { status: 401 });
  }

  const { data: profile, error: profileError } = await admin
    .from("profiles")
    .select("company_id, role, removed_at")
    .eq("id", caller.data.user.id)
    .maybeSingle();
  if (profileError) {
    console.error("Unable to verify route-stop geocoding caller.", profileError);
    return Response.json({ message: "Unable to verify your account." }, { status: 500 });
  }
  if (!profile || profile.removed_at || !["admin", "employee"].includes(profile.role)) {
    return Response.json({ message: "Your account cannot record route stops." }, { status: 403 });
  }

  let input: unknown;
  try {
    input = await request.json();
  } catch {
    return Response.json({ message: "Scan a valid truck item." }, { status: 400 });
  }
  const truckItemId = isRecord(input) ? parseItemId(input.truckItemId) : null;
  if (!truckItemId) return Response.json({ message: "Scan a valid truck item." }, { status: 400 });

  const { data: truck, error: truckError } = await admin
    .from("items")
    .select("data, item_type_id")
    .eq("id", truckItemId)
    .eq("company_id", profile.company_id)
    .maybeSingle();
  if (truckError) {
    console.error("Unable to load truck while recording route stop coordinates.", truckError);
    return Response.json({ message: "Unable to load this truck." }, { status: 500 });
  }
  if (!truck) return Response.json({ message: "This truck was not found." }, { status: 404 });

  const { data: itemType, error: typeError } = await admin
    .from("item_types")
    .select("name")
    .eq("id", truck.item_type_id)
    .eq("company_id", profile.company_id)
    .maybeSingle();
  if (typeError) {
    console.error("Unable to verify truck type while recording route stop coordinates.", typeError);
    return Response.json({ message: "Unable to verify this truck." }, { status: 500 });
  }
  if (typeof itemType?.name !== "string" || itemType.name.trim().toLowerCase() !== "truck") {
    return Response.json({ message: "This item is not a truck." }, { status: 400 });
  }

  try {
    return Response.json(await geocodeAddress(readAddress(truck.data)));
  } catch (error) {
    console.error("Unable to geocode route stop at scan time.", error);
    return Response.json({ message: "Coordinates could not be found for this stop." }, { status: 502 });
  }
}
