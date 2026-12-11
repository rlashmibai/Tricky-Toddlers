import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { 
  Baby, 
  ShieldAlert, 
  Utensils, 
  Syringe, 
  Check, 
  Plus, 
  X, 
  Save, 
  Loader2, 
  CheckCircle2, 
  Calendar, 
  AlertCircle, 
  Sparkles,
  Info,
  Heart,
  Trash2,
  Clock,
  RotateCcw,
  ArrowRight,
  ExternalLink,
  User,
  Award,
  Bot,
  Lock
} from 'lucide-react';
import { useAuth, normalizeGuestParentName, normalizeGuestChild1Name, normalizeGuestChild2Name, formatChildAge, GUEST_CHILD1_DOB, GUEST_CHILD2_DOB } from '../lib/AuthContext';
import { db, handleFirestoreError } from '../lib/firebase';
import { doc, updateDoc, serverTimestamp } from 'firebase/firestore';
import { playSound } from '../lib/sounds';
import { triggerToast } from '../lib/ToastContext';
import { ALL_VACCINES, reconcileVaccinesWithSchedule, getVaccineStorageKey, getScopedVaccinesForChild } from './VaccineTracker';
import { ChildProfileSelector } from './ChildProfileSelector';
import { trackFeatureAction } from '../lib/analyticsTracker';
import { triggerGuestAccountLockModal } from './GuestAccountLockModal';

export interface VaccineRecord {
  id: string;
  ageMilestone: string;
  vaccineName: string;
  diseaseProtected: string;
  status: 'Completed' | 'Upcoming' | 'Scheduled';
  doseNumber: string;
  recommendedDate?: string;
  dateAdministered?: string;
  notes?: string;
  isCustom?: boolean;
}

const DEFAULT_VACCINES: VaccineRecord[] = ALL_VACCINES.map(v => ({
  id: v.id,
  ageMilestone: v.ageMilestone,
  vaccineName: v.vaccineName,
  diseaseProtected: v.diseaseProtected,
  status: (v.status || 'Upcoming') as 'Completed' | 'Upcoming' | 'Scheduled',
  doseNumber: v.doseNumber,
  recommendedDate: v.recommendedWindow,
  dateAdministered: v.dateAdministered || '',
  notes: v.description || '',
  isCustom: v.isCustom || false
}));

export const DIET_TYPES = [
  'Vegetarian',
  'Vegan',
  'Vegetarian + Eggs',
  'Non-Vegetarian'
] as const;

export const RELIGIOUS_CULTURAL_OPTIONS = [
  'No specific restrictions',
  'Jain',
  'Halal',
  'Sattvic'
] as const;

export const FOODS_TO_AVOID_OPTIONS = [
  'No onion',
  'No garlic',
  'No root vegetables',
  'No eggs',
  'No meat',
  'No Seafood',
  'No pork',
  'No chemicals',
  'No artificial sweeteners',
  'No food coloring / artificial colors',
  'No Mushrooms'
] as const;

export const ALLERGIES_INTOLERANCES_OPTIONS = [
  'Milk / dairy',
  'Lactose',
  'Egg',
  'Peanut',
  'Nuts',
  'Wheat / gluten',
  'Soy',
  'Sesame',
  'Seafood'
] as const;

export const FEEDING_STYLE_OPTIONS = [
  'Baby-led weaning (BLW)',
  'Spoon feeding',
  'Combination feeding',
  'Finger foods',
  'Mashed / soft foods'
] as const;

export const ASHWATH_DEFAULT_PROMPT = "Ashwath is a healthy, active toddler who loves sensory play and outdoor exploration. Prefers nutritious, home-cooked vegetarian meals (khichdi, curd rice, steamed vegetables, and fruit slices) with low salt, zero refined sugar, and no artificial additives. Sensitive to loud noises, experiences teething discomfort, and thrives on a consistent afternoon nap and soothing bedtime routine. Please keep all advice gentle, actionable, and age-appropriate.";

export interface ChildDietaryConfig {
  babyName: string;
  babyBirthDate: string;
  dietType: string;
  religiousCultural: string[];
  otherReligiousPreference: string;
  customRestrictions: string;
  foodsToAvoid: string[];
  otherFoodsToAvoid: string;
  allergiesIntolerances: string[];
  otherAllergyIntolerance: string;
  feedingStyles: string[];
  aiInstructions: string;
}

export const CHILD_1_DEMO: ChildDietaryConfig = {
  babyName: 'Ashwath',
  babyBirthDate: GUEST_CHILD1_DOB,
  dietType: 'Vegetarian',
  religiousCultural: ['No specific restrictions'],
  otherReligiousPreference: '',
  customRestrictions: '',
  foodsToAvoid: ['No artificial sweeteners', 'No food coloring / artificial colors'],
  otherFoodsToAvoid: 'No packaged junk food',
  allergiesIntolerances: ['Peanut'],
  otherAllergyIntolerance: '',
  feedingStyles: ['Baby-led weaning (BLW)', 'Finger foods'],
  aiInstructions: ASHWATH_DEFAULT_PROMPT,
};

export const CHILD_2_DEMO: ChildDietaryConfig = {
  babyName: 'Ananya',
  babyBirthDate: GUEST_CHILD2_DOB,
  dietType: 'Vegetarian + Eggs',
  religiousCultural: ['Sattvic'],
  otherReligiousPreference: '',
  customRestrictions: 'Ayurvedic principles',
  foodsToAvoid: ['No onion', 'No garlic', 'No chemicals'],
  otherFoodsToAvoid: 'No refined sugar',
  allergiesIntolerances: ['Lactose', 'Milk / dairy'],
  otherAllergyIntolerance: 'Mild dairy sensitivity',
  feedingStyles: ['Mashed / soft foods', 'Spoon feeding'],
  aiInstructions: "Ananya is gentle and prefers pureed fruits, mashed dal/khichdi, and lactose-free soft foods. Avoid whole nuts, dairy, and strong spices.",
};

export const BabyHealthSettings: React.FC = () => {
  const { user, profile, childProfiles, activeChild, activeChildIndex, switchActiveChild, refreshProfile, isAccountUser } = useAuth();
  const navigate = useNavigate();
  const isGuestAccount = !isAccountUser;
  const scopeKey = isAccountUser && user?.uid ? user.uid : 'guest';
  const [selectedChildId, setSelectedChildId] = useState<1 | 2>(() => activeChildIndex || 1);

  const guardGuestDietaryEdit = (attemptedField: string): boolean => {
    if (isGuestAccount) {
      triggerGuestAccountLockModal(attemptedField);
      return true;
    }
    return false;
  };

  // Basic Info
  const [parentName, setParentName] = useState(() => {
    if (isAccountUser) {
      return profile?.parentName || profile?.name || profile?.firstName || localStorage.getItem('parent_name') || profile?.username || '';
    }
    return 'Lashmi';
  });

  const [babyName, setBabyName] = useState(() => {
    if (isAccountUser) {
      return activeChild?.name || profile?.babyName || profile?.childName || localStorage.getItem('baby_name') || '';
    }
    return (activeChildIndex || 1) === 2 ? 'Ananya' : 'Ashwath';
  });

  const [babyBirthDate, setBabyBirthDate] = useState(() => {
    if (isAccountUser) {
      return activeChild?.birthDate || profile?.babyBirthDate || localStorage.getItem('baby_birthdate') || '';
    }
    return (activeChildIndex || 1) === 2 ? GUEST_CHILD2_DOB : GUEST_CHILD1_DOB;
  });

  const [aiInstructions, setAiInstructions] = useState(() => {
    if (isAccountUser) {
      const saved = profile?.aiInstructions || localStorage.getItem('baby_ai_instructions') || '';
      if (saved && !saved.startsWith('Ashwath is a healthy, active toddler') && !saved.startsWith('Child 1 is a healthy, active toddler')) return saved;
      const cName = activeChild?.name || profile?.babyName || profile?.childName || 'our child';
      return `${cName} enjoys nutritious home-cooked meals and age-appropriate routines. Please keep all advice gentle, actionable, and tailored to ${cName}'s developmental stage.`;
    }
    if ((activeChildIndex || 1) === 2) {
      return CHILD_2_DEMO.aiInstructions;
    }
    const rawPrompt = profile?.aiInstructions || ASHWATH_DEFAULT_PROMPT;
    return rawPrompt.replace(/\bChild 1\b/g, 'Ashwath').replace(/\bChild 2\b/g, 'Ananya');
  });

  // Calculate baby age automatically from mandatory DOB (shared single source of truth)
  const calculateAgeFromDob = (dob: string) => {
    if (!dob) return '';
    return formatChildAge(dob, '');
  };

  const calculatedAge = calculateAgeFromDob(babyBirthDate);

  // 1. Diet Type (Single Select)
  const [dietType, setDietType] = useState<string>(() => {
    return profile?.dietType || localStorage.getItem('baby_diet_type') || 'Vegetarian';
  });

  // 2. Religious / Cultural (Multi Select + 2 text boxes)
  const [religiousCultural, setReligiousCultural] = useState<string[]>(() => {
    if (profile?.religiousCultural && Array.isArray(profile.religiousCultural)) {
      return profile.religiousCultural;
    }
    try {
      const saved = localStorage.getItem('baby_religious_cultural');
      if (saved) return JSON.parse(saved);
    } catch (e) {}
    return ['No specific restrictions'];
  });
  const [otherReligiousPreference, setOtherReligiousPreference] = useState<string>(() => {
    return profile?.otherReligiousPreference || localStorage.getItem('baby_other_religious_preference') || '';
  });
  const [customRestrictions, setCustomRestrictions] = useState<string>(() => {
    return profile?.customRestrictions || localStorage.getItem('baby_custom_restrictions') || '';
  });

  // 3. Foods to Avoid (Multi Select + 1 text box)
  const [foodsToAvoid, setFoodsToAvoid] = useState<string[]>(() => {
    if (profile?.foodsToAvoid && Array.isArray(profile.foodsToAvoid)) {
      return profile.foodsToAvoid;
    }
    try {
      const saved = localStorage.getItem('baby_foods_to_avoid');
      if (saved) return JSON.parse(saved);
    } catch (e) {}
    return [];
  });
  const [otherFoodsToAvoid, setOtherFoodsToAvoid] = useState<string>(() => {
    return profile?.otherFoodsToAvoid || localStorage.getItem('baby_other_foods_to_avoid') || '';
  });

  // 4. Allergies / Intolerances (Multi Select + 1 text box)
  const [allergiesIntolerances, setAllergiesIntolerances] = useState<string[]>(() => {
    if (profile?.allergiesIntolerances && Array.isArray(profile.allergiesIntolerances)) {
      return profile.allergiesIntolerances;
    }
    try {
      const saved = localStorage.getItem('baby_allergies_intolerances');
      if (saved) return JSON.parse(saved);
    } catch (e) {}
    return ['Peanut'];
  });
  const [otherAllergyIntolerance, setOtherAllergyIntolerance] = useState<string>(() => {
    return profile?.otherAllergyIntolerance || localStorage.getItem('baby_other_allergy_intolerance') || '';
  });

  // 5. Feeding Style (Multi Select)
  const [feedingStyles, setFeedingStyles] = useState<string[]>(() => {
    if (profile?.feedingStyles && Array.isArray(profile.feedingStyles)) {
      return profile.feedingStyles;
    }
    try {
      const saved = localStorage.getItem('baby_feeding_styles');
      if (saved) return JSON.parse(saved);
    } catch (e) {}
    return ['Baby-led weaning (BLW)', 'Finger foods'];
  });

  const toVaccineRecords = (list: any[]): VaccineRecord[] =>
    reconcileVaccinesWithSchedule(list).map(v => ({
      id: v.id,
      ageMilestone: v.ageMilestone,
      vaccineName: v.vaccineName,
      diseaseProtected: v.diseaseProtected,
      status: v.status,
      doseNumber: v.doseNumber,
      recommendedDate: v.recommendedWindow,
      dateAdministered: v.dateAdministered || '',
      notes: v.notes || v.description || '',
      isCustom: v.isCustom || false
    }));

  // Vaccinations (strictly scoped per child & account, reconciled to IAP-ACVIP 2025 schedule)
  const [vaccinations, setVaccinations] = useState<VaccineRecord[]>(() =>
    toVaccineRecords(getScopedVaccinesForChild(selectedChildId, scopeKey, isAccountUser, profile))
  );

  const [vaccineFilter, setVaccineFilter] = useState<'All' | 'Completed' | 'Upcoming'>('All');
  const [showAddVaccine, setShowAddVaccine] = useState(false);
  const [customVaccineName, setCustomVaccineName] = useState('');
  const [customVaccineMilestone, setCustomVaccineMilestone] = useState('18 Months');
  const [customVaccineProtection, setCustomVaccineProtection] = useState('');

  // Form states
  const [loading, setLoading] = useState(false);
  const [success, setSuccess] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Sync with Firestore profile when profile or active child updates
  useEffect(() => {
    setVaccinations(toVaccineRecords(getScopedVaccinesForChild(selectedChildId, scopeKey, isAccountUser, profile)));

    if (!isAccountUser) {
      setParentName('Lashmi');
      const demo = selectedChildId === 2 ? CHILD_2_DEMO : CHILD_1_DEMO;
      setBabyName(demo.babyName);
      setBabyBirthDate(demo.babyBirthDate);
      setDietType(demo.dietType);
      setReligiousCultural(demo.religiousCultural);
      setOtherReligiousPreference(demo.otherReligiousPreference);
      setCustomRestrictions(demo.customRestrictions);
      setFoodsToAvoid(demo.foodsToAvoid);
      setOtherFoodsToAvoid(demo.otherFoodsToAvoid);
      setAllergiesIntolerances(demo.allergiesIntolerances);
      setOtherAllergyIntolerance(demo.otherAllergyIntolerance);
      setFeedingStyles(demo.feedingStyles);
      setAiInstructions(demo.aiInstructions);
      return;
    }

    if (profile) {
      if (profile.parentName || profile.name || profile.firstName) {
        const rawP = profile.parentName || profile.name || profile.firstName;
        setParentName(rawP);
      }
      const currentProfileChild = childProfiles.find(cp => cp.id === selectedChildId) || activeChild;
      const resolvedName = currentProfileChild?.name || (selectedChildId === 1 ? (profile.babyName || profile.childName || 'Child 1') : 'Child 2');
      const resolvedDob = currentProfileChild?.birthDate || (selectedChildId === 1 ? (profile.babyBirthDate || '') : '');
      setBabyName(resolvedName);
      setBabyBirthDate(resolvedDob);

      const childSlotKey = selectedChildId === 2 ? 'child2' : 'child1';
      const remoteDietary = (profile?.[childSlotKey] as any)?.dietaryConfig || null;
      let localDietary: Partial<ChildDietaryConfig> | null = null;
      try {
        const rawSaved = localStorage.getItem(`child_${scopeKey}_${selectedChildId}_dietary_config`);
        if (rawSaved) localDietary = JSON.parse(rawSaved);
      } catch {}

      const effectiveDietary = remoteDietary || localDietary || (selectedChildId === 1 ? profile : null);

      if (effectiveDietary) {
        if (effectiveDietary.aiInstructions && !effectiveDietary.aiInstructions.startsWith('Ashwath is a healthy, active toddler') && !effectiveDietary.aiInstructions.startsWith('Child 1 is a healthy, active toddler')) {
          setAiInstructions(effectiveDietary.aiInstructions);
        } else {
          setAiInstructions(`${resolvedName} enjoys nutritious home-cooked meals and age-appropriate routines. Please keep all advice gentle, actionable, and tailored to their developmental stage.`);
        }
        setDietType(effectiveDietary.dietType || 'Vegetarian');
        setReligiousCultural(Array.isArray(effectiveDietary.religiousCultural) ? effectiveDietary.religiousCultural : ['No specific restrictions']);
        setOtherReligiousPreference(effectiveDietary.otherReligiousPreference || '');
        setCustomRestrictions(effectiveDietary.customRestrictions || '');
        setFoodsToAvoid(Array.isArray(effectiveDietary.foodsToAvoid) ? effectiveDietary.foodsToAvoid : []);
        setOtherFoodsToAvoid(effectiveDietary.otherFoodsToAvoid || '');
        setAllergiesIntolerances(Array.isArray(effectiveDietary.allergiesIntolerances) ? effectiveDietary.allergiesIntolerances : []);
        setOtherAllergyIntolerance(effectiveDietary.otherAllergyIntolerance || '');
        setFeedingStyles(Array.isArray(effectiveDietary.feedingStyles) ? effectiveDietary.feedingStyles : ['Baby-led weaning (BLW)', 'Finger foods']);
      } else {
        setAiInstructions(`${resolvedName} enjoys nutritious home-cooked meals and age-appropriate routines. Please keep all advice gentle, actionable, and tailored to their developmental stage.`);
        setDietType('Vegetarian');
        setReligiousCultural(['No specific restrictions']);
        setOtherReligiousPreference('');
        setCustomRestrictions('');
        setFoodsToAvoid([]);
        setOtherFoodsToAvoid('');
        setAllergiesIntolerances([]);
        setOtherAllergyIntolerance('');
        setFeedingStyles(['Baby-led weaning (BLW)', 'Finger foods']);
      }
    }
  }, [profile, isAccountUser, selectedChildId, scopeKey]);

  // Listen for local changes from Dedicated Vaccine Tracker
  useEffect(() => {
    const handleVaccinesSync = (evt?: Event) => {
      const detail = (evt as CustomEvent<{ childId?: 1 | 2; scopeKey?: string }>)?.detail;
      if (detail && (detail.childId !== selectedChildId || detail.scopeKey !== scopeKey)) return;
      setVaccinations(toVaccineRecords(getScopedVaccinesForChild(selectedChildId, scopeKey, isAccountUser, profile)));
    };
    window.addEventListener('storage', handleVaccinesSync);
    window.addEventListener('vaccinesUpdated', handleVaccinesSync);
    return () => {
      window.removeEventListener('storage', handleVaccinesSync);
      window.removeEventListener('vaccinesUpdated', handleVaccinesSync);
    };
  }, [selectedChildId, scopeKey, isAccountUser, profile]);

  // Handle switching child profile for dietary preferences
  const handleSwitchChild = (targetId: 1 | 2) => {
    playSound('pop');
    
    // 1. Cache current selections for current child (personal accounts only)
    if (isAccountUser) {
      const currentConfig: ChildDietaryConfig = {
        babyName,
        babyBirthDate,
        dietType,
        religiousCultural,
        otherReligiousPreference,
        customRestrictions,
        foodsToAvoid,
        otherFoodsToAvoid,
        allergiesIntolerances,
        otherAllergyIntolerance,
        feedingStyles,
        aiInstructions,
      };
      try {
        localStorage.setItem(`child_${scopeKey}_${selectedChildId}_dietary_config`, JSON.stringify(currentConfig));
      } catch {}
    }

    // 2. Switch to target child and load distinct config
    setSelectedChildId(targetId);
    switchActiveChild(targetId);
    setVaccinations(toVaccineRecords(getScopedVaccinesForChild(targetId, scopeKey, isAccountUser, profile)));

    const matchedProfile = childProfiles.find(cp => cp.id === targetId);
    const targetSlotKey = targetId === 2 ? 'child2' : 'child1';
    const remoteDietary = isAccountUser ? ((profile?.[targetSlotKey] as any)?.dietaryConfig || null) : null;
    const legacyRootFallback = targetId === 1 ? profile : null;

    let targetConfig: ChildDietaryConfig = isAccountUser
      ? {
          babyName: matchedProfile?.name || (targetId === 1 ? 'Child 1' : 'Child 2'),
          babyBirthDate: matchedProfile?.birthDate || '',
          dietType: remoteDietary?.dietType || legacyRootFallback?.dietType || 'Vegetarian',
          religiousCultural: remoteDietary?.religiousCultural || legacyRootFallback?.religiousCultural || ['No specific restrictions'],
          otherReligiousPreference: remoteDietary?.otherReligiousPreference ?? legacyRootFallback?.otherReligiousPreference ?? '',
          customRestrictions: remoteDietary?.customRestrictions ?? legacyRootFallback?.customRestrictions ?? '',
          foodsToAvoid: remoteDietary?.foodsToAvoid || legacyRootFallback?.foodsToAvoid || [],
          otherFoodsToAvoid: remoteDietary?.otherFoodsToAvoid ?? legacyRootFallback?.otherFoodsToAvoid ?? '',
          allergiesIntolerances: remoteDietary?.allergiesIntolerances || legacyRootFallback?.allergiesIntolerances || [],
          otherAllergyIntolerance: remoteDietary?.otherAllergyIntolerance ?? legacyRootFallback?.otherAllergyIntolerance ?? '',
          feedingStyles: remoteDietary?.feedingStyles || legacyRootFallback?.feedingStyles || ['Baby-led weaning (BLW)', 'Finger foods'],
          aiInstructions: remoteDietary?.aiInstructions || `${matchedProfile?.name || 'Child'} enjoys nutritious home-cooked meals and age-appropriate routines. Please keep all advice gentle, actionable, and tailored to their developmental stage.`,
        }
      : (targetId === 1 ? { ...CHILD_1_DEMO } : { ...CHILD_2_DEMO });

    if (isAccountUser && !remoteDietary) {
      try {
        const saved = localStorage.getItem(`child_${scopeKey}_${targetId}_dietary_config`);
        if (saved) {
          targetConfig = { ...targetConfig, ...JSON.parse(saved) };
        }
      } catch {}

      if (matchedProfile) {
        if (matchedProfile.name) targetConfig.babyName = matchedProfile.name;
        if (matchedProfile.birthDate) targetConfig.babyBirthDate = matchedProfile.birthDate;
      }
    }

    setBabyName(targetConfig.babyName);
    setBabyBirthDate(targetConfig.babyBirthDate);
    setDietType(targetConfig.dietType);
    setReligiousCultural(targetConfig.religiousCultural);
    setOtherReligiousPreference(targetConfig.otherReligiousPreference);
    setCustomRestrictions(targetConfig.customRestrictions);
    setFoodsToAvoid(targetConfig.foodsToAvoid);
    setOtherFoodsToAvoid(targetConfig.otherFoodsToAvoid);
    setAllergiesIntolerances(targetConfig.allergiesIntolerances);
    setOtherAllergyIntolerance(targetConfig.otherAllergyIntolerance);
    setFeedingStyles(targetConfig.feedingStyles);
    setAiInstructions(targetConfig.aiInstructions);

    setSuccess(`Loaded ${targetConfig.babyName}'s personalized dietary profile!`);
    setTimeout(() => setSuccess(null), 2500);
  };

  // Toggle Religious / Cultural
  const toggleReligiousCultural = (item: string) => {
    if (guardGuestDietaryEdit('Religious & Cultural Dietary Customs')) return;
    playSound('pop');
    setReligiousCultural(prev => {
      if (item === 'No specific restrictions') {
        return prev.includes(item) ? [] : ['No specific restrictions'];
      }
      const withoutNoRestrictions = prev.filter(r => r !== 'No specific restrictions');
      if (withoutNoRestrictions.includes(item)) {
        const next = withoutNoRestrictions.filter(r => r !== item);
        return next.length === 0 ? ['No specific restrictions'] : next;
      } else {
        return [...withoutNoRestrictions, item];
      }
    });
  };

  // Toggle Foods to Avoid
  const toggleFoodToAvoid = (item: string) => {
    if (guardGuestDietaryEdit('Foods & Ingredients to Avoid')) return;
    playSound('pop');
    setFoodsToAvoid(prev => 
      prev.includes(item) ? prev.filter(f => f !== item) : [...prev, item]
    );
  };

  // Toggle Allergies / Intolerances
  const toggleAllergyIntolerance = (item: string) => {
    if (guardGuestDietaryEdit('Allergies & Intolerances')) return;
    playSound('pop');
    setAllergiesIntolerances(prev => 
      prev.includes(item) ? prev.filter(a => a !== item) : [...prev, item]
    );
  };

  // Toggle Feeding Style
  const toggleFeedingStyle = (item: string) => {
    if (guardGuestDietaryEdit('Feeding Style')) return;
    playSound('pop');
    setFeedingStyles(prev => 
      prev.includes(item) ? prev.filter(s => s !== item) : [...prev, item]
    );
  };

  // Vaccine status toggle
  const toggleVaccineStatus = (id: string) => {
    if (guardGuestDietaryEdit('Immunization Records')) return;
    playSound('pop');
    setVaccinations(prev => prev.map(v => {
      if (v.id === id) {
        const nextStatus = v.status === 'Completed' ? 'Upcoming' : 'Completed';
        return {
          ...v,
          status: nextStatus,
          dateAdministered: nextStatus === 'Completed' ? (v.dateAdministered || 'Administered') : ''
        };
      }
      return v;
    }));
  };

  const handleVaccineDateChange = (id: string, newDate: string) => {
    if (guardGuestDietaryEdit('Immunization Records')) return;
    setVaccinations(prev => prev.map(v => v.id === id ? { ...v, dateAdministered: newDate } : v));
  };

  const handleAddCustomVaccine = (e: React.FormEvent) => {
    e.preventDefault();
    if (guardGuestDietaryEdit('Immunization Records')) return;
    if (!customVaccineName.trim()) return;
    playSound('glass');
    const newRecord: VaccineRecord = {
      id: `v-custom-${Date.now()}`,
      ageMilestone: customVaccineMilestone || 'Custom',
      vaccineName: customVaccineName.trim(),
      diseaseProtected: customVaccineProtection.trim() || 'Pediatric protection',
      status: 'Upcoming',
      doseNumber: 'Custom Dose',
      isCustom: true
    };
    setVaccinations(prev => [...prev, newRecord]);
    setCustomVaccineName('');
    setCustomVaccineProtection('');
    setShowAddVaccine(false);
  };

  const deleteVaccineRecord = (_id: string) => {
    void trackFeatureAction('Vaccine Tracker', 'Delete Vaccine Record Clicked (Visibility Only)', 'vaccine');
  };

  // Save baby profile to Firestore and LocalStorage, then redirect to Home AI Assistant
  const handleSaveAll = async () => {
    if (guardGuestDietaryEdit('Dietary Preferences & Baby Profile')) return;
    setLoading(true);
    setError(null);
    setSuccess(null);

    // Validate required fields: Parent Name, Baby Name, and DOB
    if (!parentName.trim()) {
      setError("Parent Name is required. Please enter parent's name.");
      setLoading(false);
      return;
    }
    if (!babyName.trim()) {
      setError("Baby Name is required. Please enter baby's name.");
      setLoading(false);
      return;
    }
    if (!babyBirthDate) {
      setError("Date of Birth (DOB) is required. Please select your baby's birth date.");
      setLoading(false);
      return;
    }

    const calculatedAgeString = calculatedAge || '14 Months';

    try {
      // Local storage fallbacks & persistence
      localStorage.setItem('parent_name', parentName.trim());
      localStorage.setItem('baby_name', babyName.trim());
      localStorage.setItem('child_name', babyName.trim());
      localStorage.setItem('toddler_name', babyName.trim());
      localStorage.setItem('baby_age', calculatedAgeString);
      localStorage.setItem('child_age', calculatedAgeString);
      localStorage.setItem('toddler_age', calculatedAgeString);
      localStorage.setItem('baby_birthdate', babyBirthDate);
      localStorage.setItem('baby_birth_date', babyBirthDate);
      localStorage.setItem(`child_${selectedChildId}_name`, babyName.trim());
      localStorage.setItem(`child_${selectedChildId}_dob`, babyBirthDate);
      localStorage.setItem('baby_ai_instructions', aiInstructions.trim());

      // Save active child config into dedicated child slot
      const currentConfig: ChildDietaryConfig = {
        babyName: babyName.trim(),
        babyBirthDate,
        dietType,
        religiousCultural,
        otherReligiousPreference: otherReligiousPreference.trim(),
        customRestrictions: customRestrictions.trim(),
        foodsToAvoid,
        otherFoodsToAvoid: otherFoodsToAvoid.trim(),
        allergiesIntolerances,
        otherAllergyIntolerance: otherAllergyIntolerance.trim(),
        feedingStyles,
        aiInstructions: aiInstructions.trim(),
      };
      try {
        localStorage.setItem(`child_${scopeKey}_${selectedChildId}_dietary_config`, JSON.stringify(currentConfig));
      } catch {}

      const combinedAllergies = [
        ...allergiesIntolerances,
        ...(otherAllergyIntolerance.trim() ? [otherAllergyIntolerance.trim()] : [])
      ];

      if (selectedChildId === 1) {
        localStorage.setItem('baby_diet_type', dietType);
        localStorage.setItem('baby_religious_cultural', JSON.stringify(religiousCultural));
        localStorage.setItem('baby_other_religious_preference', otherReligiousPreference.trim());
        localStorage.setItem('baby_custom_restrictions', customRestrictions.trim());
        localStorage.setItem('baby_foods_to_avoid', JSON.stringify(foodsToAvoid));
        localStorage.setItem('baby_other_foods_to_avoid', otherFoodsToAvoid.trim());
        localStorage.setItem('baby_allergies_intolerances', JSON.stringify(allergiesIntolerances));
        localStorage.setItem('baby_other_allergy_intolerance', otherAllergyIntolerance.trim());
        localStorage.setItem('baby_feeding_styles', JSON.stringify(feedingStyles));
        localStorage.setItem('baby_allergies', JSON.stringify(combinedAllergies));
        localStorage.setItem('baby_dietary_preferences', JSON.stringify([dietType, ...religiousCultural, ...feedingStyles]));
        localStorage.setItem('baby_vaccinations', JSON.stringify(vaccinations));
        localStorage.setItem('baby_vaccinations_v2', JSON.stringify(vaccinations));
        localStorage.setItem('baby_vaccinations_v3', JSON.stringify(vaccinations));
        localStorage.setItem('comprehensive_baby_vaccines_v2', JSON.stringify(vaccinations));
      }

      const childKey = `child_${selectedChildId}`;
      localStorage.setItem(getVaccineStorageKey(scopeKey, selectedChildId), JSON.stringify(vaccinations));
      window.dispatchEvent(new CustomEvent('vaccinesUpdated', { detail: { childId: selectedChildId, scopeKey } }));

      localStorage.setItem('needs_profile_setup', 'false');
      localStorage.setItem('profile_completed', 'true');

      if (user && db) {
        try {
          const userRef = doc(db, 'users', user.uid);
          const childSlotKey = selectedChildId === 2 ? 'child2' : 'child1';
          const existingSlot = (selectedChildId === 2 ? profile?.child2 : profile?.child1) || {};
          const updatePayload: Record<string, any> = {
            parentName: parentName.trim(),
            babyName: babyName.trim(),
            childName: babyName.trim(),
            toddlerName: babyName.trim(),
            babyAge: calculatedAgeString,
            childAge: calculatedAgeString,
            toddlerAge: calculatedAgeString,
            babyBirthDate: babyBirthDate,
            activeChildIndex: selectedChildId,
            [childSlotKey]: {
              ...existingSlot,
              name: babyName.trim(),
              birthDate: babyBirthDate,
              dietaryConfig: currentConfig,
            },
            [`vaccinationsByChild.${childKey}`]: vaccinations,
            vaccinationsVersion: 'v2',
            needsProfileSetup: false,
            profileCompleted: true,
            updatedAt: serverTimestamp(),
          };

          if (selectedChildId === 1) {
            updatePayload.aiInstructions = aiInstructions.trim();
            updatePayload.dietType = dietType;
            updatePayload.religiousCultural = religiousCultural;
            updatePayload.otherReligiousPreference = otherReligiousPreference.trim();
            updatePayload.customRestrictions = customRestrictions.trim();
            updatePayload.foodsToAvoid = foodsToAvoid;
            updatePayload.otherFoodsToAvoid = otherFoodsToAvoid.trim();
            updatePayload.allergiesIntolerances = allergiesIntolerances;
            updatePayload.otherAllergyIntolerance = otherAllergyIntolerance.trim();
            updatePayload.feedingStyles = feedingStyles;
            updatePayload.allergies = combinedAllergies;
            updatePayload.dietaryPreferences = [dietType, ...religiousCultural, ...feedingStyles];
            updatePayload.vaccinations = vaccinations;
          }

          await updateDoc(userRef, updatePayload);
          window.dispatchEvent(new CustomEvent('activeChildChanged', { detail: { index: selectedChildId } }));
          window.dispatchEvent(new Event('storage'));
          await refreshProfile();
        } catch (dbErr: any) {
          if (dbErr?.code === 'permission-denied') {
            handleFirestoreError(dbErr, 'update', `users/${user.uid}`);
          }
          console.warn("Firestore update notice:", dbErr);
        }
      } else {
        window.dispatchEvent(new CustomEvent('activeChildChanged', { detail: { index: selectedChildId } }));
        window.dispatchEvent(new Event('storage'));
      }

      playSound('glass');
      setSuccess(`${babyName.trim()}'s dietary preferences & health settings saved! Redirecting to Home AI Assistant...`);
      triggerToast(`${babyName.trim()}'s dietary preferences & health settings saved!`, 'success', 'Dietary Preferences Saved');

      // Scroll window to top
      window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
      document.documentElement.scrollTop = 0;
      document.body.scrollTop = 0;
      
      // Navigate directly to AI Assistant Page
      setTimeout(() => {
        window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
        document.documentElement.scrollTop = 0;
        document.body.scrollTop = 0;
        navigate('/?tab=ai');
        window.dispatchEvent(new CustomEvent('nav-tab-refresh', { detail: { tab: 'ai' } }));
      }, 400);
    } catch (err: any) {
      setError(err.message || "Failed to save baby profile");
      triggerToast(err.message || "Failed to save dietary preferences", 'error', 'Save Failed');
      setLoading(false);
    }
  };

  const filteredVaccines = vaccinations.filter(v => {
    if (vaccineFilter === 'Completed') return v.status === 'Completed';
    if (vaccineFilter === 'Upcoming') return v.status !== 'Completed';
    return true;
  });

  const completedCount = vaccinations.filter(v => v.status === 'Completed').length;

  return (
    <div className="space-y-8 text-left">
      
      {/* Child Profile Selector at Beginning of Dietary Preferences Settings */}
      <div className="flex justify-center max-w-2xl mx-auto pt-2">
        <ChildProfileSelector
          selectedChildId={selectedChildId}
          onSelectChild={(id) => handleSwitchChild(id)}
          sectionContextName="Dietary Preferences"
        />
      </div>

      {/* Header Banner */}
      <div className="p-6 sm:p-8 rounded-3xl bg-gradient-to-r from-orange-950/40 via-amber-950/25 to-[#0e1626] border border-orange-400/30 shadow-2xl space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="flex items-center gap-4 min-w-0">
            <div className="w-14 h-14 rounded-2xl bg-orange-500/20 border border-orange-400/30 flex items-center justify-center text-orange-400 shrink-0 shadow-lg shadow-orange-500/10">
              <Baby className="w-8 h-8" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="text-[10px] font-black uppercase tracking-widest px-2.5 py-0.5 rounded-full bg-orange-500/20 text-orange-300 border border-orange-500/30">
                  PEDIATRIC HEALTH & NUTRITION RECORD
                </span>
              </div>
              <h1 className="text-2xl sm:text-3xl font-black text-white mt-1 text-balance">
                Dietary Preferences &amp; Child Health
              </h1>
            </div>
          </div>

          <button
            onClick={handleSaveAll}
            disabled={loading}
            className="inline-flex items-center justify-center gap-2 px-8 py-3.5 rounded-2xl bg-orange-400 hover:bg-orange-300 text-slate-950 font-black text-sm sm:text-base shadow-xl shadow-orange-500/25 active:scale-95 transition-all cursor-pointer shrink-0 disabled:opacity-50"
          >
            {loading ? <Loader2 className="w-5 h-5 animate-spin" /> : <Save className="w-5 h-5" />}
            <span>Save Baby Profile</span>
          </button>
        </div>

        <p className="text-xs sm:text-sm text-slate-300 pt-1 border-t border-white/10 font-normal leading-relaxed text-balance">
          Configure your child’s name, age, allergen sensitivities, dietary rules, and immunization history to personalize all AI food scans and pediatric advice.
        </p>
      </div>

      {/* Guest Read-Only Demo Banner */}
      {isGuestAccount && (
        <div className="p-4 sm:p-5 rounded-3xl bg-gradient-to-r from-indigo-950/80 via-[#0f172a] to-emerald-950/60 border border-indigo-400/35 shadow-xl flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start sm:items-center gap-3.5 min-w-0">
            <div className="p-2.5 rounded-2xl bg-indigo-500/20 border border-indigo-400/40 shrink-0">
              <Lock className="w-5 h-5 text-indigo-300" />
            </div>
            <div className="min-w-0 space-y-0.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-black uppercase tracking-wider text-emerald-300">
                  Guest Account (Read-Only Demo)
                </span>
                <span className="text-[11px] font-mono text-indigo-200 bg-white/10 px-2 py-0.5 rounded-md">
                  Lashmi · Ashwath &amp; Ananya
                </span>
              </div>
              <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
                Switch freely between <strong className="text-white">Ashwath</strong> and <strong className="text-white">Ananya</strong> to preview their settings. Editing is locked in Guest mode—create a personal account to customize dietary preferences.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => triggerGuestAccountLockModal('Dietary Preferences')}
            className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-indigo-500 to-purple-600 hover:from-indigo-400 hover:to-purple-500 text-white font-black text-xs whitespace-nowrap shrink-0 shadow-lg shadow-indigo-500/25 cursor-pointer transition-all active:scale-95"
          >
            Create New Account
          </button>
        </div>
      )}

      {/* Quick Section Jump Navigation: Mobile & Tablet Dropdown (< lg) */}
      <div className="lg:hidden p-3 rounded-2xl bg-[#0c1424]/90 border border-white/10 shadow-lg flex items-center gap-3">
        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 shrink-0">Jump to:</span>
        <select
          aria-label="Jump to dietary preferences section"
          defaultValue=""
          onChange={(e) => {
            const targetId = e.target.value;
            if (!targetId) return;
            playSound('click');
            document.getElementById(targetId)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
            e.target.value = '';
          }}
          className="flex-1 min-w-0 min-h-[42px] bg-[#0b1329] border border-white/15 rounded-xl px-3.5 py-2 text-xs sm:text-sm font-bold text-white focus:outline-none focus:border-emerald-400 cursor-pointer"
        >
          <option value="" disabled className="bg-slate-900 text-slate-400">Select Section...</option>
          <option value="section-diet-type" className="bg-slate-900 text-white">🥗 Diet Type</option>
          <option value="section-religious-cultural" className="bg-slate-900 text-white">🛕 Religious & Cultural</option>
          <option value="section-foods-to-avoid" className="bg-slate-900 text-white">🚫 Foods to Avoid</option>
          <option value="section-allergies" className="bg-slate-900 text-white">⚠️ Allergies</option>
          <option value="section-feeding-style" className="bg-slate-900 text-white">👶 Feeding Style</option>
          <option value="section-ai-instructions" className="bg-slate-900 text-white">🤖 AI Notes</option>
          <option value="section-trackers" className="bg-slate-900 text-white">💉 Trackers</option>
        </select>
      </div>

      {/* Quick Section Jump Navigation: Desktop (>= lg) */}
      <div className="hidden lg:flex lg:flex-wrap items-center gap-2 p-3 rounded-2xl bg-[#0c1424]/90 border border-white/10 shadow-lg">
        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 px-1">Jump to section:</span>
        <button
          type="button"
          onClick={() => {
            playSound('click');
            document.getElementById('section-diet-type')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }}
          className="text-xs font-semibold px-3 py-1.5 rounded-xl bg-white/5 hover:bg-emerald-500/20 text-slate-200 hover:text-emerald-300 border border-white/10 transition-all flex items-center gap-1.5 cursor-pointer"
        >
          <Utensils className="w-3.5 h-3.5 text-emerald-400" />
          <span>Diet Type</span>
        </button>
        <button
          type="button"
          onClick={() => {
            playSound('click');
            document.getElementById('section-religious-cultural')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }}
          className="text-xs font-semibold px-3 py-1.5 rounded-xl bg-white/5 hover:bg-cyan-500/20 text-slate-200 hover:text-cyan-300 border border-white/10 transition-all flex items-center gap-1.5 cursor-pointer"
        >
          <span>🛕 Religious</span>
        </button>
        <button
          type="button"
          onClick={() => {
            playSound('click');
            document.getElementById('section-foods-to-avoid')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }}
          className="text-xs font-semibold px-3 py-1.5 rounded-xl bg-white/5 hover:bg-rose-500/20 text-slate-200 hover:text-rose-300 border border-white/10 transition-all flex items-center gap-1.5 cursor-pointer"
        >
          <span>🚫 Foods to Avoid</span>
        </button>
        <button
          type="button"
          onClick={() => {
            playSound('click');
            document.getElementById('section-allergies')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }}
          className="text-xs font-semibold px-3 py-1.5 rounded-xl bg-white/5 hover:bg-amber-500/20 text-slate-200 hover:text-amber-300 border border-white/10 transition-all flex items-center gap-1.5 cursor-pointer"
        >
          <span>⚠️ Allergies</span>
        </button>
        <button
          type="button"
          onClick={() => {
            playSound('click');
            document.getElementById('section-feeding-style')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }}
          className="text-xs font-semibold px-3 py-1.5 rounded-xl bg-white/5 hover:bg-purple-500/20 text-slate-200 hover:text-purple-300 border border-white/10 transition-all flex items-center gap-1.5 cursor-pointer"
        >
          <span>👶 Feeding Style</span>
        </button>
        <button
          type="button"
          onClick={() => {
            playSound('click');
            document.getElementById('section-ai-instructions')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }}
          className="text-xs font-semibold px-3 py-1.5 rounded-xl bg-white/5 hover:bg-indigo-500/20 text-slate-200 hover:text-indigo-300 border border-white/10 transition-all flex items-center gap-1.5 cursor-pointer"
        >
          <Bot className="w-3.5 h-3.5 text-indigo-400" />
          <span>AI Notes</span>
        </button>
        <button
          type="button"
          onClick={() => {
            playSound('click');
            document.getElementById('section-trackers')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }}
          className="text-xs font-semibold px-3 py-1.5 rounded-xl bg-white/5 hover:bg-cyan-500/20 text-slate-200 hover:text-cyan-300 border border-white/10 transition-all flex items-center gap-1.5 cursor-pointer"
        >
          <Syringe className="w-3.5 h-3.5 text-cyan-300" />
          <span>Trackers</span>
        </button>
      </div>

      {/* Notifications */}
      {success && (
        <div className="p-4 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-sm font-semibold flex items-center gap-3">
          <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
          <span>{success}</span>
        </div>
      )}

      {error && (
        <div className="p-4 rounded-2xl bg-rose-500/15 border border-rose-500/30 text-rose-300 text-sm font-semibold flex items-center gap-3">
          <AlertCircle className="w-5 h-5 text-rose-400 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* 1. Core Diet Type Section */}
      <div id="section-diet-type" className="p-6 sm:p-8 rounded-3xl bg-[#111c30]/90 border border-emerald-500/30 shadow-xl space-y-6 text-left">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-white/10">
          <div className="flex items-center gap-4 text-emerald-400">
            <div className="w-14 h-14 rounded-2xl bg-emerald-500/20 border border-emerald-400/30 flex items-center justify-center text-emerald-300 shrink-0 shadow-md">
              <Utensils className="w-7 h-7" />
            </div>
            <div>
              <h2 className="text-2xl sm:text-3xl lg:text-4xl font-black text-white tracking-tight">1. Core Diet Type</h2>
              <p className="text-xs sm:text-sm text-slate-300 mt-1">
                Select your toddler’s primary nutritional framework.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-xs font-bold text-emerald-300 bg-emerald-500/15 px-3 py-1 rounded-full border border-emerald-500/30">
              Current: {dietType}
            </span>
            <span className="text-[10px] font-black uppercase tracking-widest px-2.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
              Single Choice
            </span>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          {DIET_TYPES.map(type => {
            const isSelected = dietType === type;
            return (
              <button
                key={type}
                type="button"
                onClick={() => {
                  if (guardGuestDietaryEdit('Core Diet Type')) return;
                  playSound('pop');
                  setDietType(type);
                }}
                className={`p-5 rounded-2xl text-left border transition-all flex items-start justify-between gap-3 cursor-pointer ${
                  isSelected
                    ? 'bg-emerald-500/20 border-emerald-400 text-white shadow-lg shadow-emerald-500/15 ring-2 ring-emerald-500/30'
                    : 'bg-[#16223a] border-white/10 text-slate-300 hover:border-white/25 hover:text-white'
                }`}
              >
                <div>
                  <span className="text-base font-black block text-white">{type}</span>
                  <span className="text-xs text-slate-400 mt-1.5 block leading-relaxed">
                    {type === 'Vegetarian' && 'Plant-based with dairy, zero meat or eggs'}
                    {type === 'Vegetarian + Eggs' && 'Plant-based & dairy plus eggs (eggetarian)'}
                    {type === 'Non-Vegetarian' && 'Poultry, meat, fish, and eggs included'}
                  </span>
                </div>
                <div className={`w-5 h-5 rounded-full border flex items-center justify-center shrink-0 mt-0.5 transition-all ${
                  isSelected
                    ? 'border-emerald-400 bg-emerald-400 text-slate-950'
                    : 'border-white/30 bg-transparent'
                }`}>
                  {isSelected && <div className="w-2 h-2 rounded-full bg-slate-950" />}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* 2. Religious & Cultural Preferences Section */}
      {/* 2. Religious / Cultural Dietary Restrictions Section */}
      <div id="section-religious-cultural" className="p-6 sm:p-8 rounded-3xl bg-[#111c30]/90 border border-cyan-500/30 shadow-xl space-y-6 text-left">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-white/10">
          <div className="flex items-center gap-4 text-cyan-400">
            <div className="w-14 h-14 rounded-2xl bg-cyan-500/20 border border-cyan-400/30 flex items-center justify-center text-cyan-300 text-2xl shrink-0 shadow-md">
              🛕
            </div>
            <div>
              <h2 className="text-2xl sm:text-3xl lg:text-4xl font-black text-white tracking-tight">2. Religious &amp; Cultural Dietary Customs</h2>
              <p className="text-xs sm:text-sm text-slate-300 mt-1">
                Apply community culinary traditions, spiritual food codes, or faith-based dietary guidelines.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-xs font-bold text-cyan-300 bg-cyan-500/15 px-3 py-1 rounded-full border border-cyan-500/30">
              {religiousCultural.length} selected
            </span>
            <span className="text-[10px] font-black uppercase tracking-widest px-2.5 py-0.5 rounded-full bg-cyan-500/20 text-cyan-300 border border-cyan-500/30">
              Multi-Select
            </span>
          </div>
        </div>

        {/* Options grid */}
        <div className="space-y-2">
          <label className="text-xs font-bold text-slate-300 uppercase tracking-wider block">
            Select standard religious preferences
          </label>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {RELIGIOUS_CULTURAL_OPTIONS.map(opt => {
              const isSelected = religiousCultural.includes(opt);
              return (
                <button
                  key={opt}
                  type="button"
                  onClick={() => toggleReligiousCultural(opt)}
                  className={`p-3.5 rounded-xl text-xs font-bold border transition-all flex items-center justify-between gap-2 cursor-pointer ${
                    isSelected
                      ? 'bg-cyan-500/20 border-cyan-400 text-cyan-200 shadow-md shadow-cyan-500/10'
                      : 'bg-[#16223a] border-white/10 text-slate-300 hover:border-white/25 hover:text-white'
                  }`}
                >
                  <span className="font-extrabold">{opt}</span>
                  <div className={`w-4 h-4 rounded-md border flex items-center justify-center shrink-0 transition-all ${
                    isSelected
                      ? 'bg-cyan-400 border-cyan-400 text-slate-950'
                      : 'border-white/30 bg-transparent'
                  }`}>
                    {isSelected && <Check className="w-3 h-3 stroke-[3]" />}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Custom text inputs */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-white/5">
          <div className="space-y-1.5">
            <label className="text-xs font-bold text-slate-300 uppercase tracking-wider block">
              Other religious preference <span className="text-slate-500 text-[10px] normal-case">(Press Enter for line break)</span>
            </label>
            <textarea
              rows={2}
              readOnly={isGuestAccount}
              value={otherReligiousPreference}
              onClick={() => {
                if (isGuestAccount) triggerGuestAccountLockModal('Religious & Cultural Dietary Customs');
              }}
              onChange={(e) => {
                if (guardGuestDietaryEdit('Religious & Cultural Dietary Customs')) return;
                setOtherReligiousPreference(e.target.value);
              }}
              onKeyDown={(e) => {
                if (isGuestAccount && e.key !== 'Tab') {
                  e.preventDefault();
                  e.stopPropagation();
                  triggerGuestAccountLockModal('Religious & Cultural Dietary Customs');
                  return;
                }
                if (e.key === 'Enter') {
                  e.stopPropagation();
                }
              }}
              placeholder="e.g. Buddhist, Hindu fasting customs, Jain dietary rules...&#10;Press Enter for new line"
              className="w-full bg-[#16223a] border border-white/15 rounded-xl p-3 text-xs sm:text-sm text-white focus:outline-none focus:border-cyan-400 focus:ring-2 focus:ring-cyan-500/10 placeholder:text-slate-500 font-medium resize-y"
            />
          </div>
          <div className="space-y-1.5">
            <label className="text-xs font-bold text-slate-300 uppercase tracking-wider block">
              Custom restrictions & traditions <span className="text-slate-500 text-[10px] normal-case">(Press Enter for line break)</span>
            </label>
            <textarea
              rows={2}
              readOnly={isGuestAccount}
              value={customRestrictions}
              onClick={() => {
                if (isGuestAccount) triggerGuestAccountLockModal('Custom Dietary Restrictions');
              }}
              onChange={(e) => {
                if (guardGuestDietaryEdit('Custom Dietary Restrictions')) return;
                setCustomRestrictions(e.target.value);
              }}
              onKeyDown={(e) => {
                if (isGuestAccount && e.key !== 'Tab') {
                  e.preventDefault();
                  e.stopPropagation();
                  triggerGuestAccountLockModal('Custom Dietary Restrictions');
                  return;
                }
                if (e.key === 'Enter') {
                  e.stopPropagation();
                }
              }}
              placeholder="e.g. No beef, seasonal fasting, special family traditions...&#10;Press Enter for new line"
              className="w-full bg-[#16223a] border border-white/15 rounded-xl p-3 text-xs sm:text-sm text-white focus:outline-none focus:border-cyan-400 focus:ring-2 focus:ring-cyan-500/10 placeholder:text-slate-500 font-medium resize-y"
            />
          </div>
        </div>
      </div>

      {/* 3. Foods to Avoid Section */}
      <div id="section-foods-to-avoid" className="p-6 sm:p-8 rounded-3xl bg-[#111c30]/90 border border-rose-500/30 shadow-xl space-y-6 text-left">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-white/10">
          <div className="flex items-center gap-4 text-rose-400">
            <div className="w-14 h-14 rounded-2xl bg-rose-500/20 border border-rose-400/30 flex items-center justify-center text-rose-300 text-2xl shrink-0 shadow-md">
              🚫
            </div>
            <div>
              <h2 className="text-2xl sm:text-3xl lg:text-4xl font-black text-white tracking-tight">3. Specific Foods &amp; Ingredients to Avoid</h2>
              <p className="text-xs sm:text-sm text-slate-300 mt-1">
                Ingredients your child should never receive in AI meal suggestions, recipes, or solid food guides.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-xs font-bold text-rose-300 bg-rose-500/15 px-3 py-1 rounded-full border border-rose-500/30">
              {foodsToAvoid.length} selected
            </span>
            <span className="text-[10px] font-black uppercase tracking-widest px-2.5 py-0.5 rounded-full bg-rose-500/20 text-rose-300 border border-rose-500/30">
              Multi-Select
            </span>
          </div>
        </div>

        {/* Options grid */}
        <div className="space-y-2">
          <label className="text-xs font-bold text-slate-300 uppercase tracking-wider block">
            Click to toggle ingredients to exclude
          </label>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            {FOODS_TO_AVOID_OPTIONS.map(opt => {
              const isSelected = foodsToAvoid.includes(opt);
              return (
                <button
                  key={opt}
                  type="button"
                  onClick={() => toggleFoodToAvoid(opt)}
                  className={`p-3.5 rounded-xl text-xs font-bold border transition-all flex items-center justify-between gap-2 cursor-pointer ${
                    isSelected
                      ? 'bg-rose-500/20 border-rose-400 text-rose-200 shadow-md shadow-rose-500/10'
                      : 'bg-[#16223a] border-white/10 text-slate-300 hover:border-white/25 hover:text-white'
                  }`}
                >
                  <span className="font-extrabold">{opt}</span>
                  <div className={`w-4 h-4 rounded-md border flex items-center justify-center shrink-0 transition-all ${
                    isSelected
                      ? 'bg-rose-400 border-rose-400 text-slate-950'
                      : 'border-white/30 bg-transparent'
                  }`}>
                    {isSelected && <Check className="w-3 h-3 stroke-[3]" />}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Custom text input */}
        <div className="space-y-1.5 pt-2 border-t border-white/5">
          <label className="text-xs font-bold text-slate-300 uppercase tracking-wider block">
            Other foods to avoid <span className="text-slate-500 text-[10px] normal-case">(Press Enter for line break)</span>
          </label>
          <textarea
            rows={2}
            readOnly={isGuestAccount}
            value={otherFoodsToAvoid}
            onClick={() => {
              if (isGuestAccount) triggerGuestAccountLockModal('Foods to Avoid');
            }}
            onChange={(e) => {
              if (guardGuestDietaryEdit('Foods to Avoid')) return;
              setOtherFoodsToAvoid(e.target.value);
            }}
            onKeyDown={(e) => {
              if (isGuestAccount && e.key !== 'Tab') {
                e.preventDefault();
                e.stopPropagation();
                triggerGuestAccountLockModal('Foods to Avoid');
                return;
              }
              if (e.key === 'Enter') {
                e.stopPropagation();
              }
            }}
            placeholder="e.g. Preservatives, refined sugar, high-sodium snacks, specific seeds...&#10;Press Enter for new line"
            className="w-full bg-[#16223a] border border-white/15 rounded-xl p-3 text-xs sm:text-sm text-white focus:outline-none focus:border-rose-400 focus:ring-2 focus:ring-rose-500/10 placeholder:text-slate-500 font-medium resize-y"
          />
        </div>
      </div>

      {/* 4. Allergies & Intolerances Section */}
      <div id="section-allergies" className="p-6 sm:p-8 rounded-3xl bg-[#111c30]/90 border border-amber-500/30 shadow-xl space-y-6 text-left">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-white/10">
          <div className="flex items-center gap-4 text-amber-400">
            <div className="w-14 h-14 rounded-2xl bg-amber-500/20 border border-amber-400/30 flex items-center justify-center text-amber-300 text-2xl shrink-0 shadow-md">
              ⚠️
            </div>
            <div>
              <h2 className="text-2xl sm:text-3xl lg:text-4xl font-black text-white tracking-tight">4. Allergies &amp; Intolerances</h2>
              <p className="text-xs sm:text-sm text-slate-300 mt-1">
                Critical allergies flagged across all FoodLens scans, AI recipes, and pediatrician consults.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-xs font-bold text-amber-300 bg-amber-500/15 px-3 py-1 rounded-full border border-amber-500/30">
              {allergiesIntolerances.length} flagged
            </span>
            <span className="text-[10px] font-black uppercase tracking-widest px-2.5 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/30">
              Crucial Safety
            </span>
          </div>
        </div>

        {/* Options grid */}
        <div className="space-y-2">
          <label className="text-xs font-bold text-slate-300 uppercase tracking-wider block">
            Common Allergen Flags
          </label>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            {ALLERGIES_INTOLERANCES_OPTIONS.map(opt => {
              const isSelected = allergiesIntolerances.includes(opt);
              return (
                <button
                  key={opt}
                  type="button"
                  onClick={() => toggleAllergyIntolerance(opt)}
                  className={`p-3.5 rounded-xl text-xs font-bold border transition-all flex items-center justify-between gap-2 cursor-pointer ${
                    isSelected
                      ? 'bg-amber-500/20 border-amber-400 text-amber-200 shadow-md shadow-amber-500/10'
                      : 'bg-[#16223a] border-white/10 text-slate-300 hover:border-white/25 hover:text-white'
                  }`}
                >
                  <span className="font-extrabold">⚠️ {opt}</span>
                  <div className={`w-4 h-4 rounded-md border flex items-center justify-center shrink-0 transition-all ${
                    isSelected
                      ? 'bg-amber-400 border-amber-400 text-slate-950'
                      : 'border-white/30 bg-transparent'
                  }`}>
                    {isSelected && <Check className="w-3 h-3 stroke-[3]" />}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Custom text input */}
        <div className="space-y-1.5 pt-2 border-t border-white/5">
          <label className="text-xs font-bold text-slate-300 uppercase tracking-wider block">
            Other allergy / intolerance <span className="text-slate-500 text-[10px] normal-case">(Press Enter for line break)</span>
          </label>
          <textarea
            rows={2}
            readOnly={isGuestAccount}
            value={otherAllergyIntolerance}
            onClick={() => {
              if (isGuestAccount) triggerGuestAccountLockModal('Allergies & Intolerances');
            }}
            onChange={(e) => {
              if (guardGuestDietaryEdit('Allergies & Intolerances')) return;
              setOtherAllergyIntolerance(e.target.value);
            }}
            onKeyDown={(e) => {
              if (isGuestAccount && e.key !== 'Tab') {
                e.preventDefault();
                e.stopPropagation();
                triggerGuestAccountLockModal('Allergies & Intolerances');
                return;
              }
              if (e.key === 'Enter') {
                e.stopPropagation();
              }
            }}
            placeholder="e.g. Mustard, kiwi, strawberry, sulfites, corn, specific seeds...&#10;Press Enter for new line"
            className="w-full bg-[#16223a] border border-white/15 rounded-xl p-3 text-xs sm:text-sm text-white focus:outline-none focus:border-amber-400 focus:ring-2 focus:ring-amber-500/10 placeholder:text-slate-500 font-medium resize-y"
          />
        </div>
      </div>

      {/* 5. Feeding Style Section */}
      <div id="section-feeding-style" className="p-6 sm:p-8 rounded-3xl bg-[#111c30]/90 border border-purple-500/30 shadow-xl space-y-6 text-left">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-white/10">
          <div className="flex items-center gap-4 text-purple-400">
            <div className="w-14 h-14 rounded-2xl bg-purple-500/20 border border-purple-400/30 flex items-center justify-center text-purple-300 text-2xl shrink-0 shadow-md">
              👶
            </div>
            <div>
              <h2 className="text-2xl sm:text-3xl lg:text-4xl font-black text-white tracking-tight">5. Feeding Style &amp; Weaning Methodology</h2>
              <p className="text-xs sm:text-sm text-slate-300 mt-1">
                How your child is introduced to solid foods and practices self-feeding independence.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-xs font-bold text-purple-300 bg-purple-500/15 px-3 py-1 rounded-full border border-purple-500/30">
              {feedingStyles.length} selected
            </span>
            <span className="text-[10px] font-black uppercase tracking-widest px-2.5 py-0.5 rounded-full bg-purple-500/20 text-purple-300 border border-purple-500/30">
              Multi-Select
            </span>
          </div>
        </div>

        <div className="space-y-2">
          <label className="text-xs font-bold text-slate-300 uppercase tracking-wider block">
            Choose all feeding methods you practice
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {FEEDING_STYLE_OPTIONS.map(opt => {
              const isSelected = feedingStyles.includes(opt);
              return (
                <button
                  key={opt}
                  type="button"
                  onClick={() => toggleFeedingStyle(opt)}
                  className={`p-4 rounded-xl text-xs font-bold border transition-all flex items-center justify-between gap-2 cursor-pointer ${
                    isSelected
                      ? 'bg-purple-500/20 border-purple-400 text-purple-200 shadow-md shadow-purple-500/10'
                      : 'bg-[#16223a] border-white/10 text-slate-300 hover:border-white/25 hover:text-white'
                  }`}
                >
                  <span className="text-xs sm:text-sm font-black">{opt}</span>
                  <div className={`w-4 h-4 rounded-md border flex items-center justify-center shrink-0 transition-all ${
                    isSelected
                      ? 'bg-purple-400 border-purple-400 text-slate-950'
                      : 'border-white/30 bg-transparent'
                  }`}>
                    {isSelected && <Check className="w-3 h-3 stroke-[3]" />}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Pediatric Immunization & Developmental Milestone Trackers (Unified Single Section) */}
      <div id="section-trackers" className="p-6 sm:p-8 rounded-3xl bg-gradient-to-br from-[#0c182c] via-[#0e1b33] to-[#0a1324] border border-cyan-400/30 shadow-2xl space-y-6 text-left">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6 pb-2">
          <div className="flex items-start sm:items-center gap-4">
            <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-cyan-500/20 to-emerald-500/20 border border-cyan-400/30 flex items-center justify-center text-cyan-300 shadow-lg shadow-cyan-500/10 shrink-0">
              <Syringe className="w-7 h-7 text-cyan-300" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-2xl sm:text-3xl font-black text-white tracking-tight">Pediatric Vaccine & Milestone Trackers</h2>
                <span className="px-3 py-1 rounded-full bg-emerald-500 text-slate-950 text-xs font-black uppercase tracking-wider shadow-sm">
                  100% Free · 42 Vaccines
                </span>
                <span className="px-3 py-1 rounded-full bg-cyan-500/20 text-cyan-300 border border-cyan-500/30 text-xs font-bold">
                  0 - 18 Years
                </span>
              </div>
              <p className="text-xs sm:text-sm text-slate-300 mt-2 max-w-3xl leading-relaxed">
                Complete childhood immunization schedule and developmental milestone records from birth to 18 years (IAP, FSSAI &amp; ICMR standards). Track clinic dates, batch numbers, first steps, speech leaps, emotional growth, and print official reports.
              </p>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-white/10">
          <button
            type="button"
            onClick={() => {
              playSound('glass');
              navigate('/?tab=vaccine');
            }}
            className="w-full px-6 py-4 rounded-2xl bg-gradient-to-r from-blue-600 to-cyan-600 hover:from-blue-500 hover:to-cyan-500 text-white font-black text-sm tracking-wide shadow-xl shadow-cyan-500/25 transition-all flex items-center justify-center gap-2.5 cursor-pointer transform hover:scale-[1.02] active:scale-95"
          >
            <Syringe className="w-4 h-4 text-cyan-200" />
            <span>Open Dedicated Vaccine Tracker</span>
            <ArrowRight className="w-4 h-4 ml-auto" />
          </button>

          <button
            type="button"
            onClick={() => {
              playSound('glass');
              navigate('/?tab=milestones');
            }}
            className="w-full px-6 py-4 rounded-2xl bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 text-slate-950 font-black text-sm tracking-wide shadow-xl shadow-emerald-500/25 transition-all flex items-center justify-center gap-2.5 cursor-pointer transform hover:scale-[1.02] active:scale-95"
          >
            <Award className="w-4 h-4 text-slate-950" />
            <span>Add / Update Milestone Tracker</span>
            <ArrowRight className="w-4 h-4 ml-auto" />
          </button>
        </div>
      </div>

      {/* Instructions for Tricky Toddler AI Assistant */}
      <div id="section-ai-instructions" className="p-6 sm:p-8 rounded-3xl bg-[#111c30]/90 border border-indigo-500/30 shadow-xl space-y-6 text-left">
        <div className="flex items-center gap-4 pb-4 border-b border-white/10 text-indigo-400">
          <div className="w-14 h-14 rounded-2xl bg-indigo-500/20 border border-indigo-400/30 flex items-center justify-center text-indigo-300 shrink-0 shadow-md">
            <Bot className="w-7 h-7" />
          </div>
          <div className="min-w-0 flex-1">
            <h2 className="text-xl sm:text-2xl md:text-3xl lg:text-4xl font-black text-white tracking-tight break-words">
              Instructions for Tricky Toddler AI Assistant
            </h2>
            <p className="text-xs sm:text-sm text-slate-300 mt-1">
              Custom prompt &amp; behavioral context saved directly for {babyName || 'your child'}'s pediatric profile.
            </p>
          </div>
        </div>

        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="text-xs font-bold text-slate-300 uppercase tracking-wider block">
              Custom Prompt for {babyName || 'Child'} Profile (AI Guidance Context)
            </label>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  if (guardGuestDietaryEdit('Custom AI Prompt Instructions')) return;
                  playSound('pop');
                  const defaultPromptForChild = isAccountUser
                    ? `${babyName || 'Our child'} enjoys nutritious home-cooked meals and age-appropriate routines. Please keep all advice gentle, actionable, and tailored to ${babyName || 'our child'}'s developmental stage.`
                    : (selectedChildId === 2 ? CHILD_2_DEMO.aiInstructions : ASHWATH_DEFAULT_PROMPT);
                  setAiInstructions(defaultPromptForChild);
                  localStorage.setItem('baby_ai_instructions', defaultPromptForChild);
                  setSuccess(`Loaded ${babyName || 'default'}'s complete default prompt!`);
                  setTimeout(() => setSuccess(null), 3000);
                }}
                className="text-xs font-bold text-indigo-300 hover:text-white bg-indigo-500/15 hover:bg-indigo-500/25 px-3 py-1.5 rounded-lg border border-indigo-500/30 transition-all cursor-pointer flex items-center gap-1.5 shadow-sm active:scale-95"
              >
                <Sparkles className="w-3.5 h-3.5 text-indigo-400" />
                <span>Reset to Default Prompt</span>
              </button>
            </div>
          </div>

          {/* Quick Prompt Modifier Chips */}
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-bold text-slate-400">Quick Prompt Additions:</span>
            {[
              { label: 'Low Salt & Zero Refined Sugar', text: ' Strict low salt and zero refined sugar in all meal advice.' },
              { label: 'Teething & Soothing Cues', text: ' Experiences teething discomfort and needs gentle soothing cues.' },
              { label: 'Vegetarian Home-Cooked Only', text: ' Strictly vegetarian, home-cooked Indian meals only.' },
              { label: 'Sensory Play Focus', text: ' Highly responsive to sensory play and outdoor exploration.' }
            ].map((chip, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => {
                  if (guardGuestDietaryEdit('Custom AI Prompt Instructions')) return;
                  playSound('click');
                  const newText = aiInstructions.includes(chip.text.trim()) 
                    ? aiInstructions 
                    : `${aiInstructions.trim()} ${chip.text}`.trim();
                  setAiInstructions(newText);
                  localStorage.setItem('baby_ai_instructions', newText);
                }}
                className="text-[11px] font-semibold px-2.5 py-1 rounded-lg bg-white/5 hover:bg-indigo-500/20 text-slate-300 hover:text-indigo-200 border border-white/10 transition-all cursor-pointer"
              >
                + {chip.label}
              </button>
            ))}
          </div>

          <textarea
            rows={5}
            readOnly={isGuestAccount}
            value={aiInstructions}
            onClick={() => {
              if (isGuestAccount) triggerGuestAccountLockModal('Custom AI Prompt Instructions');
            }}
            onChange={(e) => {
              if (guardGuestDietaryEdit('Custom AI Prompt Instructions')) return;
              setAiInstructions(e.target.value);
              localStorage.setItem('baby_ai_instructions', e.target.value);
            }}
            onKeyDown={(e) => {
              if (isGuestAccount && e.key !== 'Tab') {
                e.preventDefault();
                e.stopPropagation();
                triggerGuestAccountLockModal('Custom AI Prompt Instructions');
                return;
              }
              if (e.key === 'Enter') {
                e.stopPropagation();
              }
            }}
            placeholder={`Enter custom prompt instructions for ${babyName || 'your child'}...`}
            className="w-full bg-[#16223a] border border-indigo-500/40 rounded-xl p-4 text-white text-sm focus:outline-none focus:border-indigo-400 focus:ring-4 focus:ring-indigo-500/10 placeholder:text-slate-500 font-normal leading-relaxed resize-y"
          />

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
            <span className="text-[11px] text-slate-400">
              The Tricky Toddler AI Assistant will incorporate this custom prompt across all routine checks, advice, and responses for {babyName || 'your child'}.
            </span>
            <button
              type="button"
              onClick={async () => {
                if (guardGuestDietaryEdit('Custom AI Prompt Instructions')) return;
                playSound('glass');
                localStorage.setItem('baby_ai_instructions', aiInstructions);
                if (user && db) {
                  try {
                    await updateDoc(doc(db, 'users', user.uid), {
                      aiInstructions: aiInstructions,
                      updatedAt: serverTimestamp()
                    });
                  } catch (e) {
                    console.warn("Saved to localStorage:", e);
                  }
                }
                setSuccess(`Custom prompt saved successfully for ${babyName || 'your child'}'s profile!`);
                setTimeout(() => setSuccess(null), 3500);
              }}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-indigo-500 hover:bg-indigo-600 text-white font-bold text-xs shadow-lg shadow-indigo-500/20 active:scale-95 transition-all cursor-pointer shrink-0"
            >
              <Save className="w-3.5 h-3.5" />
              <span>Save Custom Prompt for {babyName || 'Child'}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Save Button at Bottom */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-4 border-t border-white/10">
        <p className="text-xs text-slate-400 text-center sm:text-left">
          All settings immediately synchronize with Tricky Toddler AI, FoodLens, and your pediatric profile.
        </p>
        <button
          onClick={handleSaveAll}
          disabled={loading}
          className="w-full sm:w-auto inline-flex items-center justify-center gap-2.5 px-8 py-4 rounded-2xl bg-orange-400 hover:bg-orange-300 text-slate-950 font-black text-base shadow-2xl shadow-orange-500/30 active:scale-95 transition-all cursor-pointer disabled:opacity-50 shrink-0"
        >
          {loading ? <Loader2 className="w-5 h-5 animate-spin" /> : <Save className="w-5 h-5" />}
          <span>Save Baby Profile & Health Settings</span>
        </button>
      </div>

    </div>
  );
};
