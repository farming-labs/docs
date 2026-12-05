import { describe, expect, it, vi } from "vitest";

describe("DocsTitleSlotContext", () => {
  it("is one context across copies of the module, as a dev server may load it twice", async () => {
    const first = await import("./title-slot.js");
    vi.resetModules();
    const second = await import("./title-slot.js");

    expect(second).not.toBe(first);
    expect(second.DocsTitleSlotContext).toBe(first.DocsTitleSlotContext);
  });
});
