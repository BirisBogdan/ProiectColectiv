import { Suspense } from "react";
import { LaundryScreen } from "./LaundryScreen";

// The chosen day is in the URL (?day=2026-11-25), read on the client inside Suspense.
export default function LaundryPage() {
  return (
    <Suspense>
      <LaundryScreen />
    </Suspense>
  );
}
