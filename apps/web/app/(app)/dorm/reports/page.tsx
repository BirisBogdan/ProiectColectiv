import { Suspense } from "react";
import { ReportsScreen } from "./ReportsScreen";

// Reads ?sent=1 (the confirmation after a new report) on the client, inside Suspense.
export default function ReportsPage() {
  return (
    <Suspense>
      <ReportsScreen />
    </Suspense>
  );
}
