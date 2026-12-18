import { describe, expect, it, vi } from "vitest";
import { formatDocsLastModifiedDate } from "./date.js";

describe("formatDocsLastModifiedDate", () => {
  it("creates one UTC formatter on the first valid date and reuses it across pages", async () => {
    vi.resetModules();
    const Original = Intl.DateTimeFormat;
    const formatter = vi.spyOn(Intl, "DateTimeFormat").mockImplementation(function (...args) {
      return new Original(...args);
    });
    try {
      const { formatDocsLastModifiedDate: format } = await import("./date.js");
      expect(format("invalid")).toBeUndefined();
      expect(formatter).not.toHaveBeenCalled();
      expect(format("2026-08-09")).toBe("August 9, 2026");
      expect(format("2026-09-01T01:00:00+02:00")).toBe("August 31, 2026");
      expect(formatter).toHaveBeenCalledTimes(1);
    } finally {
      formatter.mockRestore();
    }
  });

  it("keeps date-only values stable across process timezones", () => {
    expect(formatDocsLastModifiedDate("2026-08-09")).toBe("August 9, 2026");
  });

  it("formats timestamp instants in UTC", () => {
    expect(formatDocsLastModifiedDate("2026-08-09T04:25:45+03:00")).toBe("August 9, 2026");
    expect(formatDocsLastModifiedDate(new Date("2026-08-09T23:30:00.000Z"))).toBe("August 9, 2026");
  });

  it("rejects invalid values", () => {
    expect(formatDocsLastModifiedDate("not-a-date")).toBeUndefined();
  });
});
