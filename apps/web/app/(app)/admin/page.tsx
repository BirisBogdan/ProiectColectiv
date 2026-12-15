import { redirect } from "next/navigation";

// /admin has one page for now: the room requests (TODO-75).
export default function AdminPage() {
  redirect("/admin/requests");
}
