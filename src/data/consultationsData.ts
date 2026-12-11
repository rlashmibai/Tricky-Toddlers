export interface PastConsultation {
  id: string;
  childId?: string;
  childName?: string;
  doctorName: string;
  degrees: string;
  hospital: string;
  location: string;
  city: string;
  specialty: string;
  date: string;
  time: string;
  status: string;
  topic: string;
  summary: string;
  vitals: string;
  prescriptionRx?: string[];
}

export interface UpcomingConsultation {
  id: string;
  userId?: string;
  childId?: string;
  childName?: string;
  doctorName: string;
  degrees?: string;
  clinic: string;
  hospital?: string;
  location?: string;
  city: string;
  state?: string;
  date: string;
  time: string;
  specialty: string;
  status: string;
  feePaid?: string;
  mode?: 'In-Person Clinic Visit' | 'Video Consultation';
  createdAt?: any;
}

export const INITIAL_PAST_CONSULTATIONS: PastConsultation[] = [
  {
    id: 'past-1',
    childId: 'child_2',
    childName: 'Ananya',
    doctorName: "Dr. Anjali Sharma",
    degrees: "MBBS, MD (Pediatrics), DNB, FIAP",
    hospital: "Cloudnine Pediatrics",
    location: "Jayanagar",
    city: "Bangalore",
    specialty: "Neonatologist & Infant Care Specialist",
    date: "12 Aug 2026",
    time: "10:00 AM - 10:30 AM",
    status: "Completed",
    topic: "Infant Solid Weaning Readiness & Iron Fortification",
    summary: "Infant feeding & reflux evaluation. Prescribed continuation of Vit D drops (400 IU/day) and dairy-free gentle soothing care. Growth percentile tracked at 58th percentile.",
    vitals: "Weight: 6.4 kg • Height: 62 cm • Temp: 36.9°C (98.4°F)",
    prescriptionRx: [
      "Vitamin D3 Oral Drops (400 IU daily morning)",
      "Gentle tummy massage and burping after feeds",
      "Next review: 6-Month complementary solids readiness check"
    ]
  },
  {
    id: 'past-2',
    childId: 'child_1',
    childName: 'Ashwath',
    doctorName: "Dr. Rajesh Iyer",
    degrees: "MBBS, DCH, DNB (Pediatrics)",
    hospital: "Rainbow Children's Hospital",
    location: "Koramangala",
    city: "Bangalore",
    specialty: "Pediatric Nutrition & Growth Expert",
    date: "24 Jul 2026",
    time: "02:30 PM - 03:00 PM",
    status: "Completed",
    topic: "Toddler Sleep Regression & Teething Protocol",
    summary: "Evaluated toddler sleep regression and molar discomfort. Prescribed consistent 7:30 PM sleep hygiene routine and chilled silicone teether. Night waking reduced.",
    vitals: "Weight: 12.6 kg • Height: 89 cm • Temp: 37.0°C (98.6°F)",
    prescriptionRx: [
      "Calibrated gum massage with chilled silicone teether",
      "Magnesium-rich evening snack (banana & oatmeal)",
      "Darkened nursery environment with white noise"
    ]
  },
  {
    id: 'past-3',
    childId: 'child_2',
    childName: 'Ananya',
    doctorName: "Dr. Priya Varma",
    degrees: "MBBS, MD (Pediatrics), Fellowship in Pulmonology",
    hospital: "Fortis La Femme",
    location: "GK II",
    city: "Delhi",
    specialty: "Pediatric Allergist & Pulmonologist",
    date: "18 Jun 2026",
    time: "11:30 AM - 12:00 PM",
    status: "Completed",
    topic: "Suspected Cow Milk Protein Allergy (CMPA)",
    summary: "Evaluated mild eczema flare after dairy exposure. Initiated strict dairy elimination with notable skin clearance. Prescribed ceramide barrier cream twice daily.",
    vitals: "Weight: 5.9 kg • Height: 60 cm • Temp: 36.8°C (98.2°F)",
    prescriptionRx: [
      "Ceramide lipid barrier moisturizing cream twice daily",
      "Strict dairy-free & lactose-safe maternal/infant protocol",
      "Follow-up: Food allergen challenge reintroduction"
    ]
  },
  {
    id: 'past-4',
    childId: 'child_1',
    childName: 'Ashwath',
    doctorName: "Dr. Rohan Mehta",
    degrees: "MBBS, MD (Pediatrics), DNB",
    hospital: "Kokilaben Dhirubhai Ambani Hospital",
    location: "Andheri West",
    city: "Mumbai",
    specialty: "Pediatric Development & Milestone Tracker",
    date: "05 May 2026",
    time: "04:00 PM - 04:30 PM",
    status: "Completed",
    topic: "Toddler Motor Milestones & Barefoot Gait Evaluation",
    summary: "Evaluated running balance and arch development. Feet show normal physiological toddler fat pad with no rigid flatfoot pathology. Recommended barefoot outdoor grass play.",
    vitals: "Weight: 12.1 kg • Height: 86 cm • Temp: 36.9°C (98.4°F)",
    prescriptionRx: [
      "Barefoot outdoor grass and textured floor sensory walking",
      "Daily 30-minute active obstacle play",
      "Standard vaccination booster review"
    ]
  }
];

export const INITIAL_DEMO_UPCOMING_BOOKINGS: UpcomingConsultation[] = [
  {
    id: 'up-1',
    childId: 'child_1',
    childName: 'Ashwath',
    doctorName: "Dr. Sunita Rao",
    degrees: "MBBS, DCH, DNB (Pediatrics)",
    clinic: "Cloudnine Hospital",
    hospital: "Cloudnine Hospital",
    location: "Jayanagar",
    city: "Bengaluru",
    state: "Karnataka",
    date: "Oct 8, 2026",
    time: "10:30 AM - 11:00 AM",
    specialty: "Senior Developmental Pediatrician & Neonatologist",
    status: "Confirmed",
    feePaid: "₹399 (Paid at Clinic)",
    mode: "In-Person Clinic Visit"
  }
];

const getConsultationsScope = (explicitScope?: string): string => {
  if (explicitScope) return explicitScope;
  if (typeof window === 'undefined') return 'guest';
  const mode = localStorage.getItem('tt_auth_mode');
  const uid = localStorage.getItem('cached_user_uid');
  return mode === 'account' && uid ? uid : 'guest';
};

export const getSavedPastConsultations = (explicitScope?: string): PastConsultation[] => {
  const scope = getConsultationsScope(explicitScope);
  const isGuest = scope === 'guest';
  if (typeof window === 'undefined') return isGuest ? INITIAL_PAST_CONSULTATIONS : [];
  const key = isGuest ? 'tt_past_consultations' : `tt_past_consultations_${scope}`;
  try {
    const raw = localStorage.getItem(key);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch (e) {
    console.error(e);
  }
  return isGuest ? INITIAL_PAST_CONSULTATIONS : [];
};

export const savePastConsultations = (items: PastConsultation[], explicitScope?: string): void => {
  if (typeof window === 'undefined') return;
  const scope = getConsultationsScope(explicitScope);
  const key = scope === 'guest' ? 'tt_past_consultations' : `tt_past_consultations_${scope}`;
  try {
    localStorage.setItem(key, JSON.stringify(items));
  } catch (e) {
    console.error(e);
  }
};

export const getSavedUpcomingConsultations = (explicitScope?: string): UpcomingConsultation[] => {
  const scope = getConsultationsScope(explicitScope);
  const isGuest = scope === 'guest';
  if (typeof window === 'undefined') return isGuest ? INITIAL_DEMO_UPCOMING_BOOKINGS : [];
  const key = isGuest ? 'tt_upcoming_consultations' : `tt_upcoming_consultations_${scope}`;
  try {
    const raw = localStorage.getItem(key);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch (e) {
    console.error(e);
  }
  return isGuest ? INITIAL_DEMO_UPCOMING_BOOKINGS : [];
};

export const saveUpcomingConsultations = (items: UpcomingConsultation[], explicitScope?: string): void => {
  if (typeof window === 'undefined') return;
  const scope = getConsultationsScope(explicitScope);
  const key = scope === 'guest' ? 'tt_upcoming_consultations' : `tt_upcoming_consultations_${scope}`;
  try {
    localStorage.setItem(key, JSON.stringify(items));
  } catch (e) {
    console.error(e);
  }
};
