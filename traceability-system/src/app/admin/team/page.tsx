import { redirect } from "next/navigation";

// This screen moved into the manager dashboard (Users); keep old links working.
export default function Page() {
  redirect("/admin?section=users");
}
