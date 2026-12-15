import { AdminRequestsScreen } from "./AdminRequestsScreen";

// TODO-75: /admin/requests, the faculty admin's queue. proxy.ts sends a request without a
// session to /login (on Supabase); the screen answers 404 to anyone who is not faculty_admin.
export default function AdminRequestsPage() {
  return <AdminRequestsScreen />;
}
