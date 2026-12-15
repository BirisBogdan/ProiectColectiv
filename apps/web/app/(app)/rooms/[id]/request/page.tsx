import { Suspense } from "react";
import { RoomRequestScreen } from "./RoomRequestScreen";

// Reads ?start=&end= (a free interval chosen in the week view) on the client, inside Suspense.
// An unknown room already answers 404 in ../layout.tsx.
export default function RoomRequestPage() {
  return (
    <Suspense>
      <RoomRequestScreen />
    </Suspense>
  );
}
