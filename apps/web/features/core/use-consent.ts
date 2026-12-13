"use client";

import { useEffect, useState } from "react";
import { getConsentStatus } from "./backend";
import type { ConsentState } from "./lib/consent";

/** Whether the signed-in user accepted the current policy; asked again when the user changes. */
export function useConsent(email: string | undefined): ConsentState {
  const [answer, setAnswer] = useState<{ email: string; state: ConsentState } | null>(null);

  useEffect(() => {
    if (!email) return;
    let disposed = false;
    getConsentStatus()
      .then((status): ConsentState => {
        if (!status) return "unknown";
        return status.accepted ? "accepted" : "missing";
      })
      .catch((): ConsentState => "unknown")
      .then((state) => {
        if (!disposed) setAnswer({ email, state });
      });
    return () => {
      disposed = true;
    };
  }, [email]);

  // An answer about another account (signed out, then in as someone else) does not count.
  return answer && answer.email === email ? answer.state : "loading";
}
