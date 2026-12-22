/* What the configured values must look like. The Worker, the PIN screen and the scripts
   check the same rules; it imports nothing, so Node loads it as it is. */

export const PIN_LENGTH = { min: 6, max: 8 };
const SECRET_LENGTH = 32;

export const isPin = (value: string | undefined): value is string =>
  value != null && /^\d+$/.test(value) && value.length >= PIN_LENGTH.min && value.length <= PIN_LENGTH.max;

export const isSessionSecret = (value: string | undefined): value is string => (value?.length ?? 0) >= SECRET_LENGTH;

export const isStationId = (value: string | undefined): value is string =>
  value != null && /^[1-9]\d*$/.test(value) && Number.isSafeInteger(Number(value));
