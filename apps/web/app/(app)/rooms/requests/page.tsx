import { MyRequestsScreen } from "./MyRequestsScreen";

// A static segment, so Next.js matches it before rooms/[id] (room-route.ts skips it too).
export default function MyRequestsPage() {
  return <MyRequestsScreen />;
}
