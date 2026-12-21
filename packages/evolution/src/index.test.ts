import { describe, expect, it } from "vitest";
import {
  description,
  implemented,
  name,
  runtimeMode,
  stage,
} from "./index.js";

describe("@genesis/evolution bootstrap metadata", () => {
  it("exports offline-mock bootstrap metadata", () => {
    expect(name).toBe("@genesis/evolution");
    expect(stage).toBe("m0-bootstrap");
    expect(implemented).toBe(false);
    expect(runtimeMode).toBe("offline-mock");
    expect(name.length).toBeGreaterThan(0);
    expect(stage.length).toBeGreaterThan(0);
    expect(runtimeMode.length).toBeGreaterThan(0);
    expect(description.length).toBeGreaterThan(0);
  });
});
