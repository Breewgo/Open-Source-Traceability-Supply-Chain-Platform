import { redirect } from "next/navigation";

// This screen moved into the manager dashboard (Object Data); keep old links working.
export default function Page() {
  redirect("/admin?section=objects");
}
