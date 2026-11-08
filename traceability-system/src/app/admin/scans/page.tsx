import { redirect } from "next/navigation";

// This screen moved into the manager dashboard (Trace Data); keep old links working.
export default function Page() {
  redirect("/admin?section=trace");
}
