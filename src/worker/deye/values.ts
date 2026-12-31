/* Single values as Deye sends them, and the valibot schemas made of them. */
import * as v from "valibot";

/** A finite number from a number or a numeric string; anything else is null. */
export function number(value: unknown): number | null {
  if (typeof value !== "number" && (typeof value !== "string" || !value.trim())) return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

/** A string or number as text; anything else is "". */
export const text = (value: unknown): string =>
  typeof value === "string" ? value : typeof value === "number" ? String(value) : "";

/** A figure Deye may leave out. */
export const Num = v.optional(v.pipe(v.unknown(), v.transform(number)), null);
export const Text = v.optional(v.pipe(v.unknown(), v.transform(text)), "");
export const Name = v.pipe(v.string(), v.trim(), v.minLength(1));
/** Unix seconds. */
export const Seconds = v.pipe(v.unknown(), v.transform(number), v.number(), v.minValue(1), v.transform(Math.floor));

/** A list that must be there. An item without what makes it one is left out. */
export const list = <const S extends v.GenericSchema>(item: S) =>
  v.pipe(
    v.array(v.unknown()),
    v.transform((items) =>
      items.flatMap((value) => {
        const parsed = v.safeParse(item, value);
        return parsed.success ? [parsed.output] : [];
      }),
    ),
  );
