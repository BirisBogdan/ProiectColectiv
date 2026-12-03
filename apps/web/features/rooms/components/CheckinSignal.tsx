import type { Messages } from "@/lib/i18n/messages";
import { messages } from "@/lib/i18n/messages";
import { useMessages } from "@/lib/i18n/use-locale";

export function checkinLabel(count: number, t: Messages["checkin"] = messages.ro.checkin): string {
  return count === 0 ? "" : t.people(count);
}

export function CheckinSignal({ count }: { count: number }) {
  const t = useMessages();
  if (count === 0) return null;

  // The count changes live (TODO-35); a polite live region lets screen readers hear it.
  return (
    <span aria-live="polite" className="text-xs text-fg-muted tabular-nums">
      {checkinLabel(count, t.checkin)}
    </span>
  );
}
