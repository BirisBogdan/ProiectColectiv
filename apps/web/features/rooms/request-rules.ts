// The rules of create_room_request (migration 20261215100100_room_requests.sql): "demo, de
// confirmat cu decanatul" (TODO.md, etapa a 7-a). The database checks them; the form only uses
// them for its hints and messages, and the mock (./mock/requests.ts) applies them the same way.
// Change them here and in the migration together.

const HOUR_MS = 60 * 60_000;
const DAY_MS = 24 * HOUR_MS;

/** At least 24 hours before the start (c_min_lead). */
export const MIN_NOTICE_MS = DAY_MS;
/** At most 30 days ahead (c_max_ahead). */
export const MAX_AHEAD_MS = 30 * DAY_MS;
/** At most 4 hours long (c_max_duration). */
export const MAX_DURATION_MS = 4 * HOUR_MS;
/** Between 08:00 and 22:00, Romanian time (c_opens_at, c_closes_at). */
export const OPENS_AT = "08:00";
export const CLOSES_AT = "22:00";
/** At most 3 requests waiting for an answer, per student (c_max_pending). */
export const MAX_PENDING = 3;
/** The reason: 20 to 500 characters, the room_requests_reason_length check. */
export const REASON_MIN = 20;
export const REASON_MAX = 500;
