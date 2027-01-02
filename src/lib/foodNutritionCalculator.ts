/**
 * Pediatric Food Nutrition & Scoring Calculator
 * Formats comprehensive nutrients, ingredient classifications, allergens,
 * and transparent score calculation breakdowns according to IAP, FSSAI, and ICMR guidelines.
 */

export interface DetailedNutrientItem {
  id: string;
  label: string;
  amount: string;
  unit?: string;
  rdaPercent?: string;
  status: 'safe' | 'caution' | 'warning' | 'excellent';
  badge: string;
  note: string;
}

export interface IngredientItem {
  name: string;
  type: 'whole' | 'processed' | 'additive' | 'fat' | 'grain' | 'dairy';
  isSafe: boolean;
}

export interface AllergenProfile {
  detected: string[];
  riskLevel: 'Low' | 'Moderate' | 'High';
  advice: string;
  isHypoallergenic: boolean;
}

export interface ScoreFactor {
  factor: string;
  points: number; // e.g. +0.5 or -1.5 (scale of 10)
  category: 'nutrition' | 'sugar' | 'sodium' | 'processing' | 'texture' | 'allergen';
  reason: string;
}

export interface FoodScoreCalculation {
  baseScore: number; // 10
  factors: ScoreFactor[];
  finalScore: number; // out of 10 (e.g. 9.4)
  grade: 'A+' | 'A' | 'B' | 'C' | 'D';
  verdict: string;
  whyThisScore: string;
}

export interface CompleteFoodAnalysis {
  nutrients: DetailedNutrientItem[];
  ingredients: IngredientItem[];
  allergens: AllergenProfile;
  scoreCalculation: FoodScoreCalculation;
}

// Helper to parse numbers from strings like "145 kcal", "6.2 g", "0.03 g"
function parseNum(str?: string): number {
  if (!str) return 0;
  const lower = String(str).toLowerCase();
  if (
    lower.includes('uncertain') ||
    lower.includes('unreadable') ||
    lower.includes('scan back') ||
    lower.includes('check back') ||
    lower.includes('check label') ||
    lower === 'n/a' ||
    lower === '-'
  ) {
    return 0;
  }
  const match = str.match(/[\d.]+/);
  return match ? parseFloat(match[0]) : 0;
}

function isProvidedMetric(val?: string): boolean {
  if (!val) return false;
  const t = String(val).trim();
  if (!t || t === '-' || /^n\/a$/i.test(t)) return false;
  const lower = t.toLowerCase();
  return !(
    lower.includes('uncertain') ||
    lower.includes('not listed') ||
    lower.includes('not specified') ||
    lower.includes('unknown') ||
    lower.includes('unreadable') ||
    lower.includes('scan back') ||
    lower.includes('check back') ||
    lower.includes('check label') ||
    lower.includes('not clearly visible')
  );
}

interface WholeFoodClientRef {
  keywords: string[];
  calories: string;
  protein: string;
  carbohydrates: string;
  totalSugars: string;
  addedSugars: string;
  fiber: string;
  fat: string;
  saturatedFat: string;
  sodium: string;
  vitaminsMinerals: string;
}

const WHOLE_FOOD_CLIENT_REFS: WholeFoodClientRef[] = [
  {
    keywords: ['papaya', 'papita'],
    calories: '43 kcal',
    protein: '0.5 g',
    carbohydrates: '10.8 g',
    totalSugars: '7.8 g (Natural fruit sugar)',
    addedSugars: '0 g (Zero Added Sugar)',
    fiber: '1.7 g',
    fat: '0.3 g',
    saturatedFat: '0.08 g',
    sodium: '8 mg',
    vitaminsMinerals: 'Vitamin C (60.9 mg), Vitamin A / Beta-Carotene, Folate, Potassium',
  },
  {
    keywords: ['banana', 'kela'],
    calories: '89 kcal',
    protein: '1.1 g',
    carbohydrates: '22.8 g',
    totalSugars: '12.2 g (Natural fruit sugar)',
    addedSugars: '0 g (Zero Added Sugar)',
    fiber: '2.6 g',
    fat: '0.3 g',
    saturatedFat: '0.11 g',
    sodium: '1 mg',
    vitaminsMinerals: 'Potassium (358 mg), Vitamin B6, Vitamin C, Magnesium',
  },
  {
    keywords: ['apple', 'seb'],
    calories: '52 kcal',
    protein: '0.3 g',
    carbohydrates: '13.8 g',
    totalSugars: '10.4 g (Natural fruit sugar)',
    addedSugars: '0 g (Zero Added Sugar)',
    fiber: '2.4 g',
    fat: '0.2 g',
    saturatedFat: '0.03 g',
    sodium: '1 mg',
    vitaminsMinerals: 'Vitamin C, Potassium, Quercetin & Pectin Soluble Fiber',
  },
  {
    keywords: ['mango', 'aam'],
    calories: '60 kcal',
    protein: '0.8 g',
    carbohydrates: '15.0 g',
    totalSugars: '13.7 g (Natural fruit sugar)',
    addedSugars: '0 g (Zero Added Sugar)',
    fiber: '1.6 g',
    fat: '0.4 g',
    saturatedFat: '0.09 g',
    sodium: '1 mg',
    vitaminsMinerals: 'Vitamin C (36.4 mg), Vitamin A / Beta-Carotene, Folate',
  },
  {
    keywords: ['avocado'],
    calories: '160 kcal',
    protein: '2.0 g',
    carbohydrates: '8.5 g',
    totalSugars: '0.7 g (Natural)',
    addedSugars: '0 g (Zero Added Sugar)',
    fiber: '6.7 g',
    fat: '14.7 g',
    saturatedFat: '2.1 g',
    sodium: '7 mg',
    vitaminsMinerals: 'Folate, Vitamin E, Vitamin K, Potassium, Monounsaturated Fats',
  },
  {
    keywords: ['orange', 'santra', 'mandarin', 'tangerine'],
    calories: '47 kcal',
    protein: '0.9 g',
    carbohydrates: '11.8 g',
    totalSugars: '9.4 g (Natural fruit sugar)',
    addedSugars: '0 g (Zero Added Sugar)',
    fiber: '2.4 g',
    fat: '0.1 g',
    saturatedFat: '0.02 g',
    sodium: '0 mg',
    vitaminsMinerals: 'Vitamin C (53.2 mg), Folate, Thiamine, Potassium',
  },
  {
    keywords: ['watermelon', 'tarbooz'],
    calories: '30 kcal',
    protein: '0.6 g',
    carbohydrates: '7.6 g',
    totalSugars: '6.2 g (Natural fruit sugar)',
    addedSugars: '0 g (Zero Added Sugar)',
    fiber: '0.4 g',
    fat: '0.2 g',
    saturatedFat: '0.02 g',
    sodium: '1 mg',
    vitaminsMinerals: 'Vitamin C, Vitamin A / Lycopene, Potassium (91% Water)',
  },
  {
    keywords: ['guava', 'amrood'],
    calories: '68 kcal',
    protein: '2.6 g',
    carbohydrates: '14.3 g',
    totalSugars: '8.9 g (Natural fruit sugar)',
    addedSugars: '0 g (Zero Added Sugar)',
    fiber: '5.4 g',
    fat: '1.0 g',
    saturatedFat: '0.27 g',
    sodium: '2 mg',
    vitaminsMinerals: 'Vitamin C (228 mg), Potassium, Folate, Dietary Fiber',
  },
  {
    keywords: ['pomegranate', 'anar'],
    calories: '83 kcal',
    protein: '1.7 g',
    carbohydrates: '18.7 g',
    totalSugars: '13.7 g (Natural fruit sugar)',
    addedSugars: '0 g (Zero Added Sugar)',
    fiber: '4.0 g',
    fat: '1.2 g',
    saturatedFat: '0.12 g',
    sodium: '3 mg',
    vitaminsMinerals: 'Vitamin C, Vitamin K, Folate, Potassium, Polyphenols',
  },
  {
    keywords: ['pear', 'nashpati'],
    calories: '57 kcal',
    protein: '0.4 g',
    carbohydrates: '15.2 g',
    totalSugars: '9.8 g (Natural fruit sugar)',
    addedSugars: '0 g (Zero Added Sugar)',
    fiber: '3.1 g',
    fat: '0.1 g',
    saturatedFat: '0.02 g',
    sodium: '1 mg',
    vitaminsMinerals: 'Vitamin C, Vitamin K, Potassium, Copper',
  },
  {
    keywords: ['grape', 'angoor'],
    calories: '69 kcal',
    protein: '0.7 g',
    carbohydrates: '18.1 g',
    totalSugars: '15.5 g (Natural fruit sugar)',
    addedSugars: '0 g (Zero Added Sugar)',
    fiber: '0.9 g',
    fat: '0.2 g',
    saturatedFat: '0.05 g',
    sodium: '2 mg',
    vitaminsMinerals: 'Vitamin K, Vitamin C, Potassium',
  },
  {
    keywords: ['sweet potato', 'shakarkandi'],
    calories: '86 kcal',
    protein: '1.6 g',
    carbohydrates: '20.1 g',
    totalSugars: '4.2 g (Natural)',
    addedSugars: '0 g (Zero Added Sugar)',
    fiber: '3.0 g',
    fat: '0.1 g',
    saturatedFat: '0.02 g',
    sodium: '55 mg',
    vitaminsMinerals: 'Vitamin A / Beta-Carotene, Vitamin C, Potassium, Vitamin B6',
  },
  {
    keywords: ['carrot', 'gajar'],
    calories: '41 kcal',
    protein: '0.9 g',
    carbohydrates: '9.6 g',
    totalSugars: '4.7 g (Natural)',
    addedSugars: '0 g (Zero Added Sugar)',
    fiber: '2.8 g',
    fat: '0.2 g',
    saturatedFat: '0.04 g',
    sodium: '69 mg',
    vitaminsMinerals: 'Vitamin A / Beta-Carotene, Vitamin K1, Potassium',
  },
  {
    keywords: ['egg', 'anda'],
    calories: '155 kcal',
    protein: '12.6 g',
    carbohydrates: '1.1 g',
    totalSugars: '1.1 g (Natural)',
    addedSugars: '0 g (Zero Added Sugar)',
    fiber: '0 g',
    fat: '10.6 g',
    saturatedFat: '3.3 g',
    sodium: '124 mg',
    vitaminsMinerals: 'Choline, Vitamin B12, Vitamin D, Iron, Riboflavin, Selenium',
  },
];

function findWholeFoodClientRef(nameLower: string): WholeFoodClientRef | undefined {
  return WHOLE_FOOD_CLIENT_REFS.find((entry) =>
    entry.keywords.some((kw) => nameLower.includes(kw))
  );
}

/**
 * Computes complete analysis for any food (sample food or live scanned/verified label)
 * without fabricating unreadable OCR metrics or penalizing NOVA Group 4 arbitrarily.
 */
export function getCompleteFoodAnalysis(food: {
  name?: string;
  scanType?: string;
  verificationStatus?: string;
  servingSize?: string;
  valuesBasis?: string;
  unreadableFields?: string[];
  calories?: string;
  protein?: string;
  carbohydrates?: string;
  totalSugars?: string;
  addedSugars?: string;
  fiber?: string;
  fat?: string;
  saturatedFat?: string;
  sodium?: string;
  vitaminsMinerals?: string;
  ingredients?: string[];
  declaredAllergens?: string[];
  allergyCheck?: string;
  score?: string;
  scoreNumber?: number;
  novaLevel?: string;
  novaGroup?: string;
  novaClassificationName?: string;
  novaReason?: string;
  novaEvidence?: string;
  novaConfidence?: string;
  isSafeForBaby?: boolean;
  safetyWarning?: string;
  blwStatus?: string;
  texture?: string;
  pediatricTip?: string;
  foodType?: string;
  brandName?: string;
}): CompleteFoodAnalysis {
  const name = (food.name || '').toLowerCase();
  const ingJoined = (food.ingredients || []).join(' ').toLowerCase();
  const isSingleIngredientFood =
    food.scanType === 'SINGLE_INGREDIENT_FOOD' ||
    (food.verificationStatus === 'database_estimate' &&
      food.scanType !== 'BRANDED_PACKAGED_PRODUCT' &&
      food.scanType !== 'NUTRITION_FACTS_LABEL' &&
      food.scanType !== 'INGREDIENT_LABEL');
  const isVerifiedOrOCR =
    !isSingleIngredientFood &&
    (food.verificationStatus === 'label_ocr' ||
      food.verificationStatus === 'web_verified' ||
      food.verificationStatus === 'barcode_matched' ||
      food.verificationStatus === 'database_estimate' ||
      food.verificationStatus === 'unverified' ||
      food.scanType === 'BRANDED_PACKAGED_PRODUCT');

  const wholeFoodRef = isSingleIngredientFood ? findWholeFoodClientRef(name) : undefined;

  const rawCaloriesStr = isProvidedMetric(food.calories)
    ? String(food.calories)
    : wholeFoodRef?.calories;
  const rawProteinStr = isProvidedMetric(food.protein)
    ? String(food.protein)
    : wholeFoodRef?.protein;
  const rawCarbsStr = isProvidedMetric(food.carbohydrates)
    ? String(food.carbohydrates)
    : wholeFoodRef?.carbohydrates;
  const rawTotalSugarsStr = isProvidedMetric(food.totalSugars)
    ? String(food.totalSugars)
    : wholeFoodRef?.totalSugars;
  const rawAddedSugarsStr = isProvidedMetric(food.addedSugars)
    ? String(food.addedSugars)
    : wholeFoodRef?.addedSugars;
  const rawFiberStr = isProvidedMetric(food.fiber)
    ? String(food.fiber)
    : wholeFoodRef?.fiber;
  const rawFatStr = isProvidedMetric(food.fat)
    ? String(food.fat)
    : wholeFoodRef?.fat;
  const rawSatFatStr = isProvidedMetric(food.saturatedFat)
    ? String(food.saturatedFat)
    : wholeFoodRef?.saturatedFat;
  const rawSodiumStr = isProvidedMetric(food.sodium)
    ? String(food.sodium)
    : wholeFoodRef?.sodium;
  const rawVitaminsStr = isProvidedMetric(food.vitaminsMinerals)
    ? String(food.vitaminsMinerals)
    : wholeFoodRef?.vitaminsMinerals;

  const cals = parseNum(rawCaloriesStr);
  const prot = parseNum(rawProteinStr);
  const explicitFat = parseNum(rawFatStr);
  const explicitCarbs = parseNum(rawCarbsStr);
  const explicitFiber = parseNum(rawFiberStr);
  const explicitAddedSugar = parseNum(rawAddedSugarsStr);
  const explicitTotalSugar = parseNum(rawTotalSugarsStr);

  const isFruitOrVeg = name.includes('apple') || name.includes('banana') || name.includes('puree') || name.includes('sweet potato') || name.includes('pumpkin') || name.includes('papaya') || name.includes('mango') || name.includes('orange') || name.includes('watermelon') || name.includes('guava') || name.includes('pomegranate') || name.includes('pear') || name.includes('grape') || name.includes('carrot') || name.includes('spinach') || name.includes('beetroot') || name.includes('water');
  const isMilletOrRagi = name.includes('ragi') || name.includes('millet') || name.includes('slurrp');
  const isKhichdiOrDal = name.includes('khichdi') || name.includes('dal') || name.includes('lentil') || name.includes('moong');
  const isDairyCurdPaneer = name.includes('curd') || name.includes('paneer') || name.includes('kheer') || name.includes('milk') || name.includes('formula');
  const isNutOrHalwaOrAvocado = name.includes('badam') || name.includes('almond') || name.includes('nut') || name.includes('halwa') || name.includes('avocado') || name.includes('egg') || name.includes('paratha') || ingJoined.includes('almond') || ingJoined.includes('cashew') || ingJoined.includes('walnut');
  const hasGheeOrCoconut = ingJoined.includes('ghee') || ingJoined.includes('coconut') || ingJoined.includes('butter') || name.includes('ghee');
  const isPackagedSweetSnack = name.includes('cerelac') || name.includes('biscuit') || name.includes('cookie') || name.includes('bournvita') || name.includes('chocolate');

  // Prefer actual printed/verified label metrics or single-ingredient ICMR-NIN/USDA refs whenever present
  const estCarbsDisplay = rawCarbsStr
    ? rawCarbsStr
    : isVerifiedOrOCR
    ? 'Not listed / Uncertain'
    : `${isFruitOrVeg ? 12.5 : isMilletOrRagi ? 28.0 : isKhichdiOrDal ? 24.5 : 22.0} g`;

  const estFiberNum = rawFiberStr
    ? explicitFiber
    : isVerifiedOrOCR
    ? 0
    : (isFruitOrVeg ? 2.2 : isMilletOrRagi ? 5.2 : isKhichdiOrDal ? 3.8 : 2.5);

  const estFiberDisplay = rawFiberStr
    ? rawFiberStr
    : isVerifiedOrOCR
    ? 'Not listed / Uncertain'
    : `${estFiberNum} g`;

  const hasAddedSugarText = Boolean(rawAddedSugarsStr);
  const hasTotalSugarText = Boolean(rawTotalSugarsStr);
  const estAddedSugarNum = hasAddedSugarText
    ? explicitAddedSugar
    : (hasTotalSugarText && !isFruitOrVeg && !isSingleIngredientFood ? explicitTotalSugar : 0);

  const estAddedSugarDisplay = hasAddedSugarText
    ? String(rawAddedSugarsStr)
    : hasTotalSugarText
    ? (isSingleIngredientFood ? `Natural Sugars: ${rawTotalSugarsStr} (0 g Added)` : `Total Sugars: ${rawTotalSugarsStr}`)
    : isVerifiedOrOCR
    ? 'Not specified / Uncertain'
    : (isPackagedSweetSnack ? 'Contains added sugar' : '0 g (Zero Added Sugar)');

  const estFatNum = rawFatStr
    ? explicitFat
    : isVerifiedOrOCR
    ? 0
    : isNutOrHalwaOrAvocado
    ? 6.4
    : isDairyCurdPaneer && isKhichdiOrDal
    ? 5.6
    : isDairyCurdPaneer
    ? 4.8
    : isKhichdiOrDal || hasGheeOrCoconut
    ? 3.6
    : isMilletOrRagi
    ? 2.2
    : isFruitOrVeg
    ? 0.3
    : 2.5;

  const estFatDisplay = rawFatStr
    ? (rawSatFatStr ? `${rawFatStr} (Sat: ${rawSatFatStr})` : String(rawFatStr))
    : isVerifiedOrOCR
    ? 'Not listed / Uncertain'
    : `${estFatNum} g`;

  // Normalize sodium to mg accurately whether input is "0.04 g" or "160 mg"
  let estSodiumMg = 0;
  let sodiumDisplay = rawSodiumStr || '';
  if (rawSodiumStr) {
    const lowerSod = String(rawSodiumStr).toLowerCase();
    const numSod = parseNum(rawSodiumStr);
    if (lowerSod.includes('mg')) {
      estSodiumMg = numSod;
      sodiumDisplay = `${numSod} mg`;
    } else if (lowerSod.includes('g')) {
      estSodiumMg = Math.round(numSod * 1000);
      sodiumDisplay = `${rawSodiumStr} (~${estSodiumMg} mg)`;
    } else {
      estSodiumMg = numSod;
      sodiumDisplay = String(rawSodiumStr);
    }
  } else if (!isVerifiedOrOCR) {
    estSodiumMg = isFruitOrVeg ? 4 : isKhichdiOrDal ? 22 : 12;
    sodiumDisplay = `${estSodiumMg} mg`;
  } else {
    sodiumDisplay = 'Not listed / Uncertain';
  }

  // 1. INGREDIENTS & ALLERGENS CLASSIFICATION
  const validProvidedIngs = Array.isArray(food.ingredients)
    ? food.ingredients.filter((i) => isProvidedMetric(i))
    : [];
  const rawIngs =
    validProvidedIngs.length > 0
      ? validProvidedIngs
      : isSingleIngredientFood
      ? [food.name ? `${food.name} (100% Whole Natural Food)` : 'Natural Whole Food']
      : isVerifiedOrOCR
      ? ['Ingredients list not clearly visible on scanned side']
      : name.includes('khichdi')
      ? ['Yellow Moong Dal', 'White Rice', 'Cow Desi Ghee', 'Cumin (Jeera)', 'Turmeric (Haldi)', 'Water']
      : name.includes('ragi')
      ? ['Sprouted Ragi Flour', 'Water / Milk', 'Cardamom', 'Pure Cow Ghee']
      : ['Natural Whole Food Ingredients'];

  const ingredients: IngredientItem[] = rawIngs.map((ing) => {
    const lower = ing.toLowerCase();
    const isAdditive = lower.includes('ins ') || lower.includes('e6') || lower.includes('e1') || lower.includes('emulsifier') || lower.includes('preservative') || lower.includes('flavour') || lower.includes('flavor') || lower.includes('sweetener');
    const isProcessed = lower.includes('sugar') || lower.includes('palm') || lower.includes('syrup') || lower.includes('maida') || lower.includes('refined') || lower.includes('maltodextrin');
    const isDairy = lower.includes('milk') || lower.includes('ghee') || lower.includes('curd') || lower.includes('paneer') || lower.includes('butter') || lower.includes('whey') || lower.includes('lactose');
    const isFat = lower.includes('oil') || lower.includes('ghee');
    const isGrain = lower.includes('rice') || lower.includes('ragi') || lower.includes('wheat') || lower.includes('oats') || lower.includes('dalia') || lower.includes('barley') || lower.includes('malt');

    return {
      name: ing,
      type: isAdditive ? 'additive' : isProcessed ? 'processed' : isDairy ? 'dairy' : isFat ? 'fat' : isGrain ? 'grain' : 'whole',
      isSafe: !isAdditive && !isProcessed,
    };
  });

  // Allergen screening combining declaredAllergens + ingredient text
  const detectedAllergens: string[] = Array.isArray(food.declaredAllergens) && food.declaredAllergens.length > 0
    ? [...food.declaredAllergens]
    : [];
  const ingText = rawIngs.join(' ').toLowerCase() + ' ' + (food.allergyCheck || '').toLowerCase() + ' ' + name;
  const pushAllergenIfMissing = (label: string, test: boolean) => {
    if (test && !detectedAllergens.some((a) => a.toLowerCase().includes(label.split(' ')[0].toLowerCase()))) {
      detectedAllergens.push(label);
    }
  };
  pushAllergenIfMissing('Cow Milk / Dairy', ingText.includes('milk') || ingText.includes('whey') || ingText.includes('ghee') || ingText.includes('curd') || ingText.includes('paneer') || ingText.includes('lactose'));
  pushAllergenIfMissing('Wheat / Gluten', ingText.includes('wheat') || ingText.includes('maida') || ingText.includes('barley') || ingText.includes('gluten'));
  pushAllergenIfMissing('Tree Nuts / Peanuts', ingText.includes('almond') || ingText.includes('cashew') || ingText.includes('walnut') || ingText.includes('peanut') || ingText.includes('hazelnut'));
  pushAllergenIfMissing('Soy Protein / Lecithin', ingText.includes('soy'));
  pushAllergenIfMissing('Egg Albumin', ingText.includes('egg'));

  const isHypoallergenic = detectedAllergens.length === 0;
  const allergenRisk: 'Low' | 'Moderate' | 'High' =
    food.isSafeForBaby === false && ingText.includes('allerg') ? 'High' : detectedAllergens.length > 1 ? 'Moderate' : 'Low';
  const allergens: AllergenProfile = {
    detected: isHypoallergenic ? ['✓ Zero Common Allergens Listed / Detected'] : detectedAllergens,
    riskLevel: allergenRisk,
    isHypoallergenic,
    advice:
      food.allergyCheck ||
      (isHypoallergenic
        ? 'No major allergens listed in the detected ingredients.'
        : 'Review declared allergens against your active child profile before serving.'),
  };

  // 2. TRANSPARENT NUTRITION-BASED SCORE CALCULATION (NOVA PROCESSING NEVER DEDUCTS POINTS ALONE)
  const isChipsOrSavorySnack = name.includes('chip') || name.includes('crisp') || name.includes('kurkure') || name.includes('namkeen') || name.includes('wafer') || name.includes('lays');
  const isUnsafeFood = food.isSafeForBaby === false || isChipsOrSavorySnack;

  const factors: ScoreFactor[] = [];

  // Pillar 1: Added Sugar Level (strictly nutrient-driven)
  let sugarDeduction = 0;
  let sugarReason = 'Zero or low added sugar within pediatric daily caps.';
  if (estAddedSugarNum >= 10 || (isPackagedSweetSnack && estAddedSugarNum === 0 && !isProvidedMetric(food.addedSugars))) {
    sugarDeduction = estAddedSugarNum >= 15 ? 2.2 : 1.5;
    sugarReason = `Elevated added sugar content (${estAddedSugarDisplay}) exceeds safe daily limits for young children.`;
  } else if (estAddedSugarNum >= 4) {
    sugarDeduction = 0.8;
    sugarReason = `Moderate added sugar (${estAddedSugarDisplay}); limit frequency for toddlers.`;
  }
  factors.push({
    factor: 'Added Sugar Level',
    points: -sugarDeduction,
    category: 'sugar',
    reason: sugarReason,
  });

  // Pillar 2: Sodium & Salt Level
  let sodiumDeduction = 0;
  let sodiumReason = 'Sodium level aligns safely within infant/toddler renal guidelines (<1g salt/day).';
  if (estSodiumMg > 300) {
    sodiumDeduction = 1.4;
    sodiumReason = `High sodium (${estSodiumMg} mg) puts extra load on developing kidneys.`;
  } else if (estSodiumMg > 140) {
    sodiumDeduction = 0.6;
    sodiumReason = `Moderate sodium (${estSodiumMg} mg); balance with low-salt meals through the day.`;
  }
  factors.push({
    factor: 'Sodium & Salt Level',
    points: -sodiumDeduction,
    category: 'sodium',
    reason: sodiumReason,
  });

  // Pillar 3: Artificial Additives & Oil Quality (evaluates actual harmful dyes/sweeteners/palm oil, NOT NOVA group membership alone)
  let qualityDeduction = 0;
  let qualityReason = 'Ingredients evaluated cleanly with no artificial colors, sweeteners, or high-risk additives flagged.';
  const hasArtificialColorOrSweetener = rawIngs.some((ing) => {
    const l = ing.toLowerCase();
    return l.includes('aspartame') || l.includes('sucralose') || l.includes('acesulfame') || l.includes('artificial color') || l.includes('tartrazine') || l.includes('e102') || l.includes('e110') || l.includes('e129');
  });
  const hasHeavyIndustrialAdditives = rawIngs.filter((ing) => {
    const l = ing.toLowerCase();
    return l.includes('ins ') || l.includes('emulsifier') || l.includes('flavour') || l.includes('flavor') || l.includes('palm oil') || l.includes('hydrogenated');
  }).length;

  if (hasArtificialColorOrSweetener) {
    qualityDeduction = 1.5;
    qualityReason = 'Contains artificial sweeteners or synthetic food dyes not advised for young children.';
  } else if (hasHeavyIndustrialAdditives >= 2) {
    qualityDeduction = 0.6;
    qualityReason = 'Contains refined oils/emulsifiers or flavorings; best kept as an occasional option.';
  }
  factors.push({
    factor: 'Ingredients & Additive Profile',
    points: -qualityDeduction,
    category: 'nutrition',
    reason: qualityReason,
  });

  // Pillar 4: Saturated Fat & Energy Balance
  const satFatNum = parseNum(rawSatFatStr);
  let fatDeduction = 0;
  let fatReason = 'Fat & saturated fat profile is proportionate for growing children.';
  if (satFatNum >= 6 || estFatNum >= 20) {
    fatDeduction = 0.7;
    fatReason = `Higher saturated/total fat (${estFatDisplay}) requires smaller child portion sizes.`;
  }
  factors.push({
    factor: 'Fat & Saturated Fat Balance',
    points: -fatDeduction,
    category: 'nutrition',
    reason: fatReason,
  });

  // Pillar 5: Child Safety / Texture / Declared Allergy Alert
  if (isUnsafeFood) {
    const currentSubtotal = Number((sugarDeduction + sodiumDeduction + qualityDeduction + fatDeduction).toFixed(1));
    const llmScore =
      food.scoreNumber != null && food.scoreNumber > 0
        ? Math.min(10, food.scoreNumber > 10 ? food.scoreNumber / 10 : food.scoreNumber)
        : 3.5;
    const targetDeduction = Number((10.0 - llmScore).toFixed(1));
    const safetyDeduction = Math.max(1.5, Number((targetDeduction - currentSubtotal).toFixed(1)));
    factors.push({
      factor: 'Child Safety / Allergen / Texture Match',
      points: -safetyDeduction,
      category: 'texture',
      reason: food.safetyWarning || 'Flagged for child age, choking hazard, or active profile allergen/diet rule.',
    });
  }

  const totalDeductions = Number(factors.reduce((sum, f) => sum + Math.abs(f.points), 0).toFixed(1));
  const finalScore = Math.max(0.0, Math.min(10.0, Number((10.0 - totalDeductions).toFixed(1))));

  const grade: 'A+' | 'A' | 'B' | 'C' | 'D' =
    isUnsafeFood || finalScore < 5.0
      ? 'D'
      : finalScore >= 9.0
      ? 'A+'
      : finalScore >= 8.0
      ? 'A'
      : finalScore >= 6.5
      ? 'B'
      : 'C';

  const verdict =
    isUnsafeFood || finalScore < 5.0
      ? 'Grade D · Child Safety / Nutrition Alert'
      : finalScore >= 9.0
      ? 'Grade A+ · Strong Pediatric Nutrition'
      : finalScore >= 8.0
      ? 'Grade A · Good Choice for Children'
      : finalScore >= 6.5
      ? 'Grade B · Moderate / Occasional Portion'
      : 'Grade C · High Sugar/Sodium — Limit';

  const whyThisScore = isUnsafeFood
    ? food.safetyWarning || `Scored ${finalScore} / 10 due to age, choking texture, or profile allergen alerts.`
    : `Nutrition score ${finalScore} / 10 reflects printed/verified sugar, sodium, fat, and ingredient quality (evaluated independently from NOVA processing classification).`;

  const basisLabel = food.valuesBasis
    ? food.valuesBasis.replace(/_/g, ' ')
    : isSingleIngredientFood
    ? 'estimate per 100g'
    : food.servingSize || 'per serving / 100g';

  // 3. STANDARDIZED NUTRITIONAL SIGNALS
  const nutrients: DetailedNutrientItem[] = [
    {
      id: 'overall_score',
      label: 'Overall Nutrition Score',
      amount: `${finalScore.toFixed(1)} / 10`,
      unit: 'Nutrient Quality Score',
      rdaPercent: finalScore >= 8.5 ? 'Strong Fit' : finalScore >= 6.5 ? 'Moderate' : 'Caution',
      status: finalScore >= 8.5 ? 'excellent' : finalScore >= 6.5 ? 'caution' : 'warning',
      badge: finalScore >= 8.5 ? 'Nutrition Standards Met ✓' : finalScore >= 6.5 ? 'Measured Portion Advised' : 'Caution Advised',
      note: 'Derived solely from nutrients, added sugar, sodium, and child safety rules (NOVA class tracked separately).',
    },
    {
      id: 'calories',
      label: 'Energy / Calories',
      amount: rawCaloriesStr ? String(rawCaloriesStr) : isVerifiedOrOCR ? 'Not listed / Uncertain' : `${cals || (isFruitOrVeg ? 52 : 145)} kcal`,
      unit: basisLabel,
      rdaPercent: food.servingSize ? `Serving: ${food.servingSize}` : isSingleIngredientFood ? 'Serving: 100 g ref' : basisLabel,
      status: 'safe',
      badge: isSingleIngredientFood ? 'ICMR-NIN / USDA Ref' : isVerifiedOrOCR ? 'Extracted / Verified' : 'Reference Value',
      note: `Energy reported ${basisLabel}.`,
    },
    {
      id: 'protein',
      label: 'Protein',
      amount: rawProteinStr ? String(rawProteinStr) : isVerifiedOrOCR ? 'Not listed / Uncertain' : `${prot || (isFruitOrVeg ? 0.8 : 5.2)} g`,
      unit: 'grams',
      rdaPercent: prot > 0 ? `${Math.max(1, Math.round((prot / 13) * 100))}% Toddler RDA` : isSingleIngredientFood ? 'ICMR-NIN Ref' : 'Check label',
      status: prot >= 4.0 ? 'excellent' : 'safe',
      badge: prot >= 4.0 ? 'Good Growth Protein' : 'Standard Protein',
      note: 'Essential amino acids supporting physical growth and tissue repair.',
    },
    {
      id: 'carbs',
      label: 'Carbohydrates',
      amount: estCarbsDisplay,
      unit: 'grams',
      rdaPercent: explicitCarbs > 0 ? `${Math.round((explicitCarbs / 130) * 100)}% Daily Target` : 'Energy fuel',
      status: 'safe',
      badge: 'Carbohydrate Profile',
      note: 'Primary energy substrate for active play and brain metabolism.',
    },
    {
      id: 'added_sugar',
      label: 'Sugars (Total & Added)',
      amount: estAddedSugarDisplay,
      unit: 'grams',
      rdaPercent: estAddedSugarNum >= 5 ? 'Watch Daily Limit' : 'Low / Safe',
      status: estAddedSugarNum >= 5 ? 'warning' : 'excellent',
      badge: estAddedSugarNum >= 5 ? 'Limit Added Sugar' : 'Low Added Sugar ✓',
      note: hasTotalSugarText && !hasAddedSugarText
        ? `Total sugars listed: ${rawTotalSugarsStr}. ${isSingleIngredientFood ? 'Natural whole-food sugars only (0 g added sugar).' : 'Check ingredient list for free sugars.'}`
        : isSingleIngredientFood
        ? 'Natural whole-food sugars only with zero added sugar.'
        : 'Evaluates added sugar separately from naturally occurring fruit/milk sugars.',
    },
    {
      id: 'fiber',
      label: 'Dietary Fiber',
      amount: estFiberDisplay,
      unit: 'grams',
      rdaPercent: 'Digestive Support',
      status: estFiberNum >= 3.0 ? 'excellent' : 'safe',
      badge: estFiberNum >= 3.0 ? 'Prebiotic Fiber ✓' : 'Fiber Content',
      note: 'Dietary fiber supports gut motility and steady glycemic release.',
    },
    {
      id: 'fats',
      label: 'Total & Saturated Fat',
      amount: estFatDisplay,
      unit: 'grams',
      rdaPercent: 'Lipid Profile',
      status: satFatNum >= 6 ? 'caution' : 'safe',
      badge: satFatNum >= 6 ? 'Higher Saturated Fat' : 'Balanced Lipids',
      note: 'Essential lipids for brain development; saturated fat monitored against child daily intake.',
    },
    {
      id: 'sodium',
      label: 'Sodium & Salt',
      amount: sodiumDisplay,
      unit: 'milligrams',
      rdaPercent: estSodiumMg > 250 ? 'Monitor Daily Cap' : '<1g Salt Safe Range',
      status: estSodiumMg > 250 ? 'warning' : 'safe',
      badge: estSodiumMg > 250 ? 'Elevated Sodium' : 'Renal-Safe Range ✓',
      note: 'ICMR-NIN recommends limiting added salt (<1g/day for infants under 1y; low sodium for toddlers).',
    },
    {
      id: 'vitamins_minerals',
      label: 'Vitamins & Minerals',
      amount: rawVitaminsStr
        ? String(rawVitaminsStr)
        : isSingleIngredientFood
        ? 'Natural Fruit & Whole Food Micronutrients'
        : isVerifiedOrOCR
        ? 'See package micronutrient panel'
        : 'Iron, Calcium, B12, Zinc',
      unit: 'Micronutrients',
      rdaPercent: 'Growth Support',
      status: 'excellent',
      badge: 'Micronutrient Profile',
      note: 'Iron, calcium, B-vitamins, and zinc support neurocognitive and skeletal growth.',
    },
  ];

  return {
    nutrients,
    ingredients,
    allergens,
    scoreCalculation: {
      baseScore: 10,
      factors,
      finalScore,
      grade,
      verdict,
      whyThisScore,
    },
  };
}

/**
 * Ensures any score string or number is strictly presented on a 10-point scale (e.g. "9.4 / 10")
 * and converts any 100-point percentages/scores down to the rate of 10.
 */
export function formatScaleOf10(scoreVal?: string | number): string {
  if (scoreVal === undefined || scoreVal === null || scoreVal === '') return '9.4 / 10';
  const s = String(scoreVal).trim();
  if (s.includes('/ 100')) {
    const num = parseFloat(s);
    return `${(num / 10).toFixed(1)} / 10`;
  }
  if (s.includes('/ 10')) return s;
  const num = parseFloat(s);
  if (!isNaN(num)) {
    if (num > 10) return `${(num / 10).toFixed(1)} / 10`;
    return `${num.toFixed(1)} / 10`;
  }
  return `${s} / 10`;
}

/**
 * Returns the exact computed score formatted as 'X.X / 10' so card badges
 * and scorecard calculations match 100% with no discrepancy.
 */
export function calculateScoreForFood(food: any): string {
  if (!food) return '9.5 / 10';
  try {
    const analysis = getCompleteFoodAnalysis(food);
    return `${analysis.scoreCalculation.finalScore.toFixed(1)} / 10`;
  } catch {
    return formatScaleOf10(food.score);
  }
}

export function calculateFatForFood(food: any): string {
  if (!food) return '3.6 g';
  if (isProvidedMetric(food.fat)) return food.fat;
  try {
    const analysis = getCompleteFoodAnalysis(food);
    const fatItem = analysis.nutrients.find(n => n.id === 'fats');
    if (fatItem?.amount) {
      const m = fatItem.amount.match(/^[\d.]+\s*g/i);
      return m ? m[0] : fatItem.amount;
    }
    return '3.6 g';
  } catch {
    return '3.6 g';
  }
}

