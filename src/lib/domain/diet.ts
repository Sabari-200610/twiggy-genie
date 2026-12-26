export type DietType = "veg" | "jain" | "eggetarian" | "nonveg";

export function isDishAllowedForDiet(
  dish: { vegType: string; jainFriendly: boolean },
  diet: DietType
): boolean {
  switch (diet) {
    case "jain":
      return dish.vegType === "veg" && dish.jainFriendly === true;
    case "veg":
      return dish.vegType === "veg";
    case "eggetarian":
      return dish.vegType === "veg" || dish.vegType === "egg";
    case "nonveg":
      return (
        dish.vegType === "veg" ||
        dish.vegType === "egg" ||
        dish.vegType === "nonveg"
      );
    default:
      return false;
  }
}
