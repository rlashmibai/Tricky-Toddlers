export interface RecipeSourceLink {
  title: string;
  uri: string;
}

export interface GeneratedRecipe {
  id: string;
  name: string;
  summary?: string;
  mealType: 'Breakfast' | 'Lunch' | 'Snack' | 'Quick Snack' | 'Dinner' | 'Dessert' | string;
  prepTime: string;
  cookTime: string;
  textureGuide: string;
  ingredients: string[];
  instructions: string[];
  nutritionBenefits: string;
  safetyAlerts: string;
  sources?: RecipeSourceLink[];
}

export interface AIRecipeBatchRecord {
  id: string;
  date: string;
  time: string;
  timestamp: number;
  childAgeYears: string;
  childId?: string;
  childName?: string;
  ingredientsInput: string;
  recipes: GeneratedRecipe[];
  sources?: RecipeSourceLink[];
}

const STORAGE_KEY = 'tt_ai_baby_recipe_history_v2';

export const RECIPE_HISTORY_RESET_FLAG = 'tt_ai_recipe_fresh_start_2026_11_27';

export const INITIAL_RECIPE_HISTORY: AIRecipeBatchRecord[] = [];

export const getRecipeHistoryScopeKey = (explicitScope?: string): string => {
  if (explicitScope) return explicitScope;
  if (typeof window === 'undefined') return 'guest';
  const mode = localStorage.getItem('tt_auth_mode');
  const uid = localStorage.getItem('cached_user_uid');
  return mode === 'account' && uid ? uid : 'guest';
};

const getScopedRecipeStorageKey = (explicitScope?: string): string => {
  const scope = getRecipeHistoryScopeKey(explicitScope);
  return scope === 'guest' ? STORAGE_KEY : `${STORAGE_KEY}_${scope}`;
};

export const ensureFreshRecipeHistory = (): void => {
  if (typeof window === 'undefined') return;
  try {
    if (localStorage.getItem(RECIPE_HISTORY_RESET_FLAG) !== '1') {
      localStorage.setItem(STORAGE_KEY, JSON.stringify([]));
      localStorage.setItem(RECIPE_HISTORY_RESET_FLAG, '1');
    }
  } catch {
    // ignore storage errors
  }
};

export const getSavedRecipeHistory = (explicitScope?: string): AIRecipeBatchRecord[] => {
  if (typeof window === 'undefined') return [];
  try {
    ensureFreshRecipeHistory();
    const key = getScopedRecipeStorageKey(explicitScope);
    const raw = localStorage.getItem(key);
    if (!raw) {
      localStorage.setItem(key, JSON.stringify([]));
      return [];
    }
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed;
    }
    return [];
  } catch (err) {
    console.error('Error loading AI recipe history:', err);
    return [];
  }
};

export const saveRecipeBatch = (record: AIRecipeBatchRecord, explicitScope?: string): AIRecipeBatchRecord[] => {
  if (typeof window === 'undefined') return [record];
  try {
    const key = getScopedRecipeStorageKey(explicitScope);
    const existing = getSavedRecipeHistory(explicitScope);
    // Prepend new batch to front
    const updated = [record, ...existing.filter(r => r.id !== record.id)];
    localStorage.setItem(key, JSON.stringify(updated));
    return updated;
  } catch (err) {
    console.error('Error saving AI recipe batch:', err);
    return [record];
  }
};

export const deleteRecipeBatch = (id: string, explicitScope?: string): AIRecipeBatchRecord[] => {
  if (typeof window === 'undefined') return [];
  try {
    if (getRecipeHistoryScopeKey(explicitScope) === 'guest') {
      return getSavedRecipeHistory(explicitScope);
    }
    const key = getScopedRecipeStorageKey(explicitScope);
    const existing = getSavedRecipeHistory(explicitScope);
    const updated = existing.filter(r => r.id !== id);
    localStorage.setItem(key, JSON.stringify(updated));
    return updated;
  } catch (err) {
    console.error('Error deleting recipe batch:', err);
    return [];
  }
};

export const clearAllRecipeHistory = (explicitScope?: string): AIRecipeBatchRecord[] => {
  if (typeof window === 'undefined') return [];
  try {
    if (getRecipeHistoryScopeKey(explicitScope) === 'guest') {
      return getSavedRecipeHistory(explicitScope);
    }
    const key = getScopedRecipeStorageKey(explicitScope);
    localStorage.setItem(key, JSON.stringify([]));
    return [];
  } catch (err) {
    console.error('Error clearing recipe history:', err);
    return [];
  }
};
