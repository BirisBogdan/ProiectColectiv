import { Suspense } from "react";
import { ConsentScreen } from "./ConsentScreen";

// Reads ?next=, so it renders on the client inside Suspense.
export default function ConsentPage() {
  return (
    <Suspense>
      <ConsentScreen />
    </Suspense>
  );
}
