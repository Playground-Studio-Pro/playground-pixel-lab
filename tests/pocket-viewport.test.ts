import { describe, expect, it } from "vitest";
import { visualViewportBox } from "@/components/pocket/pocket-ui";

describe("pocket visual viewport", () => {
  it("fills the layout viewport when nothing covers it", () => {
    expect(visualViewportBox({ height: 667, offsetTop: 0 }, 667)).toEqual({ top: 0, height: 667, keyboard: false });
  });

  it("follows the panned visual viewport while the iPhone SE keyboard is open", () => {
    expect(visualViewportBox({ height: 407, offsetTop: 120 }, 667)).toEqual({ top: 120, height: 407, keyboard: true });
  });

  it("ignores small changes from the browser's own bars", () => {
    expect(visualViewportBox({ height: 600, offsetTop: 0 }, 667).keyboard).toBe(false);
  });

  it("never sits outside the layout viewport", () => {
    expect(visualViewportBox({ height: 700, offsetTop: -10 }, 667)).toEqual({ top: 0, height: 667, keyboard: false });
    expect(visualViewportBox({ height: 300, offsetTop: 500 }, 667)).toEqual({ top: 367, height: 300, keyboard: true });
  });
});
