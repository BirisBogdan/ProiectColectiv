// The dorm SQL functions (TODO-43..50) report expected problems by raising an exception with
// errcode P0001 and the error key as the message ('slot_taken', 'room_full', ...). These helpers
// turn that into the typed error unions of ../types.ts, so each page can show the right message.

export interface DbError {
  code?: string;
  message: string;
}

/** The error key, if the database raised one of `known`; otherwise "failed". */
export function dormError<E extends string>(error: DbError, known: readonly E[]): E | "failed" {
  if (error.code === "P0001" && (known as readonly string[]).includes(error.message)) {
    return error.message as E;
  }
  return "failed";
}

/** For functions whose result has no "failed": a known key, or an Error to throw. */
export function knownOrThrow<E extends string>(
  error: DbError,
  known: readonly E[],
  where: string,
): E {
  const key = dormError(error, known);
  if (key === "failed") throw new Error(`${where}: ${error.message}`);
  return key;
}
