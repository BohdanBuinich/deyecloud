/** The tables a backup holds, in the order it is made. Imports nothing: scripts/backup.ts reads it in Node. */
export const TABLES = ["samples", "daily", "device_samples", "settings", "channels"] as const;
export type Table = (typeof TABLES)[number];

export const IMPORT_MAX_BYTES = 16 * 1024 * 1024;
