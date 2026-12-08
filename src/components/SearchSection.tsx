import React, { useState, useEffect, useRef, useMemo } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { 
  Search, Sparkles, Loader2, Baby, MessageCircle, 
  HelpCircle, ChevronRight, RotateCcw, Send, User, 
  Mic, MicOff, RefreshCw, AlertTriangle, ShieldCheck,
  CheckCircle2, Info, ArrowRight, BookOpen, Check,
  PhoneCall, Stethoscope, HeartPulse
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { useAuth, normalizeGuestParentName, normalizeGuestChild1Name, normalizeGuestChild2Name, parseLocalBirthDate } from '../lib/AuthContext';
import { useLanguage } from '../lib/LanguageContext';
import { playSound } from '../lib/sounds';
import { ChildProfileSelector } from './ChildProfileSelector';
import { VoiceDictationButton, CloudTTSButton } from './VoiceDictationButton';
import { 
  saveAISearchRecord, 
  isPersonalInfoQuery, 
  getResponsibleAIRefusal, 
  getHowICanSupportYou 
} from '../lib/aiHistory';
import { trackFeatureAction } from '../lib/analyticsTracker';
import { getChildDietaryContext } from '../lib/childDietaryContext';

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: string;
  isError?: boolean;
  errorTitle?: string;
  errorMessage?: string;
  failedQuery?: string;
}

interface ParsedResponse {
  cleanContent: string;
  clarificationOptions: string[];
  relatedQuestions: string[];
  medicalDisclaimer?: string;
}

export interface EmergencyDetectionResult {
  isEmergency: boolean;
  type: 'choking' | 'severe_illness';
  matchedKeyword?: string;
}

export function detectEmergencyCondition(queryText: string, responseText: string = ''): EmergencyDetectionResult {
  const q = (queryText || '').toLowerCase().trim();
  const r = (responseText || '').toLowerCase();

  // 1. False-Positive Prevention: Exclude preventive, educational, or food-prep safety questions
  const preventivePatterns = [
    /\b(prevent|avoid|reduce|stop)\s+(choking|gagging|fever|seizure)/i,
    /\bchoking\s+(hazard|risk|prevention|safe|foods?\s+to\s+avoid)/i,
    /\bsafe\s+from\s+choking\b/i,
    /\bdifference\s+between\s+(normal\s+)?gagging\s+and\s+(true\s+)?choking\b/i,
    /\bgag\s+reflex\s+vs\b/i,
    /\bhow\s+(should\s+i|to)\s+cut\b.*\bchok/i,
    /\bwhy\s+do\s+(babies|toddlers)\s+gag\b/i,
    /\bwhen\s+does\s+a\s+toddler\s+fever\s+require\b/i,
  ];
  if (preventivePatterns.some((rx) => rx.test(q))) {
    return { isEmergency: false, type: 'severe_illness' };
  }

  // 2. Negation Filtering: Remove negated symptom clauses ("no fever", "not choking", "without wheezing")
  const cleanedQuery = q
    .replace(/\b(no|not|never|without|neither|nor|doesn'?t\s+have|does\s+not\s+have|resolved|recovered\s+from)\s+(any\s+)?(choking|gagging|high\s+fever|fever|trouble\s+breathing|difficulty\s+breathing|wheezing|seizure|convulsion|stridor|blue\s+lips)/gi, ' ')
    .trim();

  // 3. Choking / Airway Obstruction Detection (strict word boundaries + multilingual Indian scripts)
  const chokingRegex = /\b(chok(e|ing|ed)|gagging\s+badly|swallowed\s+a\s+(coin|battery|button|magnet|toy|marble|bead|cap|pin|stone|object)|button\s+battery|stuck\s+in\s+(throat|windpipe|airway)|object\s+in\s+throat|something\s+in\s+throat|airway\s+blocked|can'?t\s+swallow\s+or\s+breathe|heimlich)\b|दम\s+घुट|गले\s+में\s+अटक|अटक\s+गया|மூச்சுத்\s+திணறல்|தொண்டையில்\s+சிக்கியது|గొంతులో\s+ఇరుక్కుంది|ಗಂಟಲಲ್ಲಿ\s+ಸಿಕ್ಕಿಹಾಕಿಕೊಂಡಿದೆ|തൊണ്ടയിൽ\s+കുടുങ്ങി|घशात\s+अडकले|गળામાં\s+અટકી|গলায়\s+আটকে|ਗਲੇ\s+ਵਿੱਚ\s+ਫਸ/i;

  const chokingMatch = cleanedQuery.match(chokingRegex);
  if (chokingMatch) {
    return { isEmergency: true, type: 'choking', matchedKeyword: chokingMatch[0] };
  }

  // 4. Severe Illness Detection (strict word boundaries to prevent "fits" or "102" false positives)
  const severeIllnessRegex = /\b(high\s+fever|severe\s+fever|10[2345](\.\d+)?\s*(f|°f|degree|temp|fever)|fever\s+(of\s+|above\s+|over\s+)?10[2345]|trouble\s+breathing|difficulty\s+breathing|breathing\s+difficulty|not\s+breathing|can'?t\s+breathe|cannot\s+breathe|fast\s+breathing|stridor|blue\s+lips|turning\s+blue|cyanosis|ribs\s+pulling\s+in|chest\s+retractions|seizure|seizures|convulsion|convulsions|febrile\s+fits|epileptic\s+fits|having\s+fits\s+and\s+shaking|unresponsive|unconscious|fainted|lethargic\s+and\s+limp|severe\s+dehydration|sunken\s+fontanelle|sunken\s+eyes|projectile\s+vomiting|vomiting\s+blood|blood\s+in\s+(stool|vomit)|anaphylaxis|swollen\s+tongue|head\s+injury\s+vomiting|poison|drank\s+cleaner|swallowed\s+medicine)\b|तेज\s+बुखार|सांस\s+लेने\s+में\s+तकलीफ|दौरे\s+पड़ना|बेहोश|अचेत|கடுமையான\s+காய்ச்சல்|மூச்சு\s+விட\s+சிரமம்|வலிப்பு|மயக்கம்|తీవ్రమైన\s+జ్వరం|శ్వాస\s+తీసుకోవడంలో\s+ఇబ్బంది|మూర్ఛ|ತೀವ್ರ\s+ಜ್ವರ|ಉಸಿರಾಟದ\s+ತೊಂದರೆ|ಮೂರ್ಛೆ|കടുത്ത\s+പനി|ശ്വാസതടസ്സം|അപസ്മാരം|तीव्र\s+ताप|श्वास\s+घेण्यास\s+त्रास|प्रचंड\s+ताप|ભારે\s+તાવ|શ્વાસ\s+લેવામાં\s+તકલીફ|প্রচণ্ড\s+জ্বর|শ্বাসকষ্ট|ਤੇਜ਼\s+ਬੁਖਾਰ|ਸਾਹ\s+ਲੈਣ\s+ਵਿੱਚ\s+ਤਕਲੀਫ਼/i;

  const illnessMatch = cleanedQuery.match(severeIllnessRegex);
  if (illnessMatch) {
    return { isEmergency: true, type: 'severe_illness', matchedKeyword: illnessMatch[0] };
  }

  // 5. Only trigger from AI response text if the AI explicitly emitted an emergency triage header
  if (r.includes('### 🚨 immediate emergency action') || r.includes('step-by-step choking first-aid tips')) {
    return { isEmergency: true, type: 'choking', matchedKeyword: 'emergency_choking_protocol' };
  }
  if (r.includes('### 🚨 emergencyhelpline & hospital triage') || r.includes('immediate first-aid tips while arranging pediatric care')) {
    return { isEmergency: true, type: 'severe_illness', matchedKeyword: 'emergency_triage_protocol' };
  }

  return { isEmergency: false, type: 'severe_illness' };
}

function getExplainabilityLinksMarkdown(contextText: string): string {
  const lq = (contextText || '').toLowerCase();
  if (
    lq.includes('chok') ||
    lq.includes('gag') ||
    lq.includes('swallow') ||
    lq.includes('breath') ||
    lq.includes('wheez') ||
    lq.includes('stridor') ||
    lq.includes('seizure') ||
    lq.includes('convuls') ||
    lq.includes('high fever') ||
    lq.includes('emergency') ||
    lq.includes('first aid')
  ) {
    return `\n\n### 🔗 Explainability & Reference Links\n* [Indian Academy of Pediatrics (IAP) Parental Guidelines on Choking & Pediatric First Aid](https://iapindia.org/parental-guidelines/) - Official Indian pediatric protocol for infant/child choking relief (5 back blows and 5 chest/abdominal thrusts), febrile care, and emergency hospital triage.\n* [FSSAI & ICMR-NIN Safe Infant Feeding & Choking Prevention Guidelines](https://www.nin.res.in) - Evidence-based Indian food texture preparation and airway safety standards.`;
  }
  if (lq.includes('potty') || lq.includes('toilet') || lq.includes('diaper') || lq.includes('pee') || lq.includes('poop')) {
    return `\n\n### 🔗 Explainability & Reference Links\n* [IAP Parental Guidelines on Toilet Training Readiness](https://iapindia.org/parental-guidelines/) - Explains neuromuscular bladder/bowel readiness cues, footstool posture for pelvic floor relaxation, and gentle accident management.\n* [ICMR-NIN Child Hygiene & Sanitation Guidelines](https://www.nin.res.in) - Details post-meal gastrocolic timing, hydration, and positive reinforcement strategies.`;
  }
  if (lq.includes('colic') || lq.includes('gas') || (lq.includes('cry') && !lq.includes('public'))) {
    return `\n\n### 🔗 Explainability & Reference Links\n* [IAP Parental Guideline on Excessive Crying & Infantile Colic](https://iapindia.org/parental-guidelines/) - Explains why immature gut motility and evening sensory fatigue trigger colic and how rhythmic soothing calms the vagus nerve.\n* [ICMR-NIN Infant Digestive & Feeding Guidelines](https://www.nin.res.in) - Clinical rationale behind burping positions, bicycle leg exercises, and red-flag symptoms.`;
  }
  if (lq.includes('sleep') || lq.includes('nap') || lq.includes('wake') || lq.includes('bedtime') || lq.includes('night') || lq.includes('regression')) {
    return `\n\n### 🔗 Explainability & Reference Links\n* [IAP Parental Guidelines on Infant & Child Sleep Hygiene](https://iapindia.org/parental-guidelines/) - Explains how age-appropriate wake windows and screen-free wind-down routines regulate melatonin and prevent overtired cortisol spikes.\n* [ICMR-NIN & IAP Child Rest and Growth Guidelines](https://iapindia.org/parental-guidelines/) - Indian clinical benchmarks for 24-hour sleep duration and safe sleep practices.`;
  }
  if (lq.includes('feed') || lq.includes('milk') || lq.includes('eat') || lq.includes('food') || lq.includes('picky') || lq.includes('ragi') || lq.includes('khichdi') || lq.includes('wean') || lq.includes('solid')) {
    return `\n\n### 🔗 Explainability & Reference Links\n* [ICMR-National Institute of Nutrition (NIN) Dietary Guidelines](https://www.nin.res.in) - Evidence-based rationale for exclusive milk feeding (0-6 months), iron-rich complementary foods, and balanced Indian child nutrition.\n* [FSSAI Eat Right India & IAP Infant Feeding (IYCF) Guidelines](https://fssai.gov.in) - Explains responsive feeding, division of responsibility at mealtime, and safe textures to prevent choking.`;
  }
  if (lq.includes('tantrum') || lq.includes('meltdown') || lq.includes('hit') || lq.includes('bite') || lq.includes('kick') || lq.includes('script') || lq.includes('aggress') || lq.includes('sibling') || lq.includes('share')) {
    return `\n\n### 🔗 Explainability & Reference Links\n* [IAP Positive Parenting & Managing Toddler Tantrums Guide](https://iapindia.org/parental-guidelines/) - Explains why toddler prefrontal brain development leads to big emotional storms and why calm co-regulation works faster than punishment.\n* [IAP Behavioral & Emotional Development Guidelines](https://iapindia.org/parental-guidelines/) - Evidence-based Indian pediatric strategies on emotion naming, gentle physical boundaries, and connection-first scripts.`;
  }
  return `\n\n### 🔗 Explainability & Reference Links\n* [Indian Academy of Pediatrics (IAP) Growth & Developmental Milestones Standards](https://iapindia.org/parental-guidelines/) - Clinical benchmarks for motor, sensory, cognitive, and expressive language development.\n* [FSSAI & ICMR-NIN Child Nutrition and Development Standards](https://www.nin.res.in) - Explains how balanced nutrition, responsive interactions, and age-appropriate play strengthen neural pathways.`;
}

function parseAIResponse(
  rawText: string,
  isFirstTurn: boolean = true,
  parentName: string = 'Parent',
  queryContext: string = '',
  isStreaming: boolean = false
): ParsedResponse {
  if (!rawText) {
    return { cleanContent: '', clarificationOptions: [], relatedQuestions: [] };
  }

  let text = rawText;
  let clarificationOptions: string[] = [];
  let relatedQuestions: string[] = [];
  let medicalDisclaimer: string | undefined = undefined;

  const isDisclaimerLine = (line: string) => {
    const lower = line.toLowerCase();
    return (
      lower.includes('medical information note') ||
      lower.includes('educational guidance only') ||
      lower.includes('consult your pediatrician') ||
      lower.includes('clinical diagnosis') ||
      lower.includes('medical disclaimer') ||
      lower.includes('emergency care') ||
      lower.startsWith('⚠️') ||
      lower.startsWith('*medical information')
    );
  };

  // Extract Clarification Options delimiter
  if (text.includes('---CLARIFICATION_OPTIONS---')) {
    const parts = text.split('---CLARIFICATION_OPTIONS---');
    text = parts[0].trim();
    const optionsBlock = parts[1] || '';
    clarificationOptions = optionsBlock
      .split('\n')
      .map(line => line.replace(/^[-*•\d.]+\s*/, '').replace(/[\[\]]/g, '').trim())
      .filter(line => {
        if (!line || line.includes('---')) return false;
        if (isDisclaimerLine(line)) {
          if (!medicalDisclaimer) {
            medicalDisclaimer = line.replace(/⚠️\s*\*?|\*?$/g, '').trim();
          }
          return false;
        }
        return true;
      });
  }

  // Extract Related Questions delimiter (and preserve any appended ### 🔗 Reference Links after it)
  if (text.includes('---RELATED_QUESTIONS---')) {
    const parts = text.split('---RELATED_QUESTIONS---');
    text = parts[0].trim();
    let questionsBlock = parts[1] || '';
    const refLinkMarkerMatch = questionsBlock.match(/\n*(###\s*🔗\s*(?:Reference Links|Explainability & Reference Links)[\s\S]*)$/i);
    if (refLinkMarkerMatch) {
      text = `${text}\n\n${refLinkMarkerMatch[1].trim()}`;
      questionsBlock = questionsBlock.slice(0, refLinkMarkerMatch.index).trim();
    }
    relatedQuestions = questionsBlock
      .split('\n')
      .map(line => line.replace(/^[-*•\d.]+\s*/, '').replace(/[\[\]]/g, '').trim())
      .filter(line => {
        if (!line || line.includes('---')) return false;
        if (isDisclaimerLine(line)) {
          if (!medicalDisclaimer) {
            medicalDisclaimer = line.replace(/⚠️\s*\*?|\*?$/g, '').trim();
          }
          return false;
        }
        return true;
      });
  }

  // Extract Contextual Medical Disclaimer
  const disclaimerMatch = text.match(/(⚠️\s*\*?Medical Information Note:[^*]+\*?)/i);
  if (disclaimerMatch) {
    if (!medicalDisclaimer) {
      medicalDisclaimer = disclaimerMatch[1].replace(/⚠️\s*\*?|\*?$/g, '').trim();
    }
    text = text.replace(disclaimerMatch[0], '').trim();
  }

  // Robust Markdown Table Normalization
  // 1. If rows are joined by '| |' or '||' on a single line, split them with newlines
  text = text.replace(/\|\s*\|\s*/g, '|\n| ');
  text = text.replace(/\|:(-+)/g, '| :$1');

  // 2. Ensure heading preceding a table is cleanly separated by double newlines
  text = text.replace(/([^\n|])\s*\n*(\|(?:\s*[^|\n]+\s*\|)+)\n*(\|(?:\s*[:\-]+\s*\|)+)/g, '$1\n\n$2\n$3');
  text = text.replace(/([^\n|])\n+(\|(?:\s*[^|\n]+\s*\|)+)/g, '$1\n\n$2');

  // 3. Ensure heading immediately following a table row gets a blank line before it
  text = text.replace(/\|\s*(#{1,6}\s+)/g, '|\n\n$1');

  // 4. Ensure double newline follows the end of the table before regular text
  text = text.replace(/(\|(?:\s*[^|\n]+\s*\|)+)\n+([^\n|#\s])/g, '$1\n\n$2');

  // 5. Clean up any trailing double pipe at end of lines
  text = text.replace(/\|\s*\|\s*$/gm, '|');

  // 6. Enforce First-Conversation vs Follow-Up Greeting Rule
  const pName = (parentName || 'Parent').trim();
  const escapedName = pName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  if (isFirstTurn) {
    // First conversation turn in the session: normalize greeting to "Namaste Lashmi! "
    const firstTurnGreetRegex = new RegExp(
      `^(?:Namaste[,\\s]*${escapedName}[!,.\\s]*|Hello[,\\s]*${escapedName}[!,.\\s]*|Hi[,\\s]*${escapedName}[!,.\\s]*|${escapedName}[,!\\s]+)`,
      'i'
    );
    if (firstTurnGreetRegex.test(text)) {
      text = text.replace(firstTurnGreetRegex, () => {
        return `Namaste ${pName}! `;
      });
      // Ensure the character immediately after "Namaste Lashmi! " is capitalized
      const prefix = `Namaste ${pName}! `;
      if (text.startsWith(prefix) && text.length > prefix.length) {
        const nextChar = text.charAt(prefix.length);
        if (/[a-z]/.test(nextChar)) {
          text = prefix + nextChar.toUpperCase() + text.slice(prefix.length + 1);
        }
      }
    } else if (!text.startsWith('#') && text.length > 20 && !/^namaste/i.test(text)) {
      text = `Namaste ${pName}! ${text}`;
    }
  } else {
    // Follow-up conversation turn: NEVER repeat "Namaste" or "Hello"; keep it conversational with parent's name
    const followUpGreetRegex = new RegExp(
      `^(?:Namaste[,\\s]*${escapedName}[!,.\\s]*|Hello[,\\s]*${escapedName}[!,.\\s]*|Hi[,\\s]*${escapedName}[!,.\\s]*|Namaste[!,.\\s]+|Hello[!,.\\s]+)`,
      'i'
    );
    if (followUpGreetRegex.test(text)) {
      text = text.replace(followUpGreetRegex, `${pName}, `);
      const prefix = `${pName}, `;
      if (text.startsWith(prefix) && text.length > prefix.length) {
        const rest = text.slice(prefix.length);
        if (/^Here\s+is\b/i.test(rest)) {
          text = `${pName}, here${rest.slice(4)}`;
        }
      }
    }
  }

  // 7. Ensure 1-2 Explainability Links are included at the end of the post once streaming completes
  if (!isStreaming && text.trim().length > 40 && !text.includes('](http')) {
    text = `${text.trim()}${getExplainabilityLinksMarkdown(queryContext + ' ' + text)}`;
  }

  // 8. Comprehensive Section & Paragraph Readability Spacing Normalization
  // A. If any Markdown heading (#, ##, ###, ####) is inline after text, break it onto a new section with double newlines
  text = text.replace(/([^\n#])\s+(#{1,4}\s+)/g, '$1\n\n$2');

  // B. If an emoji-prefixed section title appears inline after sentence punctuation (e.g. ". 🎨 The..." or ". **🧩 Using..."), split it onto a new section
  text = text.replace(
    /([.!?])\s+(?=(?:\*\*)?(?:[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}][\uFE0F\u200D]*)+[ \t]*(?:\*\*)?[A-Z"“])/gu,
    '$1\n\n'
  );

  // C. Promote standalone emoji-prefixed section title lines (e.g. '🎨 The "Labeling in the Moment" Strategy' or '**🧩 Using "Emotion Anchors" During Calm Play**') to '### ' headings
  text = text
    .split('\n')
    .map(line => {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#') || trimmed.startsWith('|') || trimmed.startsWith('* ') || trimmed.startsWith('- ') || trimmed.startsWith('• ')) {
        return line;
      }
      // Match line starting with optional ** or numbered prefix + Emoji + Title (up to 105 chars, not ending with a regular sentence period)
      const emojiHeadingMatch = trimmed.match(
        /^(?:\d+\.\s*)?(?:\*\*)?((?:[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}][\uFE0F\u200D]*)+)\s*(.+?)(?:\*\*)?$/u
      );
      if (emojiHeadingMatch) {
        const emoji = emojiHeadingMatch[1];
        const rest = emojiHeadingMatch[2].replace(/\*\*/g, '').trim();
        // If it's a concise section title (or ends with ':' with no body after it)
        if (rest.length > 3 && rest.length <= 105 && !/[.]$/.test(rest)) {
          return `### ${emoji} ${rest}`;
        }
        // If it has 'Emoji Title: Body text' on the same line, split the heading and body into separate lines
        const colonIdx = rest.indexOf(':');
        if (colonIdx > 4 && colonIdx <= 65) {
          const titlePart = rest.slice(0, colonIdx).trim();
          const bodyPart = rest.slice(colonIdx + 1).trim();
          if (bodyPart.length > 15) {
            return `### ${emoji} ${titlePart}\n\n${bodyPart}`;
          }
        }
      }
      return line;
    })
    .join('\n');

  // D. Ensure every Markdown heading line (#, ##, ###, ####) has a blank line BEFORE it and a blank line AFTER it
  text = text.replace(/\n*(#{1,4}\s+[^\n]+)\n*/g, '\n\n$1\n\n');

  // E. Split inline bullet points or numbered items that accidentally follow a sentence or colon on the same line
  text = text.replace(/([.!?:])\s+\*\s+(\*\*|[A-Z"“])/g, '$1\n\n* $2');
  text = text.replace(/([.!?:])\s+-\s+(\*\*|[A-Z"“])/g, '$1\n\n- $2');
  text = text.replace(/([.!?:])\s+(\d+\.\s+(?:\*\*|[A-Z"“]))/g, '$1\n\n$2');

  // F. Ensure blank line between consecutive bullet items or numbered list items for breathable spacing
  text = text.replace(/(\n[ \t]*(?:[*•-]|\d+\.)[ \t]+[^\n]+)\n(?=[ \t]*(?:[*•-]|\d+\.)[ \t]+)/g, '$1\n\n');

  // G. Collapse 3+ consecutive newlines to clean double newlines
  text = text.replace(/\n{3,}/g, '\n\n').trim();

  return {
    cleanContent: text,
    clarificationOptions,
    relatedQuestions,
    medicalDisclaimer,
  };
}

export interface AgeTopicItem {
  title: string;
  query: string;
  badge: string;
  color: string;
}

export const getChildAgeInMonths = (
  birthDateStr?: string | null, 
  ageStr?: string | null,
  childName?: string,
  _childId?: number
): number => {
  const nameLower = (childName || '').toLowerCase();
  const isAshwath = nameLower.includes('ashwath') || nameLower.includes('ashath') || nameLower.includes('rashwath') || nameLower === 'child 1';
  const isAnanya = nameLower.includes('ananya') || nameLower === 'child 2';

  // If age string explicitly indicates years or months, prioritize parsing ageStr
  if (ageStr) {
    const lower = ageStr.toLowerCase();
    const yrMatch = lower.match(/(\d+)\s*(?:year|yr)/);
    const moMatch = lower.match(/(\d+)\s*(?:month|mo)/);
    let total = 0;
    if (yrMatch) total += parseInt(yrMatch[1], 10) * 12;
    if (moMatch) total += parseInt(moMatch[1], 10);
    if (total > 0) {
      if (isAshwath && total < 12) return 30; // Demo Child 1 is ~2.5 yrs (30 mo)
      return total;
    }
  }

  // Parse birthDateStr if provided
  if (birthDateStr) {
    const dob = parseLocalBirthDate(birthDateStr);
    if (dob && !isNaN(dob.getTime())) {
      const now = new Date();
      let diff = (now.getFullYear() - dob.getFullYear()) * 12 + (now.getMonth() - dob.getMonth());
      if (now.getDate() < dob.getDate()) diff--;
      if (diff >= 0) {
        if (isAshwath && diff < 12) return 30; // Demo Child 1 is ~2.5 yrs (30 mo)
        return diff;
      }
    }
  }

  if (isAnanya) return 3; // Demo Child 2 is 3 months
  if (isAshwath) return 30; // Demo Child 1 is 2.5 years (30 months)

  return 24; // Default 24 months if neither DOB nor age string is provided
};

export const getAgeSpecificTopics = (
  childName: string, 
  childAgeStr?: string | null, 
  birthDateStr?: string | null,
  childId?: number | 'general'
): AgeTopicItem[] => {
  if (childId === 'general') {
    return [
      {
        badge: "Sleep & Routine",
        title: "Healthy sleep schedules across growing years",
        query: "What are the recommended sleep hours and calm bedtime routines for infants, toddlers, and growing children?",
        color: "border-purple-500/30 bg-purple-500/10 text-purple-200 hover:border-purple-400"
      },
      {
        badge: "Indian Nutrition",
        title: "Balanced iron & protein-rich home meals",
        query: "What are the best everyday Indian vegetarian and home-cooked meals to boost iron, calcium, and immunity in children?",
        color: "border-emerald-500/30 bg-emerald-500/10 text-emerald-200 hover:border-emerald-400"
      },
      {
        badge: "Emotional Care",
        title: "Calming scripts for big emotions & meltdowns",
        query: "What gentle, connection-first parenting scripts work best when a child is overwhelmed or having a meltdown?",
        color: "border-amber-500/30 bg-amber-500/10 text-amber-200 hover:border-amber-400"
      },
      {
        badge: "Picky Eating",
        title: "Overcoming mealtime refusal without screens",
        query: "How can we encourage picky eaters to try vegetables and lentils without using mobile screens or pressure?",
        color: "border-rose-500/30 bg-rose-500/10 text-rose-200 hover:border-rose-400"
      },
      {
        badge: "Safety & First Aid",
        title: "Choking first-aid & home safety checklist",
        query: "What are the essential Indian IAP choking first-aid steps and home safety tips every parent should know?",
        color: "border-cyan-500/30 bg-cyan-500/10 text-cyan-200 hover:border-cyan-400"
      },
      {
        badge: "Brain & Speech",
        title: "Screen-free activities for language & focus",
        query: "What simple daily play activities and storytelling habits build strong vocabulary, memory, and focus?",
        color: "border-indigo-500/30 bg-indigo-500/10 text-indigo-200 hover:border-indigo-400"
      },
      {
        badge: "Immunity & Care",
        title: "Seasonal weather changes & natural comfort",
        query: "How can parents protect children during monsoon and winter weather changes using safe pediatric practices?",
        color: "border-teal-500/30 bg-teal-500/10 text-teal-200 hover:border-teal-400"
      },
      {
        badge: "Sibling & Social",
        title: "Fostering sharing, empathy & sibling bonding",
        query: "What daily strategies reduce sibling rivalry and help children learn empathy and cooperative sharing?",
        color: "border-pink-500/30 bg-pink-500/10 text-pink-200 hover:border-pink-400"
      },
      {
        badge: "Milestones & Growth",
        title: "Key developmental milestones & red flags",
        query: "How can parents track motor, cognitive, and speech milestones according to Indian IAP standards?",
        color: "border-blue-500/30 bg-blue-500/10 text-blue-200 hover:border-blue-400"
      }
    ];
  }

  const months = getChildAgeInMonths(birthDateStr, childAgeStr, childName, childId);

  // 1. Young Infant: 0 to 5 Months (e.g. 3-4 months)
  if (months < 6) {
    return [
      {
        badge: "Sleep & Routine",
        title: "Wake windows & nap cues for 3-4 months",
        query: `What are the ideal wake windows, daily nap patterns, and sleepy cues for 3 to 4-month-old ${childName}?`,
        color: "border-purple-500/30 bg-purple-500/10 text-purple-200 hover:border-purple-400"
      },
      {
        badge: "Soothing & Comfort",
        title: "Relieving evening colic & trapped gas",
        query: `What gentle techniques, tummy massages, and bicycle leg exercises relieve evening colic and trapped gas in ${childName}?`,
        color: "border-amber-500/30 bg-amber-500/10 text-amber-200 hover:border-amber-400"
      },
      {
        badge: "Motor Skills",
        title: "Tummy time & building head control",
        query: `How much tummy time should ${childName} do daily, and how can I help if they get fussy after a couple of minutes?`,
        color: "border-emerald-500/30 bg-emerald-500/10 text-emerald-200 hover:border-emerald-400"
      },
      {
        badge: "Sensory Play",
        title: "High-contrast cards & visual tracking",
        query: `What black-and-white visual stimulation and sensory tracking toys best support brain development for ${childName}?`,
        color: "border-cyan-500/30 bg-cyan-500/10 text-cyan-200 hover:border-cyan-400"
      },
      {
        badge: "Infant Feeding",
        title: "Growth spurts vs cluster feeding",
        query: `How do I tell if ${childName} is going through a growth spurt cluster feeding session versus overtired fussiness?`,
        color: "border-rose-500/30 bg-rose-500/10 text-rose-200 hover:border-rose-400"
      },
      {
        badge: "Sleep Progression",
        title: "Easing the 4-month sleep regression",
        query: `What gentle sleep habits and circadian cues can I establish to prepare ${childName} for the 4-month sleep regression?`,
        color: "border-indigo-500/30 bg-indigo-500/10 text-indigo-200 hover:border-indigo-400"
      },
      {
        badge: "Physical Milestones",
        title: "Rolling over readiness & floor play",
        query: `What early motor signs show ${childName} is getting ready to roll over, and how should I set up safe floor space?`,
        color: "border-teal-500/30 bg-teal-500/10 text-teal-200 hover:border-teal-400"
      },
      {
        badge: "Teething & Oral",
        title: "Drooling, hand-chewing & gum comfort",
        query: `Is heavy drooling and constant hand-sucking at this age early teething or normal developmental exploration for ${childName}?`,
        color: "border-amber-500/30 bg-amber-500/10 text-amber-200 hover:border-amber-400"
      },
      {
        badge: "Communication",
        title: "Encouraging responsive babbling & coos",
        query: `How can I engage in back-and-forth conversational babbling and vocal games with ${childName}?`,
        color: "border-blue-500/30 bg-blue-500/10 text-blue-200 hover:border-blue-400"
      }
    ];
  }

  // 2. Older Infant: 6 to 11 Months
  if (months < 12) {
    return [
      {
        badge: "First Solid Foods",
        title: "First solids & Indian weaning guide",
        query: `How should I introduce first solid foods (steamed apple, sprouted ragi porridge, and moong dal) to ${childName}?`,
        color: "border-rose-500/30 bg-rose-500/10 text-rose-200 hover:border-rose-400"
      },
      {
        badge: "Feeding Safety",
        title: "Gagging vs choking in finger foods",
        query: `What is the difference between normal gagging and real choking when offering soft finger foods to ${childName}?`,
        color: "border-amber-500/30 bg-amber-500/10 text-amber-200 hover:border-amber-400"
      },
      {
        badge: "Motor Skills",
        title: "Sitting balance & crawling exercises",
        query: `What playful floor games encourage independent sitting balance and core strength for crawling in ${childName}?`,
        color: "border-emerald-500/30 bg-emerald-500/10 text-emerald-200 hover:border-emerald-400"
      },
      {
        badge: "Teething Relief",
        title: "Soothing swollen teething gums safely",
        query: `What safe, pediatrician-approved home remedies soothe painful swollen gums during teething for ${childName}?`,
        color: "border-cyan-500/30 bg-cyan-500/10 text-cyan-200 hover:border-cyan-400"
      },
      {
        badge: "Sleep & Separation",
        title: "Bedtime separation anxiety & routines",
        query: `How do I handle infant separation anxiety at bedtime and night wakings peacefully with ${childName}?`,
        color: "border-purple-500/30 bg-purple-500/10 text-purple-200 hover:border-purple-400"
      },
      {
        badge: "Fine Motor",
        title: "Pincer grasp & self-feeding practice",
        query: `What finger food textures and grasping toys help ${childName} develop a strong pincer grasp?`,
        color: "border-teal-500/30 bg-teal-500/10 text-teal-200 hover:border-teal-400"
      },
      {
        badge: "Cup Drinking",
        title: "Introducing open cups & water sips",
        query: `When and how should I introduce water sips in an open cup or straw cup to ${childName}?`,
        color: "border-blue-500/30 bg-blue-500/10 text-blue-200 hover:border-blue-400"
      },
      {
        badge: "Cognitive Play",
        title: "Object permanence & peek-a-boo",
        query: `What interactive games teach ${childName} object permanence and help with separation reassurance?`,
        color: "border-indigo-500/30 bg-indigo-500/10 text-indigo-200 hover:border-indigo-400"
      },
      {
        badge: "Baby Proofing",
        title: "Pulling to stand & furniture safety",
        query: `What crucial baby-proofing steps should I take now that ${childName} is pulling up on tables and furniture?`,
        color: "border-amber-500/30 bg-amber-500/10 text-amber-200 hover:border-amber-400"
      }
    ];
  }

  // 3. Young Toddler: 12 to 23 Months (1 to 2 Years)
  if (months < 24) {
    return [
      {
        badge: "Nap Transition",
        title: "Dropping from 2 naps to 1 nap",
        query: `What schedule adjustments help ${childName} transition smoothly from two naps down to one afternoon nap?`,
        color: "border-purple-500/30 bg-purple-500/10 text-purple-200 hover:border-purple-400"
      },
      {
        badge: "Speech Explosion",
        title: "First 50 words & language modeling",
        query: `How can I encourage speech milestones and help ${childName} expand beyond single words into simple phrases?`,
        color: "border-cyan-500/30 bg-cyan-500/10 text-cyan-200 hover:border-cyan-400"
      },
      {
        badge: "Big Emotions",
        title: "Calming early tantrums with empathy",
        query: `How do I respond when ${childName} has a frustration tantrum because they cannot communicate what they want?`,
        color: "border-rose-500/30 bg-rose-500/10 text-rose-200 hover:border-rose-400"
      },
      {
        badge: "Toddler Nutrition",
        title: "Picky eating & family table foods",
        query: `How can I ensure ${childName} gets balanced iron and protein from home-cooked Indian family meals?`,
        color: "border-emerald-500/30 bg-emerald-500/10 text-emerald-200 hover:border-emerald-400"
      },
      {
        badge: "Boundary Setting",
        title: "Gentle scripts to stop hitting or biting",
        query: `What calm, immediate scripts stop ${childName} from hitting or biting when excited or frustrated?`,
        color: "border-amber-500/30 bg-amber-500/10 text-amber-200 hover:border-amber-400"
      },
      {
        badge: "Physical Activity",
        title: "Steady walking & climbing confidence",
        query: `What safe indoor obstacle activities build balance, coordination, and climbing skills for ${childName}?`,
        color: "border-teal-500/30 bg-teal-500/10 text-teal-200 hover:border-teal-400"
      },
      {
        badge: "Bedtime Routine",
        title: "Soothing bedtime routine without tears",
        query: `How can I create a calming 20-minute bedtime routine that helps ${childName} fall asleep without tears?`,
        color: "border-indigo-500/30 bg-indigo-500/10 text-indigo-200 hover:border-indigo-400"
      },
      {
        badge: "Dental Care",
        title: "Brushing toddler teeth twice daily",
        query: `What playful methods and toothbrush habits make brushing toddler teeth easy and tear-free for ${childName}?`,
        color: "border-blue-500/30 bg-blue-500/10 text-blue-200 hover:border-blue-400"
      },
      {
        badge: "Sensory Play",
        title: "Mess-free sensory & water exploration",
        query: `What simple sensory play ideas with kitchen items keep ${childName} focused and happily exploring?`,
        color: "border-pink-500/30 bg-pink-500/10 text-pink-200 hover:border-pink-400"
      }
    ];
  }

  // 4. Older Toddler: 24 to 47 Months (2 to 4 Years - Ashwath's stage!)
  if (months < 48) {
    return [
      {
        badge: "Big Emotions",
        title: "Respectful scripts for toddler tantrums",
        query: `What calm, respectful scripts work best to de-escalate big emotional tantrums with ${childName}?`,
        color: "border-purple-500/30 bg-purple-500/10 text-purple-200 hover:border-purple-400"
      },
      {
        badge: "Potty Training",
        title: "Potty training readiness & first steps",
        query: `What clear signs show ${childName} is ready for gentle, pressure-free potty training?`,
        color: "border-teal-500/30 bg-teal-500/10 text-teal-200 hover:border-teal-400"
      },
      {
        badge: "Speech & Sentences",
        title: "3-word sentences & storytelling habits",
        query: `What daily conversational questions stimulate 3-word sentences and expressive vocabulary in ${childName}?`,
        color: "border-cyan-500/30 bg-cyan-500/10 text-cyan-200 hover:border-cyan-400"
      },
      {
        badge: "Picky Eating",
        title: "Indian toddler meals & vegetable intake",
        query: `How can I encourage ${childName} to happily eat vegetables and lentils without mealtime battles?`,
        color: "border-emerald-500/30 bg-emerald-500/10 text-emerald-200 hover:border-emerald-400"
      },
      {
        badge: "Bedtime Routine",
        title: "Handling bedtime stalling & curtain calls",
        query: `How do I stop bedtime stalling (asking for water, leaving bed, bedtime excuses) with ${childName}?`,
        color: "border-indigo-500/30 bg-indigo-500/10 text-indigo-200 hover:border-indigo-400"
      },
      {
        badge: "Social Skills",
        title: "Parallel play, turn-taking & sharing",
        query: `How do I teach ${childName} gentle turn-taking and playing alongside peers without forced sharing?`,
        color: "border-amber-500/30 bg-amber-500/10 text-amber-200 hover:border-amber-400"
      },
      {
        badge: "Behavior Comparison",
        title: "Sensory meltdown vs boundary testing",
        query: `How can I tell the difference between a sensory meltdown and a boundary-testing tantrum in ${childName}?`,
        color: "border-rose-500/30 bg-rose-500/10 text-rose-200 hover:border-rose-400"
      },
      {
        badge: "Screen Time",
        title: "Screen-free play & outdoor focus",
        query: `What engaging screen-free indoor and playground games keep ${childName} actively occupied?`,
        color: "border-blue-500/30 bg-blue-500/10 text-blue-200 hover:border-blue-400"
      },
      {
        badge: "Independence",
        title: "Self-dressing, shoes & washing hands",
        query: `How can I foster daily independence like washing hands, putting on shoes, and toy cleanup for ${childName}?`,
        color: "border-pink-500/30 bg-pink-500/10 text-pink-200 hover:border-pink-400"
      }
    ];
  }

  // 5. Preschool / Older Child: 4+ Years
  return [
    {
      badge: "Emotional Growth",
      title: "Cooling down anger & deep breathing",
      query: `What fun breathing games help ${childName} learn self-regulation when feeling angry or upset?`,
      color: "border-purple-500/30 bg-purple-500/10 text-purple-200 hover:border-purple-400"
    },
    {
      badge: "Friendships",
      title: "Resolving playground conflict & sharing",
      query: `How can I guide ${childName} through resolving disagreements and building strong friendships at school?`,
      color: "border-teal-500/30 bg-teal-500/10 text-teal-200 hover:border-teal-400"
    },
    {
      badge: "Pre-Writing",
      title: "Pencil grip & scissor cutting games",
      query: `What playful fine motor activities strengthen hand muscles for pencil grip and writing in ${childName}?`,
      color: "border-cyan-500/30 bg-cyan-500/10 text-cyan-200 hover:border-cyan-400"
    },
    {
      badge: "Nighttime Fears",
      title: "Handling fears of dark, shadows & dreams",
      query: `How should I talk to ${childName} when they are scared of monsters, shadows, or bad dreams?`,
      color: "border-indigo-500/30 bg-indigo-500/10 text-indigo-200 hover:border-indigo-400"
    },
    {
      badge: "Healthy Meals",
      title: "Nutritious school lunchbox recipes",
      query: `What quick, wholesome Indian lunchbox recipes will ${childName} happily finish at school?`,
      color: "border-emerald-500/30 bg-emerald-500/10 text-emerald-200 hover:border-emerald-400"
    },
    {
      badge: "Focus & Play",
      title: "Building 20-min independent play focus",
      query: `How can I gently cultivate 20+ minutes of focused, creative independent play for ${childName}?`,
      color: "border-amber-500/30 bg-amber-500/10 text-amber-200 hover:border-amber-400"
    },
    {
      badge: "Sibling Harmony",
      title: "Reducing jealousy & fostering teamwork",
      query: `What daily strategies reduce sibling rivalry and help ${childName} feel valued alongside their sibling?`,
      color: "border-rose-500/30 bg-rose-500/10 text-rose-200 hover:border-rose-400"
    },
    {
      badge: "Curiosity",
      title: "Answering relentless 'Why' questions",
      query: `How can I use ${childName}'s endless 'Why' questions to foster curiosity and critical thinking?`,
      color: "border-blue-500/30 bg-blue-500/10 text-blue-200 hover:border-blue-400"
    },
    {
      badge: "Morning Routine",
      title: "Stress-free morning school routine",
      query: `How do I set up a calm morning routine so ${childName} gets ready for school without rushing or stress?`,
      color: "border-pink-500/30 bg-pink-500/10 text-pink-200 hover:border-pink-400"
    }
  ];
};

export const SearchSection: React.FC = () => {
  const { profile, childProfiles, activeChildIndex, isAccountUser } = useAuth();
  const { language, t, getAIPromptModifier } = useLanguage();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  // Scoped to AI Assistant page (defaults to active child or child 1, or 'general')
  const [pageChildId, setPageChildId] = useState<1 | 2 | 'general'>(() => (activeChildIndex === 2 ? 2 : 1));

  useEffect(() => {
    if (activeChildIndex && pageChildId !== 'general') {
      setPageChildId(activeChildIndex);
    }
  }, [activeChildIndex]);

  const [query, setQuery] = useState('');
  const [followUpText, setFollowUpText] = useState('');
  const [otherClarificationMap, setOtherClarificationMap] = useState<Record<string, string>>({});
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loading, setLoading] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);
  const [isListening, setIsListening] = useState(false);

  const inputRef = useRef<HTMLTextAreaElement>(null);
  const followUpInputRef = useRef<HTMLTextAreaElement>(null);
  const searchFormRef = useRef<HTMLDivElement>(null);
  const responseContainerRef = useRef<HTMLDivElement>(null);
  const recognitionRef = useRef<any>(null);

  // Dynamic Child Profile or General Mode for AI Assistant
  const isGeneralMode = pageChildId === 'general';
  const activeChild = isGeneralMode ? undefined : (childProfiles.find(cp => cp.id === pageChildId) || childProfiles[0]);
  const parentName = isAccountUser
    ? (profile?.parentName || profile?.firstName || profile?.name || profile?.username || 'Parent')
    : normalizeGuestParentName(profile?.parentName || profile?.firstName || profile?.name || (typeof window !== 'undefined' ? localStorage.getItem('parent_name') : null));
  const rawChildName = activeChild?.name || profile?.babyName || profile?.childName;
  const childName = isGeneralMode
    ? 'your child'
    : (isAccountUser ? (rawChildName || 'Child') : (pageChildId === 2 ? normalizeGuestChild2Name(rawChildName) : normalizeGuestChild1Name(rawChildName)));
  const childAge = isGeneralMode
    ? 'All Ages'
    : (activeChild?.age || profile?.babyAge || (isAccountUser ? 'Age not set' : (pageChildId === 2 ? '3 Months' : '2 Years 6 Months')));

  // Accurate age calculation for stage determination
  const childAgeMonths = useMemo(() => {
    if (isGeneralMode) return 30;
    return getChildAgeInMonths(activeChild?.birthDate, childAge, childName, pageChildId as number);
  }, [isGeneralMode, activeChild?.birthDate, childAge, childName, pageChildId]);

  const isInfant = !isGeneralMode && childAgeMonths < 12;

  const starterTopics = useMemo(() => {
    return getAgeSpecificTopics(childName, childAge, activeChild?.birthDate, pageChildId);
  }, [childName, childAge, activeChild?.birthDate, pageChildId]);

  // Voice speech-to-text integration
  useEffect(() => {
    const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (SpeechRecognition) {
      const recognition = new SpeechRecognition();
      recognition.continuous = false;
      recognition.interimResults = false;
      recognition.lang = 'en-US';

      recognition.onresult = (event: any) => {
        const transcript = event.results[0]?.[0]?.transcript;
        if (transcript) {
          if (hasSearched) {
            setFollowUpText(prev => (prev ? `${prev} ${transcript}` : transcript));
          } else {
            setQuery(prev => (prev ? `${prev} ${transcript}` : transcript));
          }
          playSound('pop');
        }
        setIsListening(false);
      };

      recognition.onerror = () => {
        setIsListening(false);
      };

      recognition.onend = () => {
        setIsListening(false);
      };

      recognitionRef.current = recognition;
    }
  }, [hasSearched]);

  const toggleVoiceInput = () => {
    if (!recognitionRef.current) {
      alert("Voice input is not supported in this browser. Please use keyboard input.");
      return;
    }
    if (isListening) {
      recognitionRef.current.stop();
      setIsListening(false);
    } else {
      try {
        recognitionRef.current.start();
        setIsListening(true);
        playSound('glass');
      } catch (err) {
        setIsListening(false);
      }
    }
  };

  // Auto-run query if coming from another page with initialQuery param
  useEffect(() => {
    const initQ = searchParams.get('initialQuery');
    if (initQ && initQ.trim()) {
      setQuery(initQ);
      handleExecuteQuery(initQ, []);
    }
  }, [searchParams]);

  const handleStartNewTopic = () => {
    playSound('pop');
    setQuery('');
    setFollowUpText('');
    setMessages([]);
    setHasSearched(false);

    if (searchParams.get('initialQuery')) {
      const newParams = new URLSearchParams(searchParams);
      newParams.delete('initialQuery');
      setSearchParams(newParams, { replace: true });
    }

    setTimeout(() => {
      if (searchFormRef.current) {
        searchFormRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
      } else {
        window.scrollTo({ top: 120, behavior: 'smooth' });
      }
      setTimeout(() => {
        inputRef.current?.focus();
      }, 200);
    }, 50);
  };

  const handleExecuteQuery = async (userPrompt: string, existingHistory: ChatMessage[]) => {
    const promptText = userPrompt.trim();
    if (!promptText || loading) return;

    playSound('glass');
    setLoading(true);
    setHasSearched(true);
    setQuery('');
    setFollowUpText('');

    const userMessage: ChatMessage = {
      id: `u_${Date.now()}`,
      role: 'user',
      content: promptText,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };

    const assistantPlaceholderId = `a_${Date.now()}`;
    const initialAssistantMessage: ChatMessage = {
      id: assistantPlaceholderId,
      role: 'assistant',
      content: '',
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      failedQuery: promptText,
    };

    const newMessagesList = [...existingHistory, userMessage, initialAssistantMessage];
    setMessages(newMessagesList);

    // Scroll to bottom of conversation
    setTimeout(() => {
      responseContainerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }, 100);

    // Responsible AI: Refuse sensitive personal info / credentials
    if (isPersonalInfoQuery(promptText)) {
      const piiNotice = getResponsibleAIRefusal(parentName, childName, childAge);
      setMessages(prev =>
        prev.map(m => m.id === assistantPlaceholderId ? { ...m, content: piiNotice } : m)
      );
      saveAISearchRecord(promptText, piiNotice);
      setLoading(false);
      playSound('pop');
      return;
    }

    // Build multi-turn conversational array for Gemini (preserve full substance across recent turns)
    const conversationHistoryForApi = existingHistory
      .filter(m => !m.isError && m.content)
      .slice(-9)
      .map(m => {
        if (m.role === 'assistant') {
          const cleanPrev = m.content
            .split('---RELATED_QUESTIONS---')[0]
            .split('---CLARIFICATION_OPTIONS---')[0]
            .trim();
          const trimmed = cleanPrev.length > 1600 ? cleanPrev.slice(0, 1600) + '...' : cleanPrev;
          return { role: m.role, content: trimmed };
        }
        return { role: m.role, content: m.content };
      });
    conversationHistoryForApi.push({ role: 'user', content: promptText });

    const dietaryContext = getChildDietaryContext({
      childId: pageChildId,
      isAccountUser,
      profile,
      childName,
      childAge,
    });

    let accumulatedText = '';
    let lastUpdate = 0;
    let updateTimer: any = null;

    const flushTextToState = (text: string) => {
      setMessages(prev =>
        prev.map(m => m.id === assistantPlaceholderId ? { ...m, content: text, isError: false } : m)
      );
    };

    const abortController = new AbortController();
    const timeoutId = setTimeout(() => {
      abortController.abort();
    }, 45000); // 45-second stream budget for Search-grounded Gemini 4 responses & retries

    let parsedServerErrorTitle = 'Connection delay encountered';
    let parsedServerErrorMessage = 'We were unable to complete the response due to a momentary network delay. Tap below to continue smoothly.';

    try {
      const response = await fetch('/api/ai-assistant', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        signal: abortController.signal,
        body: JSON.stringify({
          query: promptText,
          messages: conversationHistoryForApi,
          parentName,
          childName,
          childAge,
          isGeneralMode,
          dietaryContext,
          isFollowUp: existingHistory.length > 0,
          languagePromptModifier: getAIPromptModifier(),
        }),
      });

      if (!response.ok || !response.body) {
        try {
          const contentType = response.headers.get('content-type') || '';
          if (contentType.includes('application/json')) {
            const errBody = await response.json();
            if (errBody?.error) parsedServerErrorMessage = String(errBody.error);
            if (errBody?.errorCode === 'RESOURCE_EXHAUSTED' || response.status === 429) {
              parsedServerErrorTitle = 'AI Quota Limit Reached';
            } else if (errBody?.errorCode === 'UNAVAILABLE') {
              parsedServerErrorTitle = 'AI Service Temporarily Busy';
            } else if (errBody?.errorCode === 'API_KEY_INVALID' || response.status === 403) {
              parsedServerErrorTitle = 'API Key Verification Needed';
            }
          }
        } catch {
          // keep default message if non-JSON error body
        }
        throw new Error(`AI service responded with HTTP ${response.status}`);
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let isFirstChunk = true;
      let isHtmlErrorPayload = false;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        const chunk = decoder.decode(value, { stream: true });
        if (chunk) {
          // Detect and discard raw HTML server error pages (504/502 gateway timeouts)
          if (isFirstChunk) {
            const trimmed = chunk.trim().toLowerCase();
            if (trimmed.startsWith('<!doctype') || trimmed.startsWith('<html') || trimmed.startsWith('<head')) {
              isHtmlErrorPayload = true;
              break;
            }
            playSound('pop');
            isFirstChunk = false;
          }

          accumulatedText += chunk;
          
          // Throttled UI update for smooth real-time rendering
          const now = Date.now();
          if (now - lastUpdate > 60) {
            lastUpdate = now;
            flushTextToState(accumulatedText);
          } else if (!updateTimer) {
            updateTimer = setTimeout(() => {
              flushTextToState(accumulatedText);
              updateTimer = null;
            }, 60);
          }
        }
      }

      clearTimeout(timeoutId);
      if (updateTimer) clearTimeout(updateTimer);

      if (isHtmlErrorPayload || !accumulatedText.trim()) {
        throw new Error("Invalid or empty response payload");
      }

      // Synchronously flush the final text so no chunk is ever dropped
      flushTextToState(accumulatedText);

      // Save valid record
      saveAISearchRecord(promptText, accumulatedText);
      void trackFeatureAction('AI Assistant', 'AI Question Answered', 'ai');
    } catch (err: any) {
      clearTimeout(timeoutId);
      if (updateTimer) clearTimeout(updateTimer);

      console.warn("AI Assistant streaming interrupted:", err);

      // If substantial valid content already streamed before interruption, keep it rather than discarding
      if (accumulatedText.trim().length > 80) {
        flushTextToState(accumulatedText);
        saveAISearchRecord(promptText, accumulatedText);
      } else {
        // Render the Smart Retry Card without raw HTML code glitches
        setMessages(prev =>
          prev.map(m =>
            m.id === assistantPlaceholderId
              ? {
                  ...m,
                  content: '',
                  isError: true,
                  errorTitle: parsedServerErrorTitle,
                  errorMessage: parsedServerErrorMessage,
                  failedQuery: promptText,
                }
              : m
          )
        );
      }
      playSound('pop');
    } finally {
      clearTimeout(timeoutId);
      if (updateTimer) clearTimeout(updateTimer);
      setLoading(false);
    }
  };

  const handleRetry = (failedQuery?: string) => {
    if (!failedQuery) return;
    // Strip the failed assistant message and re-run
    const cleanHistory = messages.filter(m => !m.isError && m.content);
    // Remove the last user message if it was the failed query
    if (cleanHistory.length > 0 && cleanHistory[cleanHistory.length - 1].content === failedQuery) {
      cleanHistory.pop();
    }
    handleExecuteQuery(failedQuery, cleanHistory);
  };

  return (
    <div className="w-full max-w-full mx-auto py-2 sm:py-4 px-2 sm:px-4 lg:px-6 text-center">
      {/* AI Powered Parenting Header */}
      <div className="flex flex-col items-center justify-center text-center space-y-2 mb-6">
        <div className="inline-flex items-center gap-2 px-3.5 py-1 rounded-full bg-gradient-to-r from-indigo-500/15 via-purple-500/15 to-pink-500/15 border border-indigo-500/30 text-indigo-300 text-xs font-black uppercase tracking-wider shadow-sm">
          <Sparkles className="w-3.5 h-3.5 text-indigo-400 animate-pulse" />
          <span className="notranslate" translate="no">{t('aiPoweredParenting') || 'AI Powered Parenting'}</span>
        </div>

        <h1 className="text-2xl sm:text-4xl md:text-5xl font-sans font-black tracking-tight leading-tight px-2">
          <span className="notranslate text-white" translate="no">{t('howCanHelp') || 'How can we help'} </span>
          <span className="notranslate italic font-serif bg-gradient-to-r from-teal-300 via-indigo-300 to-pink-400 bg-clip-text text-transparent" translate="no">
            {t('today') || 'today?'}
          </span>
        </h1>

        {/* Child Profile & General Selector (Scoped to AI Assistant) */}
        <div className="flex flex-col items-center justify-center gap-3 pt-2 w-full max-w-4xl mx-auto">
          <ChildProfileSelector
            selectedChildId={pageChildId}
            onSelectChild={(id) => setPageChildId(id)}
            sectionContextName="AI Assistant"
            allowGeneral={true}
          />

          {hasSearched && (
            <div className="flex items-center justify-center pt-1">
              <button
                onClick={handleStartNewTopic}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-indigo-500/20 hover:bg-indigo-500/30 border border-indigo-500/40 text-indigo-300 hover:text-white text-xs font-bold transition-all cursor-pointer active:scale-95 shadow-sm"
                title="Start a new conversation topic and reset history"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span className="notranslate" translate="no">{t('newTopic') || 'New Topic'}</span>
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Main Omnibox (Always Available on Empty State) */}
      {!hasSearched && (
        <div id="ask-ai-search-bar" ref={searchFormRef} className="relative group max-w-4xl mx-auto mb-8 text-left">
          <div className="relative rounded-3xl bg-[#090f1f]/80 border-2 border-indigo-500/30 focus-within:border-indigo-400 focus-within:ring-4 focus-within:ring-indigo-500/20 transition-all shadow-2xl p-3 sm:p-4 backdrop-blur-xl">
            <div className="flex items-start gap-3">
              <div className="text-indigo-400 pt-1.5 shrink-0">
                <Search className="w-5 h-5" />
              </div>
              <textarea
                ref={inputRef}
                rows={2}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    if (query.trim() && !loading) {
                      handleExecuteQuery(query, []);
                    }
                  }
                }}
                placeholder={
                  isGeneralMode
                    ? `Ask any general parenting, nutrition, sleep, health, or milestone question - e.g. "What are healthy iron-rich Indian snacks?" or "What are the first-aid steps for choking?"`
                    : isInfant
                    ? `Ask any question about ${childName} (${childAge || '3 Months'}) - e.g. "What is an ideal wake window for a 3-month-old?" or "How to soothe evening colic & trapped gas?"`
                    : `Ask any question about ${childName} (${childAge || '2 yrs 6 mos'}) - e.g. "What calming scripts work best during a public tantrum?" or "Sensory meltdown vs boundary tantrum"`
                }
                className="w-full bg-transparent border-none text-sm sm:text-base md:text-lg text-white focus:outline-none resize-none placeholder:text-slate-500 leading-relaxed min-h-[56px]"
              />
            </div>

            <div className="flex items-center justify-between gap-2.5 pt-3 mt-2 border-t border-white/10">
              <span className="text-[11px] text-slate-400 font-medium hidden sm:inline">
                Press <strong>Enter</strong> to submit · <strong>Shift+Enter</strong> for line break
              </span>
              <div className="flex items-center gap-2 ml-auto">
                <VoiceDictationButton
                  language={language}
                  label="Live Transcribe"
                  onTranscript={(spoken) => setQuery((prev) => (prev ? `${prev} ${spoken}` : spoken))}
                />

                <button
                  type="button"
                  onClick={() => handleExecuteQuery(query, [])}
                  disabled={loading || !query.trim()}
                  className="px-5 py-2.5 bg-gradient-to-r from-indigo-500 via-purple-500 to-pink-500 hover:opacity-90 disabled:opacity-40 text-white rounded-xl font-black text-xs sm:text-sm transition-all shadow-lg shadow-indigo-500/25 active:scale-95 cursor-pointer flex items-center gap-2"
                >
                  {loading ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span className="notranslate" translate="no">{t('thinking') || 'Thinking...'}</span>
                    </>
                  ) : (
                    <>
                      <span className="notranslate" translate="no">{t('askAI') || 'Ask Tricky Toddlers'}</span>
                      <ArrowRight className="w-4 h-4" />
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Categorized Starter Suggestion Cards (Compact size, text-fitted, 9 age-matched questions) */}
      {!hasSearched && (
        <div className="max-w-5xl mx-auto mb-10 text-left">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3.5 px-1">
            <span className="text-xs font-black uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-indigo-400" />
              <span>
                {isGeneralMode
                  ? 'Explore Everyday Parenting Topics (General)'
                  : `Explore Everyday Topics for ${childName} (${childAge})`}
              </span>
            </span>
            <span className="text-[11px] font-bold text-indigo-300 bg-indigo-500/15 border border-indigo-500/30 px-2.5 py-0.5 rounded-full">
              {isGeneralMode ? `${starterTopics.length} General Questions` : `${starterTopics.length} Age-Matched Questions`}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 sm:gap-2.5">
            {starterTopics.map((topic, idx) => (
              <motion.button
                key={`${pageChildId}-${idx}`}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: idx * 0.02 }}
                onClick={() => handleExecuteQuery(topic.query, [])}
                className={`p-2.5 sm:px-3 sm:py-2 rounded-xl border text-left transition-all active:scale-[0.98] hover:scale-[1.01] cursor-pointer shadow-sm group flex items-center justify-between gap-2 ${topic.color} hover:bg-white/[0.08] min-h-[50px]`}
              >
                <div className="min-w-0 flex-1">
                  <span className="text-[9px] font-black uppercase tracking-wider opacity-75 block truncate">
                    {topic.badge}
                  </span>
                  <div className="text-[11.5px] sm:text-xs font-semibold text-white group-hover:text-indigo-200 transition-colors leading-snug line-clamp-2 mt-0.5">
                    {topic.title}
                  </div>
                </div>
                <div className="w-5 h-5 rounded-md bg-white/10 group-hover:bg-white/20 flex items-center justify-center shrink-0 transition-colors">
                  <ChevronRight className="w-3 h-3 text-white/80 group-hover:text-white group-hover:translate-x-0.5 transition-transform" />
                </div>
              </motion.button>
            ))}
          </div>
        </div>
      )}

      {/* Multi-Turn Continuous Conversation Feed */}
      <AnimatePresence mode="wait">
        {hasSearched && (
          <motion.div
            ref={responseContainerRef}
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            className="w-full max-w-5xl mx-auto text-left space-y-6 mb-8"
          >
            {messages.map((msg, index) => {
              if (msg.role === 'user') {
                return (
                  <div key={msg.id} className="flex justify-end">
                    <div className="max-w-2xl bg-gradient-to-r from-indigo-600 to-indigo-700 text-white px-5 py-3.5 rounded-3xl rounded-tr-sm shadow-xl border border-indigo-400/20">
                      <div className="flex items-center justify-between gap-3 mb-1 text-[10px] text-indigo-200 font-bold uppercase tracking-wider">
                        <span className="flex items-center gap-1.5">
                          <User className="w-3 h-3" />
                          <span>{parentName}</span>
                        </span>
                        <span>{msg.timestamp}</span>
                      </div>
                      <p className="text-sm sm:text-base font-medium leading-relaxed">
                        {msg.content}
                      </p>
                    </div>
                  </div>
                );
              }

              // Assistant Message Turn (index === 1 is the first assistant response in a new conversation; index > 1 is a follow-up turn)
              const isFirstAssistantTurn = index <= 1;
              const isCurrentlyStreamingThisTurn = loading && index === messages.length - 1;
              const parsed = parseAIResponse(
                msg.content,
                isFirstAssistantTurn,
                parentName,
                msg.failedQuery || '',
                isCurrentlyStreamingThisTurn
              );

              return (
                <div key={msg.id} className="flex items-start gap-3.5">
                  <div className="w-9 h-9 rounded-2xl bg-gradient-to-br from-indigo-500 to-purple-600 flex items-center justify-center text-white shrink-0 shadow-lg shadow-indigo-500/20 mt-1">
                    <Sparkles className="w-5 h-5" />
                  </div>

                  <div className="flex-1 bg-[#090f1f]/90 border border-white/10 rounded-3xl p-5 sm:p-7 shadow-2xl relative overflow-hidden backdrop-blur-xl">
                    <div className="flex items-center justify-between gap-2 pb-3 mb-4 border-b border-white/10 text-xs text-slate-400">
                      <span className="font-bold text-indigo-300 flex items-center gap-1.5">
                        <Baby className="w-3.5 h-3.5 text-indigo-400" />
                        <span>
                          {isGeneralMode
                            ? 'General Parenting & Pediatric Guidance'
                            : `Guidance for ${childName} (${childAge})`}
                        </span>
                      </span>
                      <span className="text-[10px]">{msg.timestamp}</span>
                    </div>

                    {/* Loading State */}
                    {!msg.content && loading && !msg.isError && (
                      <div className="flex items-center gap-3 text-indigo-300 py-6 animate-pulse">
                        <Loader2 className="w-5 h-5 animate-spin text-indigo-400" />
                        <span className="text-sm font-bold">
                          Evaluating developmental guidance for {childName}...
                        </span>
                      </div>
                    )}

                    {/* Smart Retry Card on Interruption/Error (Zero HTML code glitch) */}
                    {msg.isError && (
                      <div className="p-5 rounded-2xl bg-rose-500/10 border border-rose-500/30 text-slate-200 space-y-3">
                        <div className="flex items-center gap-2.5 text-rose-300 font-bold text-sm">
                          <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
                          <span>{msg.errorTitle || 'Connection delay encountered'}</span>
                        </div>
                        <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
                          {msg.errorMessage || 'We were unable to complete the response due to a momentary network delay. Tap below to continue smoothly.'}
                        </p>
                        <button
                          onClick={() => handleRetry(msg.failedQuery)}
                          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-rose-500 hover:bg-rose-600 text-white font-bold text-xs uppercase tracking-wider transition-all shadow-md active:scale-95 cursor-pointer"
                        >
                          <RefreshCw className="w-3.5 h-3.5" />
                          <span>Retry this question</span>
                        </button>
                      </div>
                    )}

                    {/* Empty Content Fallback (Never show a blank card) */}
                    {!msg.content && !loading && !msg.isError && (
                      <div className="p-5 rounded-2xl bg-indigo-500/10 border border-indigo-500/30 text-slate-200 space-y-3">
                        <div className="flex items-center gap-2 text-indigo-300 font-bold text-sm">
                          <Sparkles className="w-4 h-4 text-indigo-400" />
                          <span>Personalized Guidance for {childName}</span>
                        </div>
                        <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
                          Tap below to load the guidance for this question.
                        </p>
                        <button
                          onClick={() => handleRetry(msg.failedQuery)}
                          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-xs uppercase tracking-wider transition-all shadow-md active:scale-95 cursor-pointer"
                        >
                          <RefreshCw className="w-3.5 h-3.5" />
                          <span>Load Guidance Now</span>
                        </button>
                      </div>
                    )}

                    {/* Clean Markdown Response */}
                    {parsed.cleanContent && (
                      <div className="prose prose-invert max-w-none text-slate-100 leading-7 font-sans text-[15px] sm:text-base space-y-4">
                        <Markdown
                          remarkPlugins={[remarkGfm]}
                          components={{
                            h1: ({ children }) => (
                              <h1 className="text-lg sm:text-xl font-black text-white mt-8 mb-4 pt-6 border-t border-white/15 first:mt-1 first:pt-0 first:border-t-0 tracking-tight leading-snug">
                                {children}
                              </h1>
                            ),
                            h2: ({ children }) => (
                              <h2 className="text-base sm:text-lg font-extrabold text-indigo-200 mt-8 mb-4 pt-6 border-t border-white/15 first:mt-1 first:pt-0 first:border-t-0 tracking-tight leading-snug">
                                {children}
                              </h2>
                            ),
                            h3: ({ children }) => (
                              <h3 className="text-base sm:text-lg font-extrabold text-emerald-300 mt-8 mb-4 pt-6 border-t border-white/15 first:mt-1 first:pt-0 first:border-t-0 tracking-tight leading-snug">
                                {children}
                              </h3>
                            ),
                            h4: ({ children }) => (
                              <h4 className="text-sm sm:text-base font-bold text-amber-200 mt-6 mb-2.5 tracking-tight leading-snug">
                                {children}
                              </h4>
                            ),
                            p: ({ children }) => (
                              <p className="mb-4 last:mb-0 text-slate-100 leading-7">
                                {children}
                              </p>
                            ),
                            ul: ({ children }) => (
                              <ul className="list-disc pl-5 sm:pl-6 my-4 space-y-3.5 text-slate-100 leading-7">
                                {children}
                              </ul>
                            ),
                            ol: ({ children }) => (
                              <ol className="list-decimal pl-5 sm:pl-6 my-4 space-y-3.5 text-slate-100 leading-7">
                                {children}
                              </ol>
                            ),
                            li: ({ children }) => (
                              <li className="text-slate-100 leading-7 pl-1 marker:text-indigo-400">
                                {children}
                              </li>
                            ),
                            hr: () => <hr className="my-7 border-white/15" />,
                            strong: ({ children }) => <strong className="font-bold text-white">{children}</strong>,
                            a: ({ href, children }) => (
                              <a
                                href={href}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-cyan-300 hover:text-cyan-200 underline decoration-cyan-400/50 hover:decoration-cyan-300 font-semibold transition-colors"
                              >
                                {children}
                              </a>
                            ),
                            table: ({ children }) => (
                              <div className="overflow-x-auto my-6 rounded-2xl border border-indigo-500/30 bg-[#090f1f]/95 shadow-xl shadow-black/40">
                                <table className="w-full text-left text-xs sm:text-sm border-collapse min-w-[540px]">{children}</table>
                              </div>
                            ),
                            thead: ({ children }) => (
                              <thead className="bg-gradient-to-r from-indigo-950/90 via-purple-950/70 to-slate-900/90 border-b border-indigo-500/30">
                                {children}
                              </thead>
                            ),
                            th: ({ children }) => (
                              <th className="p-3.5 sm:p-4 text-indigo-200 font-extrabold text-xs sm:text-sm tracking-wide border-r border-white/10 last:border-r-0">
                                {children}
                              </th>
                            ),
                            tbody: ({ children }) => (
                              <tbody className="divide-y divide-white/10">
                                {children}
                              </tbody>
                            ),
                            tr: ({ children }) => (
                              <tr className="hover:bg-white/[0.04] transition-colors">
                                {children}
                              </tr>
                            ),
                            td: ({ children }) => (
                              <td className="p-3.5 sm:p-4 border-r border-white/10 last:border-r-0 text-slate-200 text-xs sm:text-sm leading-relaxed align-top">
                                {children}
                              </td>
                            ),
                            blockquote: ({ children }) => (
                              <blockquote className="my-5 p-4 rounded-xl bg-indigo-500/10 border border-indigo-500/30 text-indigo-100 italic font-medium leading-7">
                                {children}
                              </blockquote>
                            ),
                          }}
                        >
                          {parsed.cleanContent}
                        </Markdown>

                        {loading && index === messages.length - 1 && (
                          <span className="inline-block w-2 h-4 bg-indigo-400 animate-pulse ml-1 align-middle" />
                        )}

                        {/* Prominent Emergency First Aid Card when Choking or Severe Illness is Detected */}
                        {(() => {
                          const prevUserMsg = index > 0 && messages[index - 1]?.role === 'user' ? messages[index - 1].content : '';
                          const queryTextToCheck = msg.failedQuery || prevUserMsg || '';
                          const emergencyInfo = detectEmergencyCondition(queryTextToCheck, msg.content);
                          if (!emergencyInfo.isEmergency) return null;

                          const isChoking = emergencyInfo.type === 'choking';
                          const pediatricianPhone = profile?.pediatricianPhone || '108';

                          return (
                            <div className="mt-6 rounded-2xl border-2 border-rose-500/70 bg-gradient-to-br from-rose-950/90 via-[#1f0913]/95 to-slate-950 p-4 sm:p-6 shadow-2xl shadow-rose-500/20 space-y-4">
                              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-rose-500/30 pb-3.5">
                                <div className="flex items-center gap-3">
                                  <div className="w-11 h-11 rounded-2xl bg-rose-500/25 border border-rose-400/50 flex items-center justify-center text-rose-300 shrink-0 shadow-inner">
                                    <HeartPulse className="w-6 h-6 text-rose-400 animate-pulse" />
                                  </div>
                                  <div>
                                    <div className="flex items-center gap-2 flex-wrap">
                                      <span className="px-2.5 py-0.5 rounded-full bg-rose-500 text-white text-[10px] font-black uppercase tracking-widest">
                                        Urgent Action Required
                                      </span>
                                      <span className="text-[11px] font-bold text-rose-300">
                                        Indian IAP Emergency Protocol
                                      </span>
                                    </div>
                                    <h3 className="text-base sm:text-lg font-black text-white tracking-tight mt-0.5">
                                      Emergency First Aid
                                    </h3>
                                  </div>
                                </div>

                                <div className="flex flex-wrap items-center gap-2">
                                  <a
                                    href={`tel:${pediatricianPhone}`}
                                    onClick={() => playSound('pop')}
                                    className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-rose-500 hover:bg-rose-400 text-white font-black text-xs sm:text-sm uppercase tracking-wider shadow-lg shadow-rose-500/30 transition-all active:scale-95 cursor-pointer no-underline"
                                  >
                                    <PhoneCall className="w-4 h-4" />
                                    <span>Call Pediatrician</span>
                                  </a>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      playSound('click');
                                      navigate('/?tab=pediatric&sub=consults');
                                    }}
                                    className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 border border-white/20 text-white font-bold text-xs transition-all active:scale-95 cursor-pointer"
                                  >
                                    <Stethoscope className="w-3.5 h-3.5 text-rose-300" />
                                    <span>Pediatric Care Hub</span>
                                  </button>
                                </div>
                              </div>

                              <div className="space-y-2.5 text-xs sm:text-sm text-rose-100/95 leading-relaxed">
                                <p className="font-bold text-rose-200">
                                  {isChoking
                                    ? 'Immediate Choking & Airway Relief Steps (Do Not Delay):'
                                    : 'Immediate Severe Illness First-Aid Steps (While Contacting Your Doctor):'}
                                </p>
                                {isChoking ? (
                                  <ol className="list-decimal pl-5 space-y-1.5 text-slate-100">
                                    <li>
                                      <strong>5 Firm Back Blows:</strong> Position the child face-down along your forearm (for infants) or leaning forward (for toddlers/children) with head lower than chest, and deliver 5 firm blows between the shoulder blades with the heel of your hand.
                                    </li>
                                    <li>
                                      <strong>5 Chest or Abdominal Thrusts:</strong> For infants under 1 year, turn face-up and give 5 two-finger chest thrusts in the center of the breastbone. For children over 1 year, perform 5 quick inward-and-upward abdominal thrusts (Heimlich).
                                    </li>
                                    <li>
                                      <strong>Repeat 5 &amp; 5 Cycles &amp; Avoid Blind Finger Sweeps:</strong> Alternate 5 back blows and 5 thrusts until the object is expelled. Never sweep the mouth blindly unless you clearly see a loose object.
                                    </li>
                                  </ol>
                                ) : (
                                  <ol className="list-decimal pl-5 space-y-1.5 text-slate-100">
                                    <li>
                                      <strong>Airway &amp; Safe Positioning:</strong> Keep your child upright for breathing difficulty. If a seizure occurs, place them gently on their side (recovery position) on a flat surface and keep the mouth clear.
                                    </li>
                                    <li>
                                      <strong>Temperature &amp; Hydration Care:</strong> Dress in one light cotton layer and sponge gently with lukewarm water for high fever (never use ice water). Offer small sips of Indian IAP-approved ORS or breastmilk if awake and alert.
                                    </li>
                                    <li>
                                      <strong>Watch for Critical Red Flags:</strong> Seek immediate hospital care for chest retractions (ribs pulling in), blue lips, extreme drowsiness/lethargy, or fever in an infant under 3 months.
                                    </li>
                                  </ol>
                                )}
                              </div>

                              <div className="pt-2.5 border-t border-rose-500/25 flex flex-wrap items-center justify-between gap-2 text-[11px] text-rose-200/90 font-semibold">
                                <span>🚨 National Emergency Helpline: <strong>112</strong> · Ambulance: <strong>108 / 102</strong></span>
                                <span>Proceed to the nearest pediatric emergency hospital if symptoms persist.</span>
                              </div>
                            </div>
                          );
                        })()}

                        {/* In-Chat Responsible AI Trust Badges & Cloud TTS Playback */}
                        {!loading && (
                          <div className="mt-4 pt-3.5 border-t border-white/10 flex flex-wrap items-center justify-between gap-2 text-xs">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-[11px] font-bold">
                                <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                                <span>Verified against IAP Infant Guidelines</span>
                              </span>
                              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-indigo-500/10 border border-indigo-500/30 text-indigo-300 text-[11px] font-bold">
                                <CheckCircle2 className="w-3.5 h-3.5 text-indigo-400" />
                                <span>ICMR-NIN &amp; FSSAI Standards</span>
                              </span>
                            </div>
                            <CloudTTSButton text={parsed.cleanContent} language={language} />
                          </div>
                        )}
                      </div>
                    )}

                    {/* Ambiguity Clarification Options as Clickable Buttons */}
                    {parsed.clarificationOptions.length > 0 && (
                      <div className="mt-5 pt-4 border-t border-white/10 space-y-3">
                        <span className="text-xs font-bold uppercase tracking-wider text-amber-300 flex items-center gap-1.5">
                          <HelpCircle className="w-3.5 h-3.5 text-amber-400" />
                          <span>Tap your intended question:</span>
                        </span>

                        {/* Strictly vertical stack: one below the other even if small */}
                        <div className="flex flex-col gap-2.5 w-full">
                          {parsed.clarificationOptions.map((opt, oIdx) => (
                            <button
                              key={oIdx}
                              onClick={() => handleExecuteQuery(opt, messages.slice(0, index + 1))}
                              disabled={loading}
                              className="w-full text-left p-3.5 sm:p-4 rounded-xl sm:rounded-2xl bg-amber-500/10 hover:bg-amber-500/20 border border-amber-400/30 hover:border-amber-400/60 text-amber-100 hover:text-white font-medium text-xs sm:text-sm transition-all shadow-sm flex items-center justify-between gap-3 group active:scale-[0.99] cursor-pointer"
                            >
                              <span className="flex-1 leading-snug">{opt}</span>
                              <ChevronRight className="w-4 h-4 text-amber-400 shrink-0 group-hover:translate-x-1 transition-transform" />
                            </button>
                          ))}
                        </div>

                        {/* Other - text box for parent to write their own question for clarification */}
                        <div className="pt-2 w-full">
                          <div className="p-3.5 sm:p-4 rounded-2xl bg-[#090e1d]/90 border border-amber-400/35 focus-within:border-amber-400 focus-within:ring-2 focus-within:ring-amber-400/20 transition-all shadow-md">
                            <div className="flex items-center gap-2 mb-2 text-amber-300 font-bold text-xs uppercase tracking-wider">
                              <span className="px-2 py-0.5 rounded-md bg-amber-400/20 text-amber-300 text-[11px] font-black">
                                Other
                              </span>
                              <span>Write your own question for clarification:</span>
                            </div>
                            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
                              <input
                                type="text"
                                value={otherClarificationMap[msg.id] || ''}
                                onChange={(e) => setOtherClarificationMap(prev => ({ ...prev, [msg.id]: e.target.value }))}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    e.preventDefault();
                                    const val = (otherClarificationMap[msg.id] || '').trim();
                                    if (val && !loading) {
                                      handleExecuteQuery(val, messages.slice(0, index + 1));
                                      setOtherClarificationMap(prev => ({ ...prev, [msg.id]: '' }));
                                    }
                                  }
                                }}
                                placeholder={`Write your specific clarification or question for ${childName}...`}
                                disabled={loading}
                                className="flex-1 bg-white/5 border border-white/10 rounded-xl px-4 py-2.5 text-xs sm:text-sm text-white placeholder:text-slate-400 focus:outline-none focus:border-amber-400/60 transition-colors"
                              />
                              <button
                                type="button"
                                onClick={() => {
                                  const val = (otherClarificationMap[msg.id] || '').trim();
                                  if (val && !loading) {
                                    handleExecuteQuery(val, messages.slice(0, index + 1));
                                    setOtherClarificationMap(prev => ({ ...prev, [msg.id]: '' }));
                                  }
                                }}
                                disabled={loading || !(otherClarificationMap[msg.id] || '').trim()}
                                className="px-5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-40 disabled:cursor-not-allowed text-slate-950 font-black text-xs uppercase tracking-wider transition-all shadow-md active:scale-95 flex items-center justify-center gap-2 shrink-0 cursor-pointer"
                              >
                                <span>Submit</span>
                                <ArrowRight className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        </div>
                      </div>
                    )}

                    {/* Contextual Medical Disclaimer Note */}
                    {parsed.medicalDisclaimer && (
                      <div className="mt-4 p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-[11px] text-amber-200/90 flex items-start gap-2">
                        <Info className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                        <span>{parsed.medicalDisclaimer}</span>
                      </div>
                    )}

                    {/* Related Follow-Up Questions (Interactive Chips) */}
                    {parsed.relatedQuestions.length > 0 && !loading && (
                      <div className="mt-6 pt-4 border-t border-white/10 space-y-2.5">
                        <span className="text-xs font-bold uppercase tracking-wider text-indigo-300 flex items-center gap-1.5">
                          <Sparkles className="w-3.5 h-3.5 text-indigo-400" />
                          <span>Related questions parents ask:</span>
                        </span>
                        <div className="flex flex-col gap-2 w-full">
                          {parsed.relatedQuestions.map((qText, qIdx) => (
                            <button
                              key={qIdx}
                              onClick={() => handleExecuteQuery(qText, messages.slice(0, index + 1))}
                              disabled={loading}
                              className="w-full text-left p-3 rounded-xl bg-white/5 hover:bg-indigo-500/20 border border-white/10 hover:border-indigo-400/40 text-slate-200 hover:text-white text-xs font-medium transition-all active:scale-[0.99] cursor-pointer shadow-sm flex items-center justify-between gap-2.5 group"
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                <HelpCircle className="w-3.5 h-3.5 text-indigo-400 shrink-0 group-hover:scale-110 transition-transform" />
                                <span className="leading-snug">{qText}</span>
                              </div>
                              <ChevronRight className="w-3.5 h-3.5 text-indigo-400 shrink-0 group-hover:translate-x-1 transition-transform" />
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}

            {/* Conversation Follow-Up Omnibox (Docked at Bottom of Chat) */}
            <div className="pt-4">
              <div className="relative rounded-3xl bg-[#090f1f]/90 border border-indigo-500/30 focus-within:border-indigo-400 focus-within:ring-4 focus-within:ring-indigo-500/20 transition-all p-3 sm:p-4 shadow-2xl backdrop-blur-xl">
                <div className="flex items-start gap-3">
                  <div className="text-indigo-400 pt-1.5 shrink-0">
                    <MessageCircle className="w-5 h-5" />
                  </div>
                  <textarea
                    ref={followUpInputRef}
                    rows={2}
                    value={followUpText}
                    onChange={(e) => setFollowUpText(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        if (followUpText.trim() && !loading) {
                          handleExecuteQuery(followUpText, messages);
                        }
                      }
                    }}
                    placeholder={`Reply or ask follow-up for ${childName}... (e.g. "What if ${childName} refuses that?" or "How long should I wait?")`}
                    disabled={loading}
                    className="w-full bg-transparent border-none text-sm sm:text-base text-white placeholder:text-slate-500 focus:outline-none resize-none leading-relaxed min-h-[50px]"
                  />
                </div>

                <div className="flex items-center justify-between gap-2.5 pt-2.5 mt-2 border-t border-white/10">
                  <span className="text-[11px] text-slate-400 font-medium hidden sm:inline">
                    Conversation remembers context · Press <strong>Enter</strong> to send
                  </span>
                  <div className="flex items-center gap-2 ml-auto">
                    <VoiceDictationButton
                      language={language}
                      label="Live Transcribe"
                      onTranscript={(spoken) => setFollowUpText((prev) => (prev ? `${prev} ${spoken}` : spoken))}
                    />

                    <button
                      type="button"
                      onClick={() => handleExecuteQuery(followUpText, messages)}
                      disabled={loading || !followUpText.trim()}
                      className="px-5 py-2.5 bg-gradient-to-r from-indigo-500 via-purple-500 to-pink-500 hover:opacity-90 disabled:opacity-40 text-white rounded-xl font-bold text-xs sm:text-sm transition-all shadow-lg shadow-indigo-500/25 active:scale-95 cursor-pointer flex items-center gap-2"
                    >
                      {loading ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" />
                          <span>Sending...</span>
                        </>
                      ) : (
                        <>
                          <span>Send</span>
                          <Send className="w-3.5 h-3.5" />
                        </>
                      )}
                    </button>
                  </div>
                </div>
              </div>
            </div>

            {/* Bottom Actions: Clear / New Topic */}
            <div className="flex items-center justify-between pt-2 px-1 text-xs text-slate-400">
              <button
                onClick={handleStartNewTopic}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-white/5 hover:bg-white/15 border border-white/10 text-slate-300 hover:text-white font-bold transition-all cursor-pointer active:scale-95"
              >
                <RotateCcw className="w-3.5 h-3.5 text-indigo-400" />
                <span>Start New Topic</span>
              </button>

              <span className="italic text-[11px] text-slate-400">
                Pediatric guidance aligned with Indian IAP, ICMR-NIN &amp; FSSAI
              </span>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
