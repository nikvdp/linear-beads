import { describe, expect, test } from "bun:test";
import { isPermanentEntityError } from "../src/utils/outbox-processor.js";

describe("isPermanentEntityError", () => {
  test("classifies the original permanent entity failures", () => {
    expect(isPermanentEntityError("Entity not found")).toBe(true);
    expect(isPermanentEntityError("Entity is trashed")).toBe(true);
  });

  test("classifies local resolution failures (bare handle can never resolve)", () => {
    // Measured: update assign retried 270x with this error.
    expect(isPermanentEntityError("User not found: sylvie")).toBe(true);
    expect(isPermanentEntityError("user not found")).toBe(true);
  });

  test("classifies scope denials (retry cannot grant a scope)", () => {
    // Measured: create_relation retried 253x with this error.
    expect(isPermanentEntityError("Invalid scope: write required")).toBe(true);
    expect(isPermanentEntityError("write required")).toBe(true);
    expect(isPermanentEntityError("HTTP 403: scope missing")).toBe(true);
  });

  test("does not classify ordinary retryable failures as permanent", () => {
    expect(isPermanentEntityError("Network timeout")).toBe(false);
    expect(isPermanentEntityError("Rate limited, retry in 30s")).toBe(false);
    expect(isPermanentEntityError("Internal server error")).toBe(false);
    expect(isPermanentEntityError("Issue not found in cache")).toBe(false);
  });
});
