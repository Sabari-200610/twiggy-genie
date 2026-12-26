import { describe, expect, it } from "vitest";
import { assertYesGate, isClearAffirmative } from "@/lib/genie/yes-gate";

describe("Genie server-side yes-gate", () => {
  it("recognizes clear affirmatives and rejects negatives/ambiguity", () => {
    expect(isClearAffirmative("yes")).toBe(true);
    expect(isClearAffirmative("Yes, please!")).toBe(true);
    expect(isClearAffirmative("confirm")).toBe(true);
    expect(isClearAffirmative("go ahead")).toBe(true);

    expect(isClearAffirmative("no")).toBe(false);
    expect(isClearAffirmative("no, wait")).toBe(false);
    expect(isClearAffirmative("yes, but change the dish")).toBe(false);
    expect(isClearAffirmative("make it two")).toBe(false);
    expect(isClearAffirmative("")).toBe(false);
  });

  it("blocks when there is no prior preview (no yes)", () => {
    expect(() =>
      assertYesGate({
        latestUserMessage: "yes",
        currentTurnIndex: 2,
        previewTurnIndex: null,
        previewCartHash: null,
        currentCartHash: "abc",
      })
    ).toThrow(/prior cart preview/i);
  });

  it("blocks same-turn preview and place_order", () => {
    expect(() =>
      assertYesGate({
        latestUserMessage: "yes",
        currentTurnIndex: 2,
        previewTurnIndex: 2,
        previewCartHash: "abc",
        currentCartHash: "abc",
      })
    ).toThrow(/same turn/i);
  });

  it("blocks when latest user message is 'no' or non-affirmative", () => {
    expect(() =>
      assertYesGate({
        latestUserMessage: "no",
        currentTurnIndex: 3,
        previewTurnIndex: 2,
        previewCartHash: "abc",
        currentCartHash: "abc",
      })
    ).toThrow(/not a clear confirmation/i);
  });

  it("blocks when cart changed after preview", () => {
    expect(() =>
      assertYesGate({
        latestUserMessage: "yes",
        currentTurnIndex: 3,
        previewTurnIndex: 2,
        previewCartHash: "abc",
        currentCartHash: "xyz",
      })
    ).toThrow(/cart changed/i);
  });

  it("blocks >2000 orders without separate extra yes after high-value warning", () => {
    expect(() =>
      assertYesGate({
        latestUserMessage: "yes",
        currentTurnIndex: 3,
        previewTurnIndex: 2,
        previewCartHash: "abc",
        currentCartHash: "abc",
        previewTotal: 2500,
        highValueWarnedTurnIndex: 2,
      })
    ).toThrow(/separate extra 'yes'/i);
  });

  it("allows place_order when preview was in the immediately preceding turn and user says yes/yeah/ok", () => {
    for (const msg of ["yes", "yeah", "ok"]) {
      expect(() =>
        assertYesGate({
          latestUserMessage: msg,
          currentTurnIndex: 3,
          previewTurnIndex: 2,
          previewCartHash: "abc",
          currentCartHash: "abc",
          previewTotal: 450,
        })
      ).not.toThrow();
    }
  });

  it("blocks yes/yeah/ok when the previous reply was NOT an order preview (e.g. preview was 2+ turns ago)", () => {
    for (const msg of ["yes", "yeah", "ok"]) {
      expect(() =>
        assertYesGate({
          latestUserMessage: msg,
          currentTurnIndex: 4,
          previewTurnIndex: 2,
          previewCartHash: "abc",
          currentCartHash: "abc",
        })
      ).toThrow(/immediately after an order preview/i);
    }
  });
});
