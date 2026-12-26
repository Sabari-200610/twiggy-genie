import { describe, expect, it } from "vitest";
import {
  computeEtaMinutes,
  computeSimulatedStatus,
  extractAllergensFromText,
  isDishAllowedForDiet,
  isDishSafeForAllergens,
  isRestaurantOpenAt,
  normalizeAllergen,
  normalizeAllergens,
} from "@/lib/domain";

describe("Allergen guardrails", () => {
  it("normalizes synonyms to canonical dataset names", () => {
    expect(normalizeAllergen("Peanuts")).toBe("peanut");
    expect(normalizeAllergen("tree nuts")).toBe("tree_nut");
    expect(normalizeAllergen("milk")).toBe("dairy");
    expect(normalizeAllergen("prawns")).toBe("shellfish");
    expect(normalizeAllergen("soya")).toBe("soy");
    expect(normalizeAllergens(["Eggs", "egg", "wheat"])).toEqual([
      "egg",
      "gluten",
    ]);
  });

  it("blocks dishes with missing/null allergen metadata", () => {
    expect(isDishSafeForAllergens(null, "veg", [])).toBe(false);
    expect(isDishSafeForAllergens(undefined, "veg", [])).toBe(false);
  });

  it("blocks egg dishes by both allergens array and vegType='egg'", () => {
    expect(isDishSafeForAllergens([], "egg", ["egg"])).toBe(false);
    expect(isDishSafeForAllergens(["egg", "gluten"], "nonveg", ["egg"])).toBe(
      false
    );
    expect(isDishSafeForAllergens(["soy"], "veg", ["egg"])).toBe(true);
  });

  it("extracts allergens mentioned in chat text", () => {
    expect(
      extractAllergensFromText("no peanuts please, and I am allergic to dairy")
    ).toEqual(expect.arrayContaining(["peanut", "dairy"]));
    expect(extractAllergensFromText("gluten-free jain meal")).toContain(
      "gluten"
    );
  });
});

describe("Diet guardrails", () => {
  it("enforces jain, veg, eggetarian, and nonveg rules", () => {
    const jainVeg = { vegType: "veg", jainFriendly: true };
    const regularVeg = { vegType: "veg", jainFriendly: false };
    const eggDish = { vegType: "egg", jainFriendly: false };
    const nonVegDish = { vegType: "nonveg", jainFriendly: false };

    expect(isDishAllowedForDiet(jainVeg, "jain")).toBe(true);
    expect(isDishAllowedForDiet(regularVeg, "jain")).toBe(false);
    expect(isDishAllowedForDiet(eggDish, "jain")).toBe(false);

    expect(isDishAllowedForDiet(regularVeg, "veg")).toBe(true);
    expect(isDishAllowedForDiet(eggDish, "veg")).toBe(false);

    expect(isDishAllowedForDiet(regularVeg, "eggetarian")).toBe(true);
    expect(isDishAllowedForDiet(eggDish, "eggetarian")).toBe(true);
    expect(isDishAllowedForDiet(nonVegDish, "eggetarian")).toBe(false);

    expect(isDishAllowedForDiet(nonVegDish, "nonveg")).toBe(true);
  });
});

describe("Opening hours in Asia/Kolkata", () => {
  it("handles standard hours, midnight-crossing hours, and isOpen=false", () => {
    // 14:00 IST = 08:30 UTC
    const afternoonIst = new Date("2026-12-26T08:30:00Z");
    // 01:30 IST = 20:00 UTC previous day
    const lateNightIst = new Date("2026-12-25T20:00:00Z");
    // 02:30 IST = 21:00 UTC previous day
    const afterCloseIst = new Date("2026-12-25T21:00:00Z");

    expect(
      isRestaurantOpenAt({ isOpen: true, openHours: "10:00-23:00" }, afternoonIst)
    ).toBe(true);
    expect(
      isRestaurantOpenAt({ isOpen: false, openHours: "10:00-23:00" }, afternoonIst)
    ).toBe(false);

    expect(
      isRestaurantOpenAt({ isOpen: true, openHours: "18:00-02:00" }, lateNightIst)
    ).toBe(true);
    expect(
      isRestaurantOpenAt({ isOpen: true, openHours: "18:00-02:00" }, afterCloseIst)
    ).toBe(false);
    expect(
      isRestaurantOpenAt({ isOpen: true, openHours: "18:00-02:00" }, afternoonIst)
    ).toBe(false);
  });
});

describe("ETA and order status simulator", () => {
  it("computes ETA from prepMinutes + distance", () => {
    const eta = computeEtaMinutes(
      15,
      { lat: 12.96801, lng: 77.5871 },
      { lat: 12.96801, lng: 77.5871 }
    );
    expect(eta).toBe(15);
  });

  it("progresses order status deterministically and stops when CANCELLED", () => {
    const placedAt = new Date("2026-12-26T10:00:00Z");
    expect(
      computeSimulatedStatus(placedAt, "PLACED", new Date("2026-12-26T10:00:10Z"))
    ).toBe("PLACED");
    expect(
      computeSimulatedStatus(placedAt, "PLACED", new Date("2026-12-26T10:00:40Z"))
    ).toBe("ACCEPTED");
    expect(
      computeSimulatedStatus(placedAt, "PLACED", new Date("2026-12-26T10:02:00Z"))
    ).toBe("PREPARING");
    expect(
      computeSimulatedStatus(placedAt, "PLACED", new Date("2026-12-26T10:03:30Z"))
    ).toBe("OUT_FOR_DELIVERY");
    expect(
      computeSimulatedStatus(placedAt, "PLACED", new Date("2026-12-26T10:06:00Z"))
    ).toBe("DELIVERED");
    expect(
      computeSimulatedStatus(
        placedAt,
        "CANCELLED",
        new Date("2026-12-26T10:06:00Z")
      )
    ).toBe("CANCELLED");
  });
});
