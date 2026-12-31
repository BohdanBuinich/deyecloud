/** What went wrong, short enough to store and log. */
export const errorText = (error: unknown, max = 300): string =>
  (error instanceof Error ? error.message : String(error)).slice(0, max);
