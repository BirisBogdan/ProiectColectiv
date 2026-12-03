"use client";

import { useCallback, useEffect, useState } from "react";
import { getMyDorm, IS_DEMO } from "@/features/dorm/backend";
import { DormHome } from "@/features/dorm/components/DormHome";
import { JoinWithCode } from "@/features/dorm/components/JoinWithCode";
import type { MyDorm } from "@/features/dorm/mock/types";
import { useMessages } from "@/lib/i18n/use-locale";

type DormState =
  { status: "loading" } | { status: "error" } | { status: "ready"; dorm: MyDorm | null };

export default function DormPage() {
  const t = useMessages();
  const [state, setState] = useState<DormState>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  const reload = useCallback(() => setAttempt((value) => value + 1), []);

  useEffect(() => {
    let disposed = false;
    getMyDorm()
      .then((dorm) => {
        if (!disposed) setState({ status: "ready", dorm });
      })
      .catch(() => {
        if (!disposed) setState({ status: "error" });
      });
    return () => {
      disposed = true;
    };
  }, [attempt]);

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      {state.status === "loading" && (
        <p aria-live="polite" className="note">
          {t.dorm.loading}
        </p>
      )}
      {state.status === "error" && (
        <div
          role="alert"
          className="panel flex flex-wrap items-center justify-between gap-3 px-4 py-3"
        >
          <p className="text-sm text-fg-muted">{t.dorm.error}</p>
          <button type="button" onClick={reload} className="btn-secondary">
            {t.dorm.retry}
          </button>
        </div>
      )}
      {state.status === "ready" &&
        (state.dorm ? (
          <DormHome dorm={state.dorm} onLeft={reload} />
        ) : (
          <JoinWithCode onJoined={reload} />
        ))}
      {IS_DEMO && <p className="note">{t.dorm.demo}</p>}
    </div>
  );
}
