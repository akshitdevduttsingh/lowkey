import { describe, expect, it } from "vitest";
import { banner } from "../src/banner.js";

const info: [string, string, string, string] = ["lowkey 1.0.0", "some-model", "~/code", "bye"];

describe("banner", () => {
  it("draws the key with the text beside it", () => {
    expect(banner(info, false)).toBe(
      [
        "",
        "   ▄████▄            lowkey 1.0.0",
        "  ██    ██▄▄▄▄▄▄▄▄   some-model",
        "  ██    ██▀▀██▀██▀   ~/code",
        "   ▀████▀   ▀▀ ▀▀    bye",
        "",
      ].join("\n"),
    );
  });

  it("changes only the colours, not the drawing", () => {
    const coloured = banner(info, true);
    expect(coloured).toContain("\x1b[38;2;45;212;191m"); // starts teal
    expect(coloured).toContain("\x1b[38;2;167;139;250m"); // ends violet
    expect(coloured.replace(/\x1b\[[0-9;]*m/g, "")).toBe(banner(info, false));
  });
});
