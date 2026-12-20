import { render, screen } from "@testing-library/preact";
import { describe, expect, it } from "vitest";
import { Skeleton } from "./States";

describe("Skeleton", () => {
  // Preact 11 sets no unit on a number, and the browser drops a unitless length.
  it("keeps the height it is given", () => {
    render(<Skeleton height={124} />);
    expect(screen.getByRole("progressbar").style.blockSize).toBe("124px");
  });
});
