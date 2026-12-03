import { Suspense } from "react";
import { AnnouncementsScreen } from "./AnnouncementsScreen";

// Reads ?scope=floor (the filter) and ?posted=1 (the confirmation) on the client, inside Suspense.
export default function AnnouncementsPage() {
  return (
    <Suspense>
      <AnnouncementsScreen />
    </Suspense>
  );
}
