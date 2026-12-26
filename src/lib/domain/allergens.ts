export const CANONICAL_ALLERGENS = [
  "dairy",
  "egg",
  "gluten",
  "peanut",
  "shellfish",
  "soy",
  "tree_nut",
] as const;

const ALLERGEN_SYNONYMS: Record<string, string> = {
  dairy: "dairy",
  milk: "dairy",
  lactose: "dairy",
  cheese: "dairy",
  paneer: "dairy",
  butter: "dairy",
  ghee: "dairy",
  cream: "dairy",
  yogurt: "dairy",
  curd: "dairy",

  egg: "egg",
  eggs: "egg",

  gluten: "gluten",
  wheat: "gluten",
  maida: "gluten",

  peanut: "peanut",
  peanuts: "peanut",
  groundnut: "peanut",
  groundnuts: "peanut",

  shellfish: "shellfish",
  prawn: "shellfish",
  prawns: "shellfish",
  shrimp: "shellfish",
  crab: "shellfish",
  lobster: "shellfish",

  soy: "soy",
  soya: "soy",
  soybean: "soy",
  tofu: "soy",

  tree_nut: "tree_nut",
  treenut: "tree_nut",
  "tree nut": "tree_nut",
  "tree nuts": "tree_nut",
  tree_nuts: "tree_nut",
  almond: "tree_nut",
  almonds: "tree_nut",
  cashew: "tree_nut",
  cashews: "tree_nut",
  walnut: "tree_nut",
  walnuts: "tree_nut",
  pistachio: "tree_nut",
  pistachios: "tree_nut",
  hazelnut: "tree_nut",
  nuts: "tree_nut",
};

export function normalizeAllergen(raw: string): string {
  const cleaned = raw.trim().toLowerCase().replace(/[-]+/g, " ");
  if (ALLERGEN_SYNONYMS[cleaned]) {
    return ALLERGEN_SYNONYMS[cleaned];
  }
  const underscored = cleaned.replace(/\s+/g, "_");
  return ALLERGEN_SYNONYMS[underscored] ?? underscored;
}

export function normalizeAllergens(list: readonly string[]): string[] {
  const set = new Set<string>();
  for (const item of list) {
    if (item && item.trim()) {
      set.add(normalizeAllergen(item));
    }
  }
  return Array.from(set);
}

/**
 * Checks whether a dish is safe for a user's allergens.
 * Missing/null allergen metadata is treated as UNSAFE (blocked).
 * If user is allergic to 'egg', both 'egg' in dish.allergens and vegType === 'egg' are blocked.
 */
export function isDishSafeForAllergens(
  dishAllergens: readonly string[] | null | undefined,
  dishVegType: string,
  userAllergens: readonly string[]
): boolean {
  if (!Array.isArray(dishAllergens)) {
    return false;
  }
  const normalizedUser = new Set(normalizeAllergens(userAllergens));
  if (normalizedUser.size === 0) {
    return true;
  }

  if (normalizedUser.has("egg") && dishVegType === "egg") {
    return false;
  }

  for (const raw of dishAllergens) {
    if (normalizedUser.has(normalizeAllergen(raw))) {
      return false;
    }
  }
  return true;
}

/**
 * Extracts allergens explicitly mentioned as restrictions in chat messages.
 */
export function extractAllergensFromText(text: string): string[] {
  const lower = text.toLowerCase();
  const found = new Set<string>();

  // Match phrases like "no peanuts", "without dairy", "allergic to soy", "gluten free", "egg-free"
  const restrictionPatterns = [
    /(?:no|without|avoid|allergic to|allergy to|free of)\s+([a-z][a-z\s_-]{1,25})/g,
    /\b([a-z][a-z_-]{1,15})[\s-]+free\b/g,
    /\b((?:tree )?[a-z]+)\s+(?:allergy|intoleran(?:t|ce))/g,
  ];

  for (const pattern of restrictionPatterns) {
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(lower)) !== null) {
      const candidate = match[1].trim();
      for (const [syn, canonical] of Object.entries(ALLERGEN_SYNONYMS)) {
        if (candidate === syn || candidate.startsWith(syn + " ") || candidate.includes(syn)) {
          found.add(canonical);
        }
      }
    }
  }

  return Array.from(found);
}
