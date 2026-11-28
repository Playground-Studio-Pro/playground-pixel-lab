import { describe, expect, it } from "vitest";
import { appRoute } from "@/lib/app-routes";

describe("appRoute", () => {
  it("uses clean paths on the web and in development", () => {
    expect(appRoute("pocket", "http:")).toBe("/pocket");
    expect(appRoute("lab", "https:")).toBe("/");
  });
  it("uses the exported .html files in the packaged desktop app", () => {
    expect(appRoute("pocket", "app:")).toBe("/pocket.html");
    expect(appRoute("lab", "app:")).toBe("/index.html");
  });
});
