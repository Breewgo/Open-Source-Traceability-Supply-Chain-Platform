import { addressOptions, addressStopLabel } from "@/lib/address";
import { geocodeAddress } from "@/lib/geocodeAddress";
import { parseItemId } from "@/lib/qr";
import { bearerToken, createAdminClient } from "@/lib/supabaseAdmin";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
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

  const { data: fields, error: fieldsError } = await admin.from("field_definitions")
    .select("key, label").eq("item_type_id", truck.item_type_id).eq("field_type", "address");
  if (fieldsError) {
    console.error("Unable to load configured truck addresses.", fieldsError);
    return Response.json({ message: "Unable to load addresses for this truck." }, { status: 500 });
  }
  const choices = addressOptions(truck.data, fields ?? []);
  const addressKey = isRecord(input) ? input.addressKey : undefined;
  const selected = typeof addressKey === "string"
    ? choices.find(({ key }) => key === addressKey)
    : addressKey === undefined && choices.length === 1 ? choices[0] : undefined;
  if (!selected) {
    return Response.json({ message: "Choose a filled-in Address field on this truck." }, { status: 400 });
  }

  try {
    const coordinates = await geocodeAddress(selected.address);
    return Response.json({ ...coordinates, label: addressStopLabel(selected) });
  } catch (error) {
    console.error("Unable to geocode route stop at scan time.", error);
    return Response.json({ message: "Coordinates could not be found for this stop." }, { status: 502 });
  }
}
