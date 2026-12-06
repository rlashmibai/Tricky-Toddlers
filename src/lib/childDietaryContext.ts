export interface ChildClinicalDietaryContext {
  childName: string;
  childAge: string;
  isGeneralMode: boolean;
  dietType: string;
  religiousCultural: string[];
  customRestrictions: string;
  foodsToAvoid: string[];
  allergiesIntolerances: string[];
  feedingStyles: string[];
  aiInstructions: string;
}

const DEMO_ASHWATH_DIET = {
  dietType: 'Vegetarian',
  religiousCultural: ['No specific restrictions'],
  customRestrictions: '',
  foodsToAvoid: ['No artificial sweeteners', 'No food coloring / artificial colors', 'No packaged junk food'],
  allergiesIntolerances: ['Peanut'],
  feedingStyles: ['Baby-led weaning (BLW)', 'Finger foods'],
  aiInstructions:
    'Ashwath is 2.5 years old, active, loves finger foods, and responds gently to positive affirmations and simple choices.',
};

const DEMO_ANANYA_DIET = {
  dietType: 'Vegetarian + Eggs',
  religiousCultural: ['Sattvic'],
  customRestrictions: 'Ayurvedic principles',
  foodsToAvoid: ['No onion', 'No garlic', 'No chemicals', 'No refined sugar'],
  allergiesIntolerances: ['Lactose', 'Milk / dairy'],
  feedingStyles: ['Mashed / soft foods', 'Spoon feeding'],
  aiInstructions:
    'Ananya prefers gentle, soft textures and lactose-free / dairy-safe options. Avoid whole nuts, dairy, honey under 12m, and strong spices.',
};

export function getChildDietaryContext(params: {
  childId: 1 | 2 | 'general';
  isAccountUser: boolean;
  profile: any;
  childName: string;
  childAge: string;
}): ChildClinicalDietaryContext {
  const { childId, isAccountUser, profile, childName, childAge } = params;

  if (childId === 'general') {
    return {
      childName: 'General Child Guidance',
      childAge: 'All Ages',
      isGeneralMode: true,
      dietType: 'Balanced Pediatric Nutrition',
      religiousCultural: [],
      customRestrictions: '',
      foodsToAvoid: ['Excess added sugar', 'High sodium snacks', 'Whole choking hazards'],
      allergiesIntolerances: [],
      feedingStyles: [],
      aiInstructions: '',
    };
  }

  // Try per-child saved dietary configuration first
  if (typeof window !== 'undefined') {
    try {
      const savedRaw = localStorage.getItem(`child_${childId}_dietary_config`);
      if (savedRaw) {
        const parsed = JSON.parse(savedRaw);
        return {
          childName,
          childAge,
          isGeneralMode: false,
          dietType: parsed.dietType || profile?.dietType || 'Vegetarian',
          religiousCultural: Array.isArray(parsed.religiousCultural) ? parsed.religiousCultural : [],
          customRestrictions: parsed.customRestrictions || '',
          foodsToAvoid: [
            ...(Array.isArray(parsed.foodsToAvoid) ? parsed.foodsToAvoid : []),
            ...(parsed.otherFoodsToAvoid ? [String(parsed.otherFoodsToAvoid)] : []),
          ].filter(Boolean),
          allergiesIntolerances: [
            ...(Array.isArray(parsed.allergiesIntolerances) ? parsed.allergiesIntolerances : []),
            ...(parsed.otherAllergyIntolerance ? [String(parsed.otherAllergyIntolerance)] : []),
          ].filter(Boolean),
          feedingStyles: Array.isArray(parsed.feedingStyles) ? parsed.feedingStyles : [],
          aiInstructions: parsed.aiInstructions || '',
        };
      }
    } catch {
      // ignore storage read error
    }
  }

  // Guest Account defaults for Ashwath (Child 1) & Ananya (Child 2)
  if (!isAccountUser) {
    const demo = childId === 2 ? DEMO_ANANYA_DIET : DEMO_ASHWATH_DIET;
    return {
      childName,
      childAge,
      isGeneralMode: false,
      ...demo,
    };
  }

  // Personal Account profile fallback + generic localStorage fallback
  let fallbackAvoid: string[] = [];
  let fallbackAllergies: string[] = [];
  if (typeof window !== 'undefined') {
    try {
      fallbackAvoid = JSON.parse(localStorage.getItem('baby_foods_to_avoid') || '[]');
      fallbackAllergies = JSON.parse(localStorage.getItem('baby_allergies_intolerances') || '[]');
    } catch {
      // ignore
    }
  }

  return {
    childName,
    childAge,
    isGeneralMode: false,
    dietType: profile?.dietType || (typeof window !== 'undefined' ? localStorage.getItem('baby_diet_type') : null) || 'Vegetarian',
    religiousCultural: Array.isArray(profile?.religiousCultural) ? profile.religiousCultural : [],
    customRestrictions: profile?.customRestrictions || '',
    foodsToAvoid: Array.isArray(profile?.foodsToAvoid) ? profile.foodsToAvoid : fallbackAvoid,
    allergiesIntolerances: Array.isArray(profile?.allergiesIntolerances) ? profile.allergiesIntolerances : fallbackAllergies,
    feedingStyles: Array.isArray(profile?.feedingStyles) ? profile.feedingStyles : [],
    aiInstructions: profile?.aiInstructions || '',
  };
}
