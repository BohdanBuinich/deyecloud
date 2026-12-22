import { render } from "@testing-library/preact";
import { describe, expect, it } from "vitest";
import { Bone } from "./Placeholder";

describe("Bone", () => {
  // Preact 11 sets no unit on a number, and the browser drops a unitless length.
  it("keeps the height it is given", () => {
    const { container } = render(<Bone height={124} />);
    expect(container.querySelector<HTMLElement>(".bone")!.style.blockSize).toBe("124px");
  });
});
