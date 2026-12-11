import React, { useState, useEffect, useRef, useMemo } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { 
  Search, Sparkles, Loader2, Baby, MessageCircle, 
  HelpCircle, ChevronRight, RotateCcw, Send, User, 
  Mic, MicOff, RefreshCw, AlertTriangle, ShieldCheck,
  CheckCircle2, Info, ArrowRight, BookOpen, Check,
  PhoneCall, Stethoscope, HeartPulse, ImagePlus, FileText, X
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { useAuth, normalizeGuestParentName, normalizeGuestChild1Name, normalizeGuestChild2Name, parseLocalBirthDate } from '../lib/AuthContext';
import { useLanguage } from '../lib/LanguageContext';
import { playSound } from '../lib/sounds';
import { ChildProfileSelector } from './ChildProfileSelector';
import { VoiceDictationButton, CloudTTSButton } from './VoiceDictationButton';
import { ConversationReferencesAndExplainability, QuestionReferencesPayload } from './ConversationReferencesAndExplainability';
import { 
  saveAISearchRecord, 
  isPersonalInfoQuery, 
  getResponsibleAIRefusal, 
  getHowICanSupportYou 
} from '../lib/aiHistory';
import { trackFeatureAction } from '../lib/analyticsTracker';
import { getChildDietaryContext } from '../lib/childDietaryContext';

interface ChatAttachment {
  id: string;
  name: string;
  mimeType: string;
  sizeLabel: string;
  isImage: boolean;
  previewUrl?: string;
  dataBase64?: string;
  textContent?: string;
}

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: string;
  attachments?: ChatAttachment[];
  isError?: boolean;
  errorTitle?: string;
  errorMessage?: string;
  failedQuery?: string;
  failedAttachments?: ChatAttachment[];
  references?: QuestionReferencesPayload | null;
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
  const severeIllnessRegex = /\b(high\s+fever|severe\s+fever|10[2345](\.\d+)?\s*(f|°f|degree|temp|fever)|fever\s+(of\s+|above\s+|over\s+)?10[2345]|trouble\s+breathing|difficulty\s+breathing|breathing\s+difficulty|not\s+breathing|can'?t\s+breathe|cannot\s+breathe|(?:not\s+able|unable|struggling|hard)\s+to\s+breathe|fast\s+breathing|stridor|blue\s+lips|turning\s+blue|cyanosis|ribs\s+pulling\s+in|chest\s+retractions|seizure|seizures|convulsion|convulsions|febrile\s+fits|epileptic\s+fits|having\s+fits\s+and\s+shaking|unresponsive|unconscious|fainted|lethargic\s+and\s+limp|severe\s+dehydration|sunken\s+fontanelle|sunken\s+eyes|projectile\s+vomiting|vomiting\s+blood|blood\s+in\s+(stool|vomit)|anaphylaxis|swollen\s+tongue|head\s+injury\s+vomiting|poison|drank\s+cleaner|swallowed\s+medicine)\b|तेज\s+बुखार|सांस\s+लेने\s+में\s+तकलीफ|दौरे\s+पड़ना|बेहोश|अचेत|கடுமையான\s+காய்ச்சல்|மூச்சு\s+விட\s+சிரமம்|வலிப்பு|மயக்கம்|తీవ్రమైన\s+జ్వరం|శ్వాస\s+తీసుకోవడంలో\s+ఇబ్బంది|మూర్ఛ|ತೀವ್ರ\s+ಜ್ವರ|ಉಸಿರಾಟದ\s+ತೊಂದರೆ|ಮೂರ್ಛೆ|കടുത്ത\s+പനി|ശ്വാസതടസ്സം|അപസ്മാരം|तीव्र\s+ताप|श्वास\s+घेण्यास\s+त्रास|प्रचंड\s+ताप|ભારે\s+તાવ|શ્વાસ\s+લેવામાં\s+તકલીફ|প্রচণ্ড\s+জ্বর|শ্বাসকষ্ট|ਤੇਜ਼\s+ਬੁਖਾਰ|ਸਾਹ\s+ਲੈਣ\s+ਵਿੱਚ\s+ਤਕਲੀਫ਼/i;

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

function parseAIResponse(
  rawText: string,
  isFirstTurn: boolean = true,
  parentName: string = 'Parent',
  queryContext: string = '',
  isStreaming: boolean = false,
  language: string = 'en'
): ParsedResponse {
  if (!rawText) {
    return { cleanContent: '', clarificationOptions: [], relatedQuestions: [] };
  }

  let text = rawText;
  let clarificationOptions: string[] = [];
  let relatedQuestions: string[] = [];
  let medicalDisclaimer: string | undefined = undefined;

  if (isStreaming) {
    text = text.replace(/\n*-{1,3}(?:[RC][A-Z_-]*)?$/, '');
  }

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

  // Extract Related Questions delimiter (and ignore appended inline ref blocks since dedicated card renders them)
  if (text.includes('---RELATED_QUESTIONS---')) {
    const parts = text.split('---RELATED_QUESTIONS---');
    text = parts[0].trim();
    let questionsBlock = parts[1] || '';
    const refLinkMarkerMatch = questionsBlock.match(/\n*(###\s*(?:🔗|📚|🧠)?\s*(?:Top References|Reference Links|Explainability(?:\s*&\s*Reference Links)?)[\s\S]*)$/i);
    if (refLinkMarkerMatch) {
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

  // Robust Markdown Heading, Callout & Table Normalization
  text = text.replace(/([^\n])\s*(>\s*💡)/g, '$1\n\n$2');
  text = text.replace(/([^\n])\s*(#{2,4}\s+)/g, '$1\n\n$2');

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

  // 6. Enforce First-Conversation vs Follow-Up Language-Appropriate Greeting Rule
  const pName = (parentName || 'Parent').trim();
  const escapedName = pName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const isEnglishLang = !language || language === 'en';

  if (isEnglishLang) {
    text = text
      .replace(/\bNamaste\b/g, 'Hello')
      .replace(/\bnamaste\b/g, 'hello')
      .replace(/(^|[\s,"'“‘(])(beta)\b(?!\s*-|\s+(?:carotene|glucan|blockers?|cells?|test|version))/gi, (_m, prefix: string, word: string) =>
        prefix + (word[0] === word[0].toUpperCase() ? 'Dear' : 'dear')
      )
      .replace(/(^|[\s,"'“‘(])(beti)\b/gi, (_m, prefix: string, word: string) =>
        prefix + (word[0] === word[0].toUpperCase() ? 'Dear' : 'dear')
      );
  }

  if (isFirstTurn) {
    if (isEnglishLang) {
      // First conversation turn in English: normalize greeting to "Hello <Parent>! "
      const firstTurnGreetRegex = new RegExp(
        `^(?:Namaste[,\\s]*${escapedName}[!,.\\s]*|Hello[,\\s]*${escapedName}[!,.\\s]*|Hi[,\\s]*${escapedName}[!,.\\s]*|${escapedName}[,!\\s]+)`,
        'i'
      );
      if (firstTurnGreetRegex.test(text)) {
        text = text.replace(firstTurnGreetRegex, () => `Hello ${pName}! `);
        const prefix = `Hello ${pName}! `;
        if (text.startsWith(prefix) && text.length > prefix.length) {
          const nextChar = text.charAt(prefix.length);
          if (/[a-z]/.test(nextChar)) {
            text = prefix + nextChar.toUpperCase() + text.slice(prefix.length + 1);
          }
        }
      } else if (!text.startsWith('#') && text.length > 20 && !/^(?:hello|hi)\b/i.test(text)) {
        text = `Hello ${pName}! ${text}`;
      }
    }
  } else {
    // Follow-up conversation turn: NEVER repeat greeting; start cleanly with parent's name
    const followUpGreetRegex = new RegExp(
      `^(?:Namaste[,\\s]*${escapedName}[!,.\\s]*|Hello[,\\s]*${escapedName}[!,.\\s]*|Hi[,\\s]*${escapedName}[!,.\\s]*|Namaste[!,.\\s]+|Hello[!,.\\s]+|Hi[!,.\\s]+)`,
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

  // 7. Strip any legacy inline References/Explainability markdown tail so dedicated split cards render cleanly without duplication
  text = text
    .replace(/\n*###\s*(?:🔗|📚|🧠)?\s*(?:Top References|Reference Links|Explainability(?:\s*&\s*Reference Links)?)[\s\S]*$/i, '')
    .trim();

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
        badge: "Sleep",
        title: "How many hours of sleep does my child need each day?",
        query: "What are the recommended sleep hours and calm bedtime routines for infants, toddlers, and growing children?",
        color: "border-slate-700/80"
      },
      {
        badge: "Nutrition",
        title: "What home-cooked Indian meals boost iron and protein?",
        query: "What are the best everyday Indian vegetarian and home-cooked meals to boost iron, calcium, and immunity in children?",
        color: "border-slate-700/80"
      },
      {
        badge: "Emotions",
        title: "What calm scripts work when a child has a meltdown?",
        query: "What gentle, connection-first parenting scripts work best when a child is overwhelmed or having a meltdown?",
        color: "border-slate-700/80"
      },
      {
        badge: "Eating",
        title: "How do I encourage a picky eater without screens?",
        query: "How can we encourage picky eaters to try vegetables and lentils without using mobile screens or pressure?",
        color: "border-slate-700/80"
      },
      {
        badge: "Safety",
        title: "What are the key choking first-aid steps at home?",
        query: "What are the essential Indian IAP choking first-aid steps and home safety tips every parent should know?",
        color: "border-slate-700/80"
      },
      {
        badge: "Speech",
        title: "Which screen-free activities improve speech and focus?",
        query: "What simple daily play activities and storytelling habits build strong vocabulary, memory, and focus?",
        color: "border-slate-700/80"
      },
      {
        badge: "Immunity",
        title: "How can I protect my child during monsoon and winter?",
        query: "How can parents protect children during monsoon and winter weather changes using safe pediatric practices?",
        color: "border-slate-700/80"
      },
      {
        badge: "Siblings",
        title: "How do I reduce sibling fighting and teach sharing?",
        query: "What daily strategies reduce sibling rivalry and help children learn empathy and cooperative sharing?",
        color: "border-slate-700/80"
      },
      {
        badge: "Milestones",
        title: "How do I know if my child's milestones are on track?",
        query: "How can parents track motor, cognitive, and speech milestones according to Indian IAP standards?",
        color: "border-slate-700/80"
      }
    ];
  }

  const months = getChildAgeInMonths(birthDateStr, childAgeStr, childName, childId);

  // 1. Young Infant: 0 to 5 Months (e.g. 3-4 months)
  if (months < 6) {
    return [
      {
        badge: "Sleep",
        title: `What are ideal wake windows and nap times for ${childName}?`,
        query: `What are the ideal wake windows, daily nap patterns, and sleepy cues for 3 to 4-month-old ${childName}?`,
        color: "border-slate-700/80"
      },
      {
        badge: "Soothing",
        title: `How do I relieve evening colic and trapped gas in ${childName}?`,
        query: `What gentle techniques, tummy massages, and bicycle leg exercises relieve evening colic and trapped gas in ${childName}?`,
        color: "border-slate-700/80"
      },
      {
        badge: "Tummy Time",
        title: `How much tummy time should ${childName} do each day?`,
        query: `How much tummy time should ${childName} do daily, and how can I help if they get fussy after a couple of minutes?`,
        color: "border-slate-700/80"
      },
      {
        badge: "Sensory Play",
        title: `Which visual toys support early brain growth for ${childName}?`,
        query: `What black-and-white visual stimulation and sensory tracking toys best support brain development for ${childName}?`,
        color: "border-slate-700/80"
      },
      {
        badge: "Feeding",
        title: `Is ${childName} cluster feeding or just overtired?`,
        query: `How do I tell if ${childName} is going through a growth spurt cluster feeding session versus overtired fussiness?`,
        color: "border-slate-700/80"
      },
      {
        badge: "Sleep Habits",
        title: `How can I prepare ${childName} for the 4-month sleep shift?`,
        query: `What gentle sleep habits and circadian cues can I establish to prepare ${childName} for the 4-month sleep regression?`,
        color: "border-slate-700/80"
      },
      {
        badge: "Rolling",
        title: `What signs show ${childName} is getting ready to roll over?`,
        query: `What early motor signs show ${childName} is getting ready to roll over, and how should I set up safe floor space?`,
        color: "border-slate-700/80"
      },
      {
        badge: "Teething",
        title: `Is heavy drooling early teething or normal for ${childName}?`,
        query: `Is heavy drooling and constant hand-sucking at this age early teething or normal developmental exploration for ${childName}?`,
        color: "border-slate-700/80"
      },
      {
        badge: "Babbling",
        title: `How can I encourage cooing and early babbling with ${childName}?`,
        query: `How can I engage in back-and-forth conversational babbling and vocal games with ${childName}?`,
        color: "border-slate-700/80"
      }
    ];
  }

  // 2. Older Infant: 6 to 11 Months
  if (months < 12) {
    return [
      {
        badge: "First Solids",
        title: `How do I start first Indian solid foods for ${childName}?`,
        query: `How should I introduce first solid foods (steamed apple, sprouted ragi porridge, and moong dal) to ${childName}?`,
        color: "border-slate-700/80"
      },
      {
        badge: "Safety",
        title: `What is the difference between gagging and choking?`,
        query: `What is the difference between normal gagging and real choking when offering soft finger foods to ${childName}?`,
        color: "border-slate-700/80"
      },
      {
        badge: "Motor Skills",
        title: `What floor games help ${childName} sit and crawl?`,
        query: `What playful floor games encourage independent sitting balance and core strength for crawling in ${childName}?`,
        color: "border-slate-700/80"
      },
      {
        badge: "Teething",
        title: `How can I soothe ${childName}'s painful teething gums safely?`,
        query: `What safe, pediatrician-approved home remedies soothe painful swollen gums during teething for ${childName}?`,
        color: "border-slate-700/80"
      },
      {
        badge: "Bedtime",
        title: `How do I handle bedtime separation anxiety peacefully?`,
        query: `How do I handle infant separation anxiety at bedtime and night wakings peacefully with ${childName}?`,
        color: "border-slate-700/80"
      },
      {
        badge: "Self-Feeding",
        title: `What finger foods help build ${childName}'s pincer grasp?`,
        query: `What finger food textures and grasping toys help ${childName} develop a strong pincer grasp?`,
        color: "border-slate-700/80"
      },
      {
        badge: "Water Cup",
        title: `When and how should I introduce an open cup to ${childName}?`,
        query: `When and how should I introduce water sips in an open cup or straw cup to ${childName}?`,
        color: "border-slate-700/80"
      },
      {
        badge: "Play",
        title: `Which games teach object permanence and focus?`,
        query: `What interactive games teach ${childName} object permanence and help with separation reassurance?`,
        color: "border-slate-700/80"
      },
      {
        badge: "Safety",
        title: `How do I baby-proof now that ${childName} pulls up to stand?`,
        query: `What crucial baby-proofing steps should I take now that ${childName} is pulling up on tables and furniture?`,
        color: "border-slate-700/80"
      }
    ];
  }

  // 3. Young Toddler: 12 to 23 Months (1 to 2 Years)
  if (months < 24) {
    return [
      {
        badge: "Naps",
        title: `How do I transition ${childName} from 2 naps to 1 nap?`,
        query: `What schedule adjustments help ${childName} transition smoothly from two naps down to one afternoon nap?`,
        color: "border-slate-700/80"
      },
      {
        badge: "Speech",
        title: `How can I help ${childName} learn more words and phrases?`,
        query: `How can I encourage speech milestones and help ${childName} expand beyond single words into simple phrases?`,
        color: "border-slate-700/80"
      },
      {
        badge: "Tantrums",
        title: `How do I respond calmly when ${childName} has a tantrum?`,
        query: `How do I respond when ${childName} has a frustration tantrum because they cannot communicate what they want?`,
        color: "border-slate-700/80"
      },
      {
        badge: "Meals",
        title: `How do I ensure ${childName} gets enough iron and protein?`,
        query: `How can I ensure ${childName} gets balanced iron and protein from home-cooked Indian family meals?`,
        color: "border-slate-700/80"
      },
      {
        badge: "Boundaries",
        title: `What calm scripts stop hitting or biting right away?`,
        query: `What calm, immediate scripts stop ${childName} from hitting or biting when excited or frustrated?`,
        color: "border-slate-700/80"
      },
      {
        badge: "Movement",
        title: `What safe indoor activities build walking and balance?`,
        query: `What safe indoor obstacle activities build balance, coordination, and climbing skills for ${childName}?`,
        color: "border-slate-700/80"
      },
      {
        badge: "Bedtime",
        title: `How do I build a tear-free 20-minute bedtime routine?`,
        query: `How can I create a calming 20-minute bedtime routine that helps ${childName} fall asleep without tears?`,
        color: "border-slate-700/80"
      },
      {
        badge: "Teeth",
        title: `How can I make brushing teeth easy and tear-free?`,
        query: `What playful methods and toothbrush habits make brushing toddler teeth easy and tear-free for ${childName}?`,
        color: "border-slate-700/80"
      },
      {
        badge: "Play",
        title: `What simple sensory games keep ${childName} happily focused?`,
        query: `What simple sensory play ideas with kitchen items keep ${childName} focused and happily exploring?`,
        color: "border-slate-700/80"
      }
    ];
  }

  // 4. Older Toddler: 24 to 47 Months (2 to 4 Years - Ashwath's stage!)
  if (months < 48) {
    return [
      {
        badge: "Tantrums",
        title: `What calm scripts work best during toddler tantrums?`,
        query: `What calm, respectful scripts work best to de-escalate big emotional tantrums with ${childName}?`,
        color: "border-slate-700/80"
      },
      {
        badge: "Potty Training",
        title: `How do I know ${childName} is ready for potty training?`,
        query: `What clear signs show ${childName} is ready for gentle, pressure-free potty training?`,
        color: "border-slate-700/80"
      },
      {
        badge: "Speech",
        title: `How can I encourage 3-word sentences and storytelling?`,
        query: `What daily conversational questions stimulate 3-word sentences and expressive vocabulary in ${childName}?`,
        color: "border-slate-700/80"
      },
      {
        badge: "Eating",
        title: `How do I get ${childName} to eat vegetables without battles?`,
        query: `How can I encourage ${childName} to happily eat vegetables and lentils without mealtime battles?`,
        color: "border-slate-700/80"
      },
      {
        badge: "Bedtime",
        title: `How do I stop bedtime stalling and extra requests?`,
        query: `How do I stop bedtime stalling (asking for water, leaving bed, bedtime excuses) with ${childName}?`,
        color: "border-slate-700/80"
      },
      {
        badge: "Sharing",
        title: `How do I teach ${childName} turn-taking and gentle sharing?`,
        query: `How do I teach ${childName} gentle turn-taking and playing alongside peers without forced sharing?`,
        color: "border-slate-700/80"
      },
      {
        badge: "Behavior",
        title: `Is this a sensory meltdown or boundary testing?`,
        query: `How can I tell the difference between a sensory meltdown and a boundary-testing tantrum in ${childName}?`,
        color: "border-slate-700/80"
      },
      {
        badge: "Screen-Free",
        title: `What fun screen-free games keep ${childName} active?`,
        query: `What engaging screen-free indoor and playground games keep ${childName} actively occupied?`,
        color: "border-slate-700/80"
      },
      {
        badge: "Life Skills",
        title: `How do I teach self-dressing and handwashing skills?`,
        query: `How can I foster daily independence like washing hands, putting on shoes, and toy cleanup for ${childName}?`,
        color: "border-slate-700/80"
      }
    ];
  }

  // 5. Preschool / Older Child: 4+ Years
  return [
    {
      badge: "Emotions",
      title: `What breathing games help ${childName} cool down anger?`,
      query: `What fun breathing games help ${childName} learn self-regulation when feeling angry or upset?`,
      color: "border-slate-700/80"
    },
    {
      badge: "Friendships",
      title: `How do I guide ${childName} with school friendships?`,
      query: `How can I guide ${childName} through resolving disagreements and building strong friendships at school?`,
      color: "border-slate-700/80"
    },
    {
      badge: "Writing",
      title: `What fun games strengthen hand grip for writing?`,
      query: `What playful fine motor activities strengthen hand muscles for pencil grip and writing in ${childName}?`,
      color: "border-slate-700/80"
    },
    {
      badge: "Fears",
      title: `How should I comfort ${childName} about nighttime fears?`,
      query: `How should I talk to ${childName} when they are scared of monsters, shadows, or bad dreams?`,
      color: "border-slate-700/80"
    },
    {
      badge: "Lunchbox",
      title: `What healthy Indian lunchbox recipes will ${childName} finish?`,
      query: `What quick, wholesome Indian lunchbox recipes will ${childName} happily finish at school?`,
      color: "border-slate-700/80"
    },
    {
      badge: "Focus",
      title: `How do I build 20 minutes of focused independent play?`,
      query: `How can I gently cultivate 20+ minutes of focused, creative independent play for ${childName}?`,
      color: "border-slate-700/80"
    },
    {
      badge: "Siblings",
      title: `How can I reduce sibling jealousy and encourage teamwork?`,
      query: `What daily strategies reduce sibling rivalry and help ${childName} feel valued alongside their sibling?`,
      color: "border-slate-700/80"
    },
    {
      badge: "Curiosity",
      title: `How should I answer ${childName}'s endless 'Why' questions?`,
      query: `How can I use ${childName}'s endless 'Why' questions to foster curiosity and critical thinking?`,
      color: "border-slate-700/80"
    },
    {
      badge: "Mornings",
      title: `How do we make school mornings calm and stress-free?`,
      query: `How do I set up a calm morning routine so ${childName} gets ready for school without rushing or stress?`,
      color: "border-slate-700/80"
    }
  ];
};

export const SearchSection: React.FC = () => {
  const { user, profile, childProfiles, activeChildIndex, isAccountUser } = useAuth();
  const scopeKey = isAccountUser && user?.uid ? user.uid : 'guest';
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
  const [pendingAttachments, setPendingAttachments] = useState<ChatAttachment[]>([]);
  const [attachmentNotice, setAttachmentNotice] = useState<string | null>(null);
  const [thinkingElapsedSec, setThinkingElapsedSec] = useState<number>(0);

  const inputRef = useRef<HTMLTextAreaElement>(null);
  const followUpInputRef = useRef<HTMLTextAreaElement>(null);
  const mainFileInputRef = useRef<HTMLInputElement>(null);
  const followUpFileInputRef = useRef<HTMLInputElement>(null);
  const searchFormRef = useRef<HTMLDivElement>(null);
  const responseContainerRef = useRef<HTMLDivElement>(null);
  const recognitionRef = useRef<any>(null);
  const typewriterTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const activeAbortRef = useRef<AbortController | null>(null);

  const isWaitingForAnswer =
    loading &&
    messages.some((m, idx) => idx === messages.length - 1 && m.role === 'assistant' && !m.content && !m.isError);

  useEffect(() => {
    if (!isWaitingForAnswer) {
      return;
    }
    const startMs = Date.now();
    setThinkingElapsedSec(0);
    const timer = setInterval(() => {
      setThinkingElapsedSec((Date.now() - startMs) / 1000);
    }, 100);
    return () => clearInterval(timer);
  }, [isWaitingForAnswer]);

  useEffect(() => {
    return () => {
      if (typewriterTimerRef.current) {
        clearInterval(typewriterTimerRef.current);
        typewriterTimerRef.current = null;
      }
      if (activeAbortRef.current) {
        activeAbortRef.current.abort();
        activeAbortRef.current = null;
      }
    };
  }, []);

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

  const formatFileSize = (bytes: number) => {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  };

  const compressImageFile = (file: File): Promise<{ dataUrl: string; mimeType: string }> => {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const rawDataUrl = String(reader.result || '');
        const img = new Image();
        img.onload = () => {
          const MAX_DIM = 1400;
          let { width, height } = img;
          if (width > MAX_DIM || height > MAX_DIM) {
            const ratio = Math.min(MAX_DIM / width, MAX_DIM / height);
            width = Math.round(width * ratio);
            height = Math.round(height * ratio);
          } else if (file.size <= 700 * 1024) {
            resolve({ dataUrl: rawDataUrl, mimeType: file.type || 'image/jpeg' });
            return;
          }
          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            resolve({ dataUrl: rawDataUrl, mimeType: file.type || 'image/jpeg' });
            return;
          }
          ctx.drawImage(img, 0, 0, width, height);
          const outMime = file.type === 'image/png' && file.size < 900 * 1024 ? 'image/png' : 'image/jpeg';
          const compressed = canvas.toDataURL(outMime, 0.84);
          resolve({ dataUrl: compressed, mimeType: outMime });
        };
        img.onerror = () => resolve({ dataUrl: rawDataUrl, mimeType: file.type || 'image/jpeg' });
        img.src = rawDataUrl;
      };
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
  };

  const handleFilesSelected = async (fileList: FileList | File[] | null) => {
    if (!fileList || fileList.length === 0) return;
    setAttachmentNotice(null);
    const incoming = Array.from(fileList);
    const remainingSlots = Math.max(0, 5 - pendingAttachments.length);
    if (remainingSlots <= 0) {
      setAttachmentNotice('You can attach up to 5 photos or files per message.');
      return;
    }

    const filesToProcess = incoming.slice(0, remainingSlots);
    if (incoming.length > remainingSlots) {
      setAttachmentNotice(`Attached the first ${remainingSlots} item(s). Maximum 5 attachments per message.`);
    }

    const newAttachments: ChatAttachment[] = [];
    for (const file of filesToProcess) {
      const lowerName = file.name.toLowerCase();
      const isImage = file.type.startsWith('image/') || /\.(png|jpe?g|webp|gif|bmp|heic|heif)$/i.test(lowerName);
      const isTextLike =
        file.type.startsWith('text/') ||
        /\.(txt|csv|md|json|log)$/i.test(lowerName);

      if (isImage) {
        try {
          const { dataUrl, mimeType } = await compressImageFile(file);
          newAttachments.push({
            id: `att_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
            name: file.name || 'photo.jpg',
            mimeType,
            sizeLabel: formatFileSize(file.size),
            isImage: true,
            previewUrl: dataUrl,
            dataBase64: dataUrl,
          });
        } catch {
          setAttachmentNotice(`Could not read image "${file.name}".`);
        }
      } else if (isTextLike) {
        if (file.size > 2 * 1024 * 1024) {
          setAttachmentNotice(`Text file "${file.name}" is too large (max 2 MB).`);
          continue;
        }
        try {
          const textContent = await file.text();
          newAttachments.push({
            id: `att_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
            name: file.name,
            mimeType: file.type || 'text/plain',
            sizeLabel: formatFileSize(file.size),
            isImage: false,
            textContent: textContent.slice(0, 25000),
          });
        } catch {
          setAttachmentNotice(`Could not read file "${file.name}".`);
        }
      } else if (file.type === 'application/pdf' || lowerName.endsWith('.pdf')) {
        if (file.size > 3.5 * 1024 * 1024) {
          setAttachmentNotice(`PDF "${file.name}" exceeds the 3.5 MB limit. Please upload a smaller PDF or screenshots.`);
          continue;
        }
        try {
          const dataUrl = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result || ''));
            reader.onerror = reject;
            reader.readAsDataURL(file);
          });
          newAttachments.push({
            id: `att_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
            name: file.name,
            mimeType: 'application/pdf',
            sizeLabel: formatFileSize(file.size),
            isImage: false,
            dataBase64: dataUrl,
          });
        } catch {
          setAttachmentNotice(`Could not read PDF "${file.name}".`);
        }
      } else {
        setAttachmentNotice(`Unsupported file "${file.name}". Please upload photos (JPG/PNG/WebP), PDF, or text/CSV files.`);
      }
    }

    if (newAttachments.length > 0) {
      playSound('pop');
      setPendingAttachments((prev) => [...prev, ...newAttachments].slice(0, 5));
    }
  };

  const removeAttachment = (id: string) => {
    setPendingAttachments((prev) => prev.filter((a) => a.id !== id));
    setAttachmentNotice(null);
  };

  const handlePasteImages = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    const pastedFiles: File[] = [];
    for (let i = 0; i < items.length; i++) {
      if (items[i].kind === 'file') {
        const f = items[i].getAsFile();
        if (f) pastedFiles.push(f);
      }
    }
    if (pastedFiles.length > 0) {
      e.preventDefault();
      void handleFilesSelected(pastedFiles);
    }
  };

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
    if (typewriterTimerRef.current) {
      clearInterval(typewriterTimerRef.current);
      typewriterTimerRef.current = null;
    }
    if (activeAbortRef.current) {
      activeAbortRef.current.abort();
      activeAbortRef.current = null;
    }
    setLoading(false);
    setQuery('');
    setFollowUpText('');
    setPendingAttachments([]);
    setAttachmentNotice(null);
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

  const handleExecuteQuery = async (
    userPrompt: string,
    existingHistory: ChatMessage[],
    explicitAttachments?: ChatAttachment[]
  ) => {
    const attachmentsToSend = explicitAttachments !== undefined ? explicitAttachments : pendingAttachments;
    const rawPrompt = userPrompt.trim();
    if ((!rawPrompt && attachmentsToSend.length === 0) || loading) return;

    const promptText =
      rawPrompt ||
      `Please analyze the attached ${attachmentsToSend.length > 1 ? `${attachmentsToSend.length} files/photos` : attachmentsToSend[0]?.name || 'file/photo'} carefully for ${childName} (${childAge}).`;

    playSound('glass');
    setLoading(true);
    setHasSearched(true);
    setQuery('');
    setFollowUpText('');
    setPendingAttachments([]);
    setAttachmentNotice(null);

    const userMessage: ChatMessage = {
      id: `u_${Date.now()}`,
      role: 'user',
      content: promptText,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      attachments: attachmentsToSend.length > 0 ? attachmentsToSend : undefined,
    };

    const assistantPlaceholderId = `a_${Date.now()}`;
    const initialAssistantMessage: ChatMessage = {
      id: assistantPlaceholderId,
      role: 'assistant',
      content: '',
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      failedQuery: promptText,
      failedAttachments: attachmentsToSend.length > 0 ? attachmentsToSend : undefined,
    };

    const newMessagesList = [...existingHistory, userMessage, initialAssistantMessage];
    setMessages(newMessagesList);

    // Fetch live Top 3 Google links + 2 YouTube videos + Explainability in parallel with AI streaming
    if (!isPersonalInfoQuery(promptText)) {
      fetch('/api/question-references', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: promptText, childName, childAge }),
      })
        .then((r) => (r.ok ? r.json() : null))
        .then((refData) => {
          if (refData && (Array.isArray(refData.googleLinks) || Array.isArray(refData.youtubeVideos) || refData.explainability)) {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantPlaceholderId ? { ...m, references: refData } : m
              )
            );
          }
        })
        .catch(() => {});
    }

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
      saveAISearchRecord(
        promptText,
        piiNotice,
        {
          childId: isGeneralMode ? 'general' : `child_${pageChildId}`,
          childName: isGeneralMode ? 'General (All Ages)' : childName,
        },
        scopeKey
      );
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

    if (typewriterTimerRef.current) {
      clearInterval(typewriterTimerRef.current);
      typewriterTimerRef.current = null;
    }
    if (activeAbortRef.current) {
      activeAbortRef.current.abort();
      activeAbortRef.current = null;
    }

    let accumulatedText = '';
    let revealedLength = 0;
    let streamCompleted = false;

    const startTypewriterLoop = () => {
      if (typewriterTimerRef.current) return;
      typewriterTimerRef.current = setInterval(() => {
        if (revealedLength < accumulatedText.length) {
          const backlog = accumulatedText.length - revealedLength;
          const step = backlog > 240
            ? Math.min(backlog, Math.ceil(backlog / 10))
            : backlog > 80
            ? 5
            : backlog > 25
            ? 3
            : 2;
          revealedLength = Math.min(accumulatedText.length, revealedLength + step);
          const partialText = accumulatedText.slice(0, revealedLength);
          setMessages(prev =>
            prev.map(m => m.id === assistantPlaceholderId ? { ...m, content: partialText, isError: false } : m)
          );
        } else if (streamCompleted) {
          if (typewriterTimerRef.current) {
            clearInterval(typewriterTimerRef.current);
            typewriterTimerRef.current = null;
          }
          setLoading(false);
        }
      }, 18);
    };

    const abortController = new AbortController();
    activeAbortRef.current = abortController;
    const timeoutId = setTimeout(() => {
      abortController.abort();
    }, 45000);

    let parsedServerErrorTitle = 'Connection delay encountered';
    let parsedServerErrorMessage = 'We were unable to complete the response due to a momentary network delay. Tap below to continue smoothly.';
    let isNonRetryableError = false;

    const requestBodyJson = JSON.stringify({
      query: promptText,
      messages: conversationHistoryForApi,
      attachments: attachmentsToSend.map((att) => ({
        name: att.name,
        mimeType: att.mimeType,
        dataBase64: att.dataBase64,
        textContent: att.textContent,
      })),
      parentName,
      childName,
      childAge,
      isGeneralMode,
      dietaryContext,
      isFollowUp: existingHistory.length > 0,
      languagePromptModifier: getAIPromptModifier(),
    });

    try {
      const MAX_CLIENT_ATTEMPTS = 2;
      for (let attemptIdx = 0; attemptIdx < MAX_CLIENT_ATTEMPTS; attemptIdx++) {
        if (attemptIdx > 0) {
          await new Promise((r) => setTimeout(r, 450));
          if (abortController.signal.aborted) break;
        }

        try {
          const response = await fetch('/api/ai-assistant', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
            },
            signal: abortController.signal,
            body: requestBodyJson,
          });

          if (!response.ok || !response.body) {
            try {
              const contentType = response.headers.get('content-type') || '';
              if (contentType.includes('application/json')) {
                const errBody = await response.json();
                const rawErrText =
                  typeof errBody?.error === 'string'
                    ? errBody.error
                    : typeof errBody?.error?.message === 'string'
                    ? errBody.error.message
                    : '';
                if (rawErrText) parsedServerErrorMessage = rawErrText;
                if (errBody?.errorCode === 'RESOURCE_EXHAUSTED' || response.status === 429) {
                  parsedServerErrorTitle = 'AI Quota Limit Reached';
                  isNonRetryableError = true;
                } else if (errBody?.errorCode === 'UNAVAILABLE') {
                  parsedServerErrorTitle = 'AI Service Temporarily Busy';
                } else if (errBody?.errorCode === 'UPSTREAM_TIMEOUT') {
                  parsedServerErrorTitle = 'Response Timed Out';
                } else if (errBody?.errorCode === 'MODEL_NOT_FOUND') {
                  parsedServerErrorTitle = 'AI Endpoint Temporarily Unavailable';
                } else if (errBody?.errorCode === 'UPSTREAM_ERROR') {
                  parsedServerErrorTitle = 'Temporary AI Interruption';
                } else if (errBody?.errorCode === 'API_KEY_INVALID' || response.status === 403) {
                  parsedServerErrorTitle = 'API Key Verification Needed';
                  isNonRetryableError = true;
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
              startTypewriterLoop();
            }
          }

          if (isHtmlErrorPayload || !accumulatedText.trim()) {
            throw new Error("Invalid or empty response payload");
          }

          // Success
          break;
        } catch (attemptErr: any) {
          const canRetrySilently =
            attemptIdx === 0 &&
            !isNonRetryableError &&
            !abortController.signal.aborted &&
            accumulatedText.trim().length === 0;
          if (!canRetrySilently) {
            throw attemptErr;
          }
          console.warn("AI Assistant first attempt failed cleanly, auto-retrying once...", attemptErr?.message);
        }
      }

      clearTimeout(timeoutId);

      streamCompleted = true;
      startTypewriterLoop();

      // Save valid record
      saveAISearchRecord(
        promptText,
        accumulatedText,
        {
          childId: isGeneralMode ? 'general' : `child_${pageChildId}`,
          childName: isGeneralMode ? 'General (All Ages)' : childName,
        },
        scopeKey
      );
      void trackFeatureAction('AI Assistant', 'AI Question Answered', 'ai');
    } catch (err: any) {
      clearTimeout(timeoutId);

      console.warn("AI Assistant streaming interrupted:", err);

      // If substantial valid content already streamed before interruption, keep it rather than discarding
      if (accumulatedText.trim().length > 80) {
        streamCompleted = true;
        startTypewriterLoop();
        saveAISearchRecord(
          promptText,
          accumulatedText,
          {
            childId: isGeneralMode ? 'general' : `child_${pageChildId}`,
            childName: isGeneralMode ? 'General (All Ages)' : childName,
          },
          scopeKey
        );
      } else {
        if (typewriterTimerRef.current) {
          clearInterval(typewriterTimerRef.current);
          typewriterTimerRef.current = null;
        }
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
        setLoading(false);
      }
      playSound('pop');
    } finally {
      clearTimeout(timeoutId);
      if (activeAbortRef.current === abortController) {
        activeAbortRef.current = null;
      }
    }
  };

  const handleRetry = (failedQuery?: string, failedAttachments?: ChatAttachment[]) => {
    if (!failedQuery && (!failedAttachments || failedAttachments.length === 0)) return;
    // Strip the failed assistant message and re-run
    const cleanHistory = messages.filter(m => !m.isError && m.content);
    // Remove the last user message if it was the failed query
    if (cleanHistory.length > 0 && cleanHistory[cleanHistory.length - 1].content === failedQuery) {
      cleanHistory.pop();
    }
    handleExecuteQuery(failedQuery || '', cleanHistory, failedAttachments);
  };

  return (
    <div className="w-full max-w-full mx-auto py-2 sm:py-4 px-1.5 sm:px-4 lg:px-6 text-center">
      {/* AI Powered Parenting Header */}
      <div className="flex flex-col items-center justify-center text-center space-y-2 mb-6">
        <div className="inline-flex items-center gap-2 px-3.5 py-1 rounded-full bg-gradient-to-r from-indigo-500/15 via-purple-500/15 to-pink-500/15 border border-indigo-500/30 text-indigo-300 text-xs font-black uppercase tracking-wider shadow-sm">
          <Sparkles className="w-3.5 h-3.5 text-indigo-400 animate-pulse" />
          <span className="notranslate" translate="no">{t('aiPoweredParenting') || 'AI Powered Parenting'}</span>
        </div>

        <h1 className="text-xl sm:text-4xl md:text-5xl font-sans font-black tracking-tight leading-tight px-2">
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
                onPaste={handlePasteImages}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    if ((query.trim() || pendingAttachments.length > 0) && !loading) {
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
                className="w-full bg-transparent border-none text-xs sm:text-base md:text-lg text-white focus:outline-none resize-none placeholder:text-slate-500 leading-relaxed min-h-[56px]"
              />
            </div>

            {(pendingAttachments.length > 0 || attachmentNotice) && (
              <div className="mt-2.5 pt-2.5 border-t border-white/10 space-y-2">
                {pendingAttachments.length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {pendingAttachments.map((att) => (
                      <div
                        key={att.id}
                        className="relative group/att flex items-center gap-2 pl-1.5 pr-7 py-1.5 rounded-xl bg-white/10 border border-white/15 text-xs text-slate-100 max-w-[220px]"
                      >
                        {att.isImage && att.previewUrl ? (
                          <img
                            src={att.previewUrl}
                            alt={att.name}
                            className="w-8 h-8 rounded-lg object-cover shrink-0 border border-white/20"
                          />
                        ) : (
                          <div className="w-8 h-8 rounded-lg bg-cyan-500/20 border border-cyan-400/30 flex items-center justify-center shrink-0">
                            <FileText className="w-4 h-4 text-cyan-300" />
                          </div>
                        )}
                        <div className="min-w-0">
                          <p className="font-bold text-[11px] truncate text-white">{att.name}</p>
                          <p className="text-[10px] text-slate-400">{att.sizeLabel}</p>
                        </div>
                        <button
                          type="button"
                          onClick={() => removeAttachment(att.id)}
                          aria-label={`Remove ${att.name}`}
                          className="absolute right-1.5 top-1/2 -translate-y-1/2 w-5 h-5 rounded-full bg-slate-900/80 hover:bg-rose-500 text-slate-300 hover:text-white flex items-center justify-center transition-colors cursor-pointer"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
                {attachmentNotice && (
                  <p className="text-[11px] text-amber-300 font-medium">{attachmentNotice}</p>
                )}
              </div>
            )}

            <input
              ref={mainFileInputRef}
              type="file"
              multiple
              accept="image/*,.pdf,.txt,.csv,.md,.json"
              className="hidden"
              onChange={(e) => {
                void handleFilesSelected(e.target.files);
                e.target.value = '';
              }}
            />

            <div className="flex flex-wrap items-center justify-between gap-2.5 pt-3 mt-2 border-t border-white/10">
              <span className="text-[11px] text-slate-400 font-medium hidden sm:inline">
                Press <strong>Enter</strong> to submit · <strong>Shift+Enter</strong> for line break
              </span>
              <div className="flex flex-wrap items-center justify-end gap-2 ml-auto">
                <button
                  type="button"
                  onClick={() => mainFileInputRef.current?.click()}
                  disabled={loading || pendingAttachments.length >= 5}
                  title="Upload photos, multiple images, PDFs, or text files"
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl font-bold text-xs transition-all cursor-pointer select-none bg-white/10 hover:bg-white/15 border border-white/15 text-white/85 hover:text-white disabled:opacity-40"
                >
                  <ImagePlus className="w-3.5 h-3.5 text-cyan-400" />
                  <span>Photos / Files</span>
                  {pendingAttachments.length > 0 && (
                    <span className="px-1.5 py-0.5 rounded-full bg-cyan-500/25 border border-cyan-400/40 text-cyan-200 text-[10px] font-black leading-none">
                      {pendingAttachments.length}
                    </span>
                  )}
                </button>

                <VoiceDictationButton
                  language={language}
                  label="Live Transcribe"
                  onTranscript={(spoken) => setQuery((prev) => (prev ? `${prev} ${spoken}` : spoken))}
                />

                <button
                  type="button"
                  onClick={() => handleExecuteQuery(query, [])}
                  disabled={loading || (!query.trim() && pendingAttachments.length === 0)}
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

      {/* Simple Question Starter Buttons (Ultra-readable 1-tap questions) */}
      {!hasSearched && (
        <div className="max-w-5xl mx-auto mb-10 text-left">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2 mb-4 px-1">
            <div>
              <h2 className="text-sm sm:text-base font-black text-white flex items-center gap-2">
                <HelpCircle className="w-4 h-4 text-indigo-400 shrink-0" />
                <span>
                  {isGeneralMode
                    ? 'Common Parenting Questions'
                    : `Popular Questions for ${childName} (${childAge})`}
                </span>
              </h2>
              <p className="text-xs sm:text-sm text-slate-400 mt-0.5">
                Tap any question below to get an instant answer
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {starterTopics.map((topic, idx) => (
              <motion.button
                key={`${pageChildId}-${idx}`}
                type="button"
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: idx * 0.02 }}
                onClick={() => handleExecuteQuery(topic.query, [])}
                className="p-3.5 sm:px-4 sm:py-3.5 rounded-2xl bg-[#0d1526]/95 border border-slate-700/80 hover:border-indigo-400/80 hover:bg-[#141f38] text-left transition-all active:scale-[0.99] cursor-pointer shadow-md group flex items-center gap-3"
              >
                <span className="text-sm sm:text-[15px] font-semibold text-slate-100 group-hover:text-white leading-snug">
                  {topic.title}
                </span>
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
            className="w-full max-w-5xl mx-auto text-left space-y-5 sm:space-y-6 mb-6 sm:mb-8"
          >
            {messages.map((msg, index) => {
              if (msg.role === 'user') {
                return (
                  <div key={msg.id} className="flex justify-end">
                    <div className="max-w-[88%] sm:max-w-2xl bg-gradient-to-r from-indigo-600 to-indigo-700 text-white px-4 py-3 sm:px-5 sm:py-3.5 rounded-2xl sm:rounded-3xl rounded-tr-sm shadow-xl border border-indigo-400/20">
                      <div className="flex items-center justify-between gap-3 mb-1 text-[10px] text-indigo-200 font-bold uppercase tracking-wider">
                        <span className="flex items-center gap-1.5">
                          <User className="w-3 h-3" />
                          <span>{parentName}</span>
                        </span>
                        <span>{msg.timestamp}</span>
                      </div>
                      {msg.attachments && msg.attachments.length > 0 && (
                        <div className="flex flex-wrap gap-2 mb-2.5">
                          {msg.attachments.map((att) =>
                            att.isImage && att.previewUrl ? (
                              <img
                                key={att.id}
                                src={att.previewUrl}
                                alt={att.name}
                                className="w-16 h-16 sm:w-20 sm:h-20 rounded-xl object-cover border border-white/25 shadow-md"
                              />
                            ) : (
                              <span
                                key={att.id}
                                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-white/15 border border-white/20 text-xs font-semibold text-white"
                              >
                                <FileText className="w-3.5 h-3.5 text-cyan-200 shrink-0" />
                                <span className="truncate max-w-[150px]">{att.name}</span>
                              </span>
                            )
                          )}
                        </div>
                      )}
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
                isCurrentlyStreamingThisTurn,
                language
              );

              return (
                <div key={msg.id} className="flex flex-col sm:flex-row sm:items-start gap-0 sm:gap-3.5">
                  <div className="hidden sm:flex w-9 h-9 rounded-2xl bg-gradient-to-br from-indigo-500 to-purple-600 items-center justify-center text-white shrink-0 shadow-lg shadow-indigo-500/20 mt-1">
                    <Sparkles className="w-5 h-5" />
                  </div>

                  <div className="flex-1 min-w-0 bg-transparent border-0 rounded-none px-0.5 py-1 shadow-none sm:bg-[#090f1f]/90 sm:border sm:border-white/10 sm:rounded-3xl sm:p-7 sm:shadow-2xl relative sm:overflow-hidden sm:backdrop-blur-xl">
                    <div className="flex items-center justify-between gap-2 pb-2.5 mb-3.5 sm:pb-3 sm:mb-4 border-b border-white/10 text-xs text-slate-400">
                      <span className="font-bold text-indigo-300 flex items-center gap-1.5 min-w-0">
                        <Sparkles className="w-4 h-4 text-indigo-400 sm:hidden shrink-0" />
                        <Baby className="w-3.5 h-3.5 text-indigo-400 hidden sm:inline shrink-0" />
                        <span className="truncate">
                          {isGeneralMode
                            ? 'General Parenting & Pediatric Guidance'
                            : `Guidance for ${childName} (${childAge})`}
                        </span>
                      </span>
                      <span className="text-[10px] shrink-0">{msg.timestamp}</span>
                    </div>

                    {/* Immediate Typewriter Start State with Live Elapsed Seconds Counter across all devices */}
                    {!msg.content && loading && !msg.isError && (
                      <div className="flex flex-wrap items-center gap-2.5 text-indigo-300 py-4">
                        <Loader2 className="w-4 h-4 animate-spin text-indigo-400 shrink-0" />
                        <span className="text-sm font-semibold">
                          Thinking for {childName}...
                        </span>
                        <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-indigo-500/20 border border-indigo-400/35 text-indigo-200 font-mono text-xs font-bold tabular-nums">
                          {thinkingElapsedSec.toFixed(1)}s
                        </span>
                        <span className="inline-block w-2 h-4 bg-indigo-400 animate-pulse rounded-xs" />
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
                          onClick={() => handleRetry(msg.failedQuery, msg.failedAttachments)}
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
                          onClick={() => handleRetry(msg.failedQuery, msg.failedAttachments)}
                          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-xs uppercase tracking-wider transition-all shadow-md active:scale-95 cursor-pointer"
                        >
                          <RefreshCw className="w-3.5 h-3.5" />
                          <span>Load Guidance Now</span>
                        </button>
                      </div>
                    )}

                    {/* Instant Emergency First Aid Card (renders immediately during loading OR even if network error occurs!) */}
                    {(() => {
                      const prevUserMsg = index > 0 && messages[index - 1]?.role === 'user' ? messages[index - 1].content : '';
                      const queryTextToCheck = msg.failedQuery || prevUserMsg || '';
                      const emergencyInfo = detectEmergencyCondition(queryTextToCheck, msg.content);
                      if (!emergencyInfo.isEmergency) return null;

                      const isChoking = emergencyInfo.type === 'choking';
                      const pediatricianPhone = profile?.pediatricianPhone || '108';

                      return (
                        <div className="mt-5 mb-2 rounded-2xl border-2 border-rose-500/70 bg-gradient-to-br from-rose-950/90 via-[#1f0913]/95 to-slate-950 p-4 sm:p-6 shadow-2xl shadow-rose-500/20 space-y-4">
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
                            a: ({ href, children }) => {
                              const safeHref = href && /^https?:\/\//i.test(href.trim()) ? href.trim() : undefined;
                              if (!safeHref) {
                                return <span className="text-cyan-300 font-semibold">{children}</span>;
                              }
                              return (
                                <a
                                  href={safeHref}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="text-cyan-300 hover:text-cyan-200 underline decoration-cyan-400/50 hover:decoration-cyan-300 font-semibold transition-colors"
                                >
                                  {children}
                                </a>
                              );
                            },
                            table: ({ children }) => (
                              <div className="w-full overflow-x-auto my-5 sm:my-6 rounded-xl sm:rounded-2xl border border-indigo-500/25 bg-[#090f1f]/50 sm:bg-[#090f1f]/95 sm:shadow-xl sm:shadow-black/40">
                                <table className="w-full text-left text-xs sm:text-sm border-collapse min-w-0 sm:min-w-[540px]">{children}</table>
                              </div>
                            ),
                            thead: ({ children }) => (
                              <thead className="bg-gradient-to-r from-indigo-950/90 via-purple-950/70 to-slate-900/90 border-b border-indigo-500/30">
                                {children}
                              </thead>
                            ),
                            th: ({ children }) => (
                              <th className="px-2.5 py-2 sm:p-4 text-indigo-200 font-extrabold text-[11px] sm:text-sm tracking-wide border-r border-white/10 last:border-r-0 align-top whitespace-normal break-words">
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
                              <td className="px-2.5 py-2 sm:p-4 border-r border-white/10 last:border-r-0 text-slate-200 text-xs sm:text-sm leading-snug sm:leading-relaxed align-top whitespace-normal break-words">
                                {children}
                              </td>
                            ),
                            blockquote: ({ children }) => (
                              <blockquote className="my-4 sm:my-5 px-3 py-2.5 sm:p-4 rounded-xl bg-indigo-500/10 border-0 sm:border sm:border-indigo-500/30 text-indigo-100 italic font-medium leading-7">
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

                        {/* Separated Top References (3 Google Links + 2 YouTube Videos) FIRST, then Explainability SECOND */}
                        {!isCurrentlyStreamingThisTurn && parsed.cleanContent && (() => {
                          const userQuestion =
                            msg.failedQuery ||
                            (index > 0 && messages[index - 1]?.role === 'user' ? messages[index - 1].content : '');
                          if (!userQuestion.trim()) return null;
                          return (
                            <ConversationReferencesAndExplainability
                              query={userQuestion}
                              childName={childName}
                              childAge={childAge}
                              prefetchedReferences={msg.references}
                            />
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
                    {parsed.clarificationOptions.length > 0 && !loading && (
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
            <div className="pt-3 sm:pt-4">
              <div className="relative rounded-2xl sm:rounded-3xl bg-[#0b1224]/95 sm:bg-[#090f1f]/90 border border-indigo-500/35 sm:border-indigo-500/30 focus-within:border-indigo-400 focus-within:ring-4 focus-within:ring-indigo-500/20 transition-all p-3.5 sm:p-4 shadow-2xl backdrop-blur-xl">
                <div className="flex sm:hidden items-center gap-2 text-xs font-bold text-indigo-300 mb-2">
                  <MessageCircle className="w-4 h-4 text-indigo-400 shrink-0" />
                  <span>Ask a follow-up for {childName}</span>
                </div>
                <div className="flex items-start sm:gap-3">
                  <div className="hidden sm:block text-indigo-400 pt-1.5 shrink-0">
                    <MessageCircle className="w-5 h-5" />
                  </div>
                  <textarea
                    ref={followUpInputRef}
                    rows={2}
                    value={followUpText}
                    onChange={(e) => setFollowUpText(e.target.value)}
                    onPaste={handlePasteImages}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        if ((followUpText.trim() || pendingAttachments.length > 0) && !loading) {
                          handleExecuteQuery(followUpText, messages);
                        }
                      }
                    }}
                    placeholder={`Type your follow-up question for ${childName}...`}
                    disabled={loading}
                    className="w-full bg-transparent border-none text-[15px] sm:text-base text-white placeholder:text-slate-400 sm:placeholder:text-slate-500 focus:outline-none resize-none leading-relaxed min-h-[120px] sm:min-h-[52px]"
                  />
                </div>

                {(pendingAttachments.length > 0 || attachmentNotice) && (
                  <div className="mt-2.5 pt-2.5 border-t border-white/10 space-y-2">
                    {pendingAttachments.length > 0 && (
                      <div className="flex flex-wrap gap-2">
                        {pendingAttachments.map((att) => (
                          <div
                            key={att.id}
                            className="relative group/att flex items-center gap-2 pl-1.5 pr-7 py-1.5 rounded-xl bg-white/10 border border-white/15 text-xs text-slate-100 max-w-[220px]"
                          >
                            {att.isImage && att.previewUrl ? (
                              <img
                                src={att.previewUrl}
                                alt={att.name}
                                className="w-8 h-8 rounded-lg object-cover shrink-0 border border-white/20"
                              />
                            ) : (
                              <div className="w-8 h-8 rounded-lg bg-cyan-500/20 border border-cyan-400/30 flex items-center justify-center shrink-0">
                                <FileText className="w-4 h-4 text-cyan-300" />
                              </div>
                            )}
                            <div className="min-w-0">
                              <p className="font-bold text-[11px] truncate text-white">{att.name}</p>
                              <p className="text-[10px] text-slate-400">{att.sizeLabel}</p>
                            </div>
                            <button
                              type="button"
                              onClick={() => removeAttachment(att.id)}
                              aria-label={`Remove ${att.name}`}
                              className="absolute right-1.5 top-1/2 -translate-y-1/2 w-5 h-5 rounded-full bg-slate-900/80 hover:bg-rose-500 text-slate-300 hover:text-white flex items-center justify-center transition-colors cursor-pointer"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                    {attachmentNotice && (
                      <p className="text-[11px] text-amber-300 font-medium">{attachmentNotice}</p>
                    )}
                  </div>
                )}

                <input
                  ref={followUpFileInputRef}
                  type="file"
                  multiple
                  accept="image/*,.pdf,.txt,.csv,.md,.json"
                  className="hidden"
                  onChange={(e) => {
                    void handleFilesSelected(e.target.files);
                    e.target.value = '';
                  }}
                />

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pt-3 mt-2.5 border-t border-white/10">
                  <span className="text-[11px] text-slate-400 font-medium hidden sm:inline">
                    Conversation remembers context · Press <strong>Enter</strong> to send
                  </span>
                  <div className="grid grid-cols-[auto_auto_1fr] sm:flex sm:flex-wrap items-center gap-2 w-full sm:w-auto sm:ml-auto">
                    <button
                      type="button"
                      onClick={() => followUpFileInputRef.current?.click()}
                      disabled={loading || pendingAttachments.length >= 5}
                      title="Upload photos, multiple images, PDFs, or text files"
                      className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 sm:py-2 min-h-[42px] sm:min-h-0 rounded-xl font-bold text-xs transition-all cursor-pointer select-none bg-white/10 hover:bg-white/15 border border-white/15 text-white/85 hover:text-white disabled:opacity-40 whitespace-nowrap"
                    >
                      <ImagePlus className="w-4 h-4 sm:w-3.5 sm:h-3.5 text-cyan-400 shrink-0" />
                      <span className="sm:hidden">Photos</span>
                      <span className="hidden sm:inline">Photos / Files</span>
                      {pendingAttachments.length > 0 && (
                        <span className="px-1.5 py-0.5 rounded-full bg-cyan-500/25 border border-cyan-400/40 text-cyan-200 text-[10px] font-black leading-none">
                          {pendingAttachments.length}
                        </span>
                      )}
                    </button>

                    <VoiceDictationButton
                      language={language}
                      label="Live Transcribe"
                      mobileLabel="Voice"
                      className="min-h-[42px] sm:min-h-0 py-2.5 sm:py-2 whitespace-nowrap"
                      onTranscript={(spoken) => setFollowUpText((prev) => (prev ? `${prev} ${spoken}` : spoken))}
                    />

                    <button
                      type="button"
                      onClick={() => handleExecuteQuery(followUpText, messages)}
                      disabled={loading || (!followUpText.trim() && pendingAttachments.length === 0)}
                      className="justify-self-end sm:justify-self-auto px-4 sm:px-5 py-2.5 min-h-[42px] sm:min-h-0 bg-gradient-to-r from-indigo-500 via-purple-500 to-pink-500 hover:opacity-90 disabled:opacity-40 text-white rounded-xl font-bold text-xs sm:text-sm transition-all shadow-lg shadow-indigo-500/25 active:scale-95 cursor-pointer inline-flex items-center justify-center gap-1.5 sm:gap-2 whitespace-nowrap"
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
            <div className="flex items-center justify-start pt-2 px-1 text-xs text-slate-400">
              <button
                onClick={handleStartNewTopic}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 min-h-[42px] sm:min-h-0 sm:py-2 rounded-xl bg-white/5 hover:bg-white/15 border border-white/10 text-slate-300 hover:text-white font-bold transition-all cursor-pointer active:scale-95"
              >
                <RotateCcw className="w-3.5 h-3.5 text-indigo-400" />
                <span>Start New Topic</span>
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
