import type { ComponentProps } from "preact";
import { addressOf, open, type Route } from "../app/route";

/** A link to a place in the app. The page opens it itself, unless the reader asks the browser
 *  for a new tab or window. */
export function Link({
  to,
  stays,
  onClick,
  ...anchor
}: Omit<ComponentProps<"a">, "href" | "onClick" | "role"> & {
  to: Route;
  /** The page does not scroll to its top. */
  stays?: boolean;
  onClick?: () => void;
}) {
  return (
    <a
      {...anchor}
      href={addressOf(to)}
      onClick={(event) => {
        if (event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        onClick?.();
        open(to, { stays });
      }}
    />
  );
}
