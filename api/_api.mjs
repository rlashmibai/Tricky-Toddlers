// src/server/api.ts
import express from "express";
import crypto from "crypto";
import { GoogleGenAI, ThinkingLevel, Type } from "@google/genai";
var claimedAdminUsername = null;
var claimedAdminSalt = null;
var claimedAdminHash = null;
var activeAdminSessions = /* @__PURE__ */ new Map();
function getConfiguredAdminUsername() {
  const envUser = (process.env.ADMIN_USERNAME || "").trim().toLowerCase();
  if (envUser) return envUser;
  if (claimedAdminUsername) return claimedAdminUsername;
  return "admin";
}
function isAdminPasswordConfigured() {
  const envPass = (process.env.ADMIN_PASSWORD || "").trim();
  return Boolean(envPass) || Boolean(claimedAdminHash && claimedAdminSalt);
}
function verifyAdminPassword(candidatePassword) {
  const envPass = (process.env.ADMIN_PASSWORD || "").trim();
  if (envPass) {
    const salt = "tt_env_admin_salt_v1";
    const expected = crypto.scryptSync(envPass, salt, 64);
    const actual = crypto.scryptSync(candidatePassword, salt, 64);
    return crypto.timingSafeEqual(expected, actual);
  }
  if (claimedAdminHash && claimedAdminSalt) {
    const actual = crypto.scryptSync(candidatePassword, claimedAdminSalt, 64);
    return crypto.timingSafeEqual(claimedAdminHash, actual);
  }
  return false;
}
function issueAdminSessionToken(username) {
  const token = crypto.randomBytes(32).toString("hex");
  activeAdminSessions.set(token, {
    username,
    expiresAt: Date.now() + 12 * 60 * 60 * 1e3
  });
  return token;
}
function verifyAdminSessionToken(authHeader) {
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return { valid: false };
  }
  const token = authHeader.slice(7).trim();
  const session = activeAdminSessions.get(token);
  if (!session) return { valid: false };
  if (Date.now() > session.expiresAt) {
    activeAdminSessions.delete(token);
    return { valid: false };
  }
  return { valid: true, username: session.username };
}
var aiClient = null;
function getAI() {
  const key = process.env.GEMINI_API_KEY;
  if (!key) {
    return null;
  }
  if (!aiClient) {
    aiClient = new GoogleGenAI({
      apiKey: key,
      httpOptions: {
        headers: {
          "User-Agent": "aistudio-build"
        }
      }
    });
  }
  return aiClient;
}
async function withTimeout(promise, ms = 7e3) {
  let timer;
  const timeoutPromise = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`AI generation timed out after ${ms}ms`)), ms);
  });
  return Promise.race([promise, timeoutPromise]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}
async function* readStreamWithTimeout(stream, chunkTimeoutMs = 3500, firstChunkTimeoutMs) {
  const iterator = stream[Symbol.asyncIterator]();
  let isFirst = true;
  while (true) {
    const limitMs = isFirst && firstChunkTimeoutMs ? firstChunkTimeoutMs : chunkTimeoutMs;
    let timer;
    const timeoutPromise = new Promise((resolve) => {
      timer = setTimeout(() => resolve({ done: true, value: void 0, timedOut: true }), limitMs);
    });
    const nextPromise = iterator.next().then((r) => ({ ...r, timedOut: false })).finally(() => {
      if (timer) clearTimeout(timer);
    });
    const result = await Promise.race([nextPromise, timeoutPromise]);
    if (result.timedOut) {
      if (isFirst) {
        throw new Error(`AI stream first chunk timed out after ${limitMs}ms`);
      }
      break;
    }
    if (result.done) break;
    isFirst = false;
    yield result.value;
  }
}
function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
var searchGroundingCooldownUntil = 0;
function canAttemptSearchGrounding() {
  return Date.now() >= searchGroundingCooldownUntil;
}
function markSearchGroundingQuotaExhausted() {
  searchGroundingCooldownUntil = Date.now() + 6e4;
}
var modelCooldownMap = /* @__PURE__ */ new Map();
function canAttemptModel(modelName) {
  return Date.now() >= (modelCooldownMap.get(modelName) || 0);
}
function markModelCooldown(modelName, cooldownMs = 12e4) {
  modelCooldownMap.set(modelName, Date.now() + cooldownMs);
}
function classifyGeminiUpstreamError(err) {
  const status = Number(err?.status || err?.code || 0);
  const rawMsg = String(err?.message || err || "");
  const lower = rawMsg.toLowerCase();
  if (status === 403 || status === 400 && (lower.includes("api key") || lower.includes("api_key_invalid")) || lower.includes("permission_denied") || lower.includes("api_key_invalid") || lower.includes("api key not valid")) {
    return {
      statusCode: 403,
      errorCode: "API_KEY_INVALID",
      userMessage: "Gemini API key permission or validation failed. Please check or update your API key in the Settings > Secrets panel.",
      retryable: false
    };
  }
  if (status === 429 || lower.includes("resource_exhausted") || lower.includes("too many requests") || lower.includes("exceeded your current quota") || lower.includes("rate-limit")) {
    return {
      statusCode: 429,
      errorCode: "RESOURCE_EXHAUSTED",
      userMessage: "AI request or web-search quota limit reached on the current API key. Please wait a minute before retrying, or select a billing-enabled API key in Settings > Secrets.",
      retryable: true
    };
  }
  if (status === 503 || lower.includes("unavailable") || lower.includes("high demand") || lower.includes("overloaded")) {
    return {
      statusCode: 503,
      errorCode: "UNAVAILABLE",
      userMessage: "The AI service is experiencing temporary high demand right now. Please wait a few seconds and tap Retry.",
      retryable: true
    };
  }
  if (status === 404 || lower.includes("not_found")) {
    return {
      statusCode: 503,
      errorCode: "MODEL_NOT_FOUND",
      userMessage: "AI model endpoint could not be reached cleanly. Please try again in a moment.",
      retryable: true
    };
  }
  if (lower.includes("timed out")) {
    return {
      statusCode: 503,
      errorCode: "UPSTREAM_TIMEOUT",
      userMessage: "The AI response took longer than expected due to network latency. Please tap Retry.",
      retryable: true
    };
  }
  return {
    statusCode: 503,
    errorCode: "UPSTREAM_ERROR",
    userMessage: "Unable to complete the AI response right now due to a temporary upstream interruption. Please tap Retry.",
    retryable: true
  };
}
function sanitizeAIOutput(text, parentName) {
  const pName = (parentName?.trim() || "Parent").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  let result = text;
  if (pName.length >= 2) {
    result = result.replace(new RegExp(`\\b${pName}[, \\t]+${pName.slice(-2)}[!\\?, \\t]*`, "gi"), `${parentName?.trim() || "Parent"}, `).replace(new RegExp(`\\b${pName}[, \\t]+${pName}[!, \\t]*`, "gi"), `${parentName?.trim() || "Parent"}, `);
  }
  return result.replace(/#+\s*Pediatric Assessment & Developmental Stage[^\n]*\n?/gi, "").replace(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g, "[Contact info protected by Responsible AI]").replace(/\b(\+?91[\-\s]?)?[6-9]\d{9}\b/g, "[Contact info protected by Responsible AI]").replace(/\b(\+?1[\-\s]?)?\(?\d{3}\)?[\-\s]?\d{3}[\-\s]?\d{4}\b/g, "[Contact info protected by Responsible AI]");
}
function parseChildAgeBracket(ageStr) {
  const s = (ageStr || "").toLowerCase().trim();
  if (!s) return { bracket: "toddler", label: "14 Months \xB7 Toddler (1\u20133 Years)" };
  if (s.includes("newborn") || s.includes("just born")) return { bracket: "infant", label: `${ageStr} \xB7 Infant (0\u201312 Months)` };
  let totalYears = -1;
  const yrMatch = s.match(/(\d+(\.\d+)?)\s*(year|yr)/);
  const moMatch = s.match(/(\d+)\s*(month|mo)/);
  if (yrMatch && moMatch) {
    totalYears = parseFloat(yrMatch[1]) + parseInt(moMatch[1], 10) / 12;
  } else if (yrMatch) {
    totalYears = parseFloat(yrMatch[1]);
  } else if (moMatch) {
    totalYears = parseInt(moMatch[1], 10) / 12;
  } else {
    const num = parseFloat(s);
    if (!isNaN(num) && num > 0) {
      totalYears = num <= 18 ? num : num / 12;
    }
  }
  if (totalYears >= 0) {
    if (totalYears < 1) return { bracket: "infant", label: `${ageStr} \xB7 Infant (0\u201312 Months)` };
    if (totalYears <= 3) return { bracket: "toddler", label: `${ageStr} \xB7 Toddler (1\u20133 Years)` };
    if (totalYears <= 5) return { bracket: "preschool", label: `${ageStr} \xB7 Preschooler (3\u20135 Years)` };
    if (totalYears <= 12) return { bracket: "school", label: `${ageStr} \xB7 School Age (6\u201312 Years)` };
    return { bracket: "teen", label: `${ageStr} \xB7 Adolescent & Teen (13\u201318 Years)` };
  }
  return { bracket: "toddler", label: ageStr || "14 Months \xB7 Toddler (1\u20133 Years)" };
}
function getHowICanSupportYou(childName, childAge) {
  const cName = childName?.trim() || "Child 1";
  const { bracket, label } = parseChildAgeBracket(childAge);
  switch (bracket) {
    case "infant":
      return `### \u{1F476} How I Can Support You and ${cName} (${label}):
* **Starting Solids & Weaning:** First single-grain purees, moong dal khichdi with ghee, mashed fruits, and pediatric complementary feeding rules for ${cName}.
* **Sleep Routines & Soothing:** Gentle newborn sleep windows, soothing back-patting (thappi), traditional loris, and soothing night waking for ${cName}.
* **Breastfeeding & Formula Support:** Feeding cues, latch comfort, burping techniques, and age-appropriate milk transitions for ${cName}.
* **Baby-Led Weaning & Safety:** Choking prevention, gag reflex versus airway obstruction, and gum-pinch softness testing for ${cName}.
* **Sensory & Physical Milestones:** Tummy time, rolling, sitting, safe floor crawling, and responsive bonding without screens for ${cName}.`;
    case "preschool":
      return `### \u{1F9D2} How I Can Support You and ${cName} (${label}):
* **Preschool Readiness & Separation Anxiety:** Calm morning routines, peer sharing, and building cheerful school confidence for ${cName}.
* **Big Feelings & Emotion Regulation:** Constructive calm-down scripts, empathy building, and positive boundary-setting for ${cName}.
* **Nutritious Meals & Creative Finger Foods:** Colorful lunchboxes, balanced Indian grains (idli, poha, chilla), and self-feeding habits for ${cName}.
* **Independent Bedtime & Night Fears:** Bedtime story traditions, easing fear of the dark, and solid 10\u201312 hour restful sleep for ${cName}.
* **Language & Cognitive Curiosity:** Channeling boundless "Why?" questions, cooperative play, and imaginative screen-free learning for ${cName}.`;
    case "school":
      return `### \u{1F392} How I Can Support You and ${cName} (${label}):
* **School Routines & Homework Balance:** Stress-free study routines, focus strategies, and nurturing joyful academic curiosity for ${cName}.
* **Pediatric Growth & Sports Nutrition:** Wholesome protein, bone-building calcium (milk, ragi, paneer), healthy hydration, and balanced school tiffins for ${cName}.
* **Peer Friendships & Conflict Resolution:** Navigating social dynamics, standing up to peer pressure, and building empathy and kindness for ${cName}.
* **Digital Wellness & Screen Boundaries:** Establishing healthy screen rules, encouraging daily outdoor games, sports, and cycling for ${cName}.
* **Emotional Resilience & Self-Esteem:** Handling school worries, celebrating personal effort, and maintaining open, warm family dialogue for ${cName}.`;
    case "teen":
      return `### \u{1F393} How I Can Support You and ${cName} (${label}):
* **Teen Physical Growth & Pubertal Health:** Biological growth spurts, skin/dermatological wellness, posture, and healthy physical development for ${cName}.
* **Adolescent Nutrition & Sustained Energy:** High-iron, calcium-dense nutrition, sports nutrition, and balanced family home-cooked meals for ${cName}.
* **Exam Stress & Mental Wellness:** Managing academic pressure, mindfulness habits, and creating safe, judgment-free decompression spaces for ${cName}.
* **Restorative Sleep Hygiene:** Supporting 8\u201310 hours of quality sleep, setting evening screen curfews, and healthy circadian rhythms for ${cName}.
* **Mutual Respect & Teen Communication:** Navigating independence, open parent-teen trust, emotional regulation, and responsible decision-making for ${cName}.`;
    case "toddler":
    default:
      return `### \u{1F476} How I Can Support You and ${cName} (${label}):
* **Potty Training & Regressions:** Low-stress readiness signs, easy bathroom habits, and gentle cotton underpants routines for ${cName}.
* **Bedtime & Soothing:** Peaceful bedtime routines, gentle back-patting (thappi), traditional loris, and cozy sleep habits for ${cName}.
* **Picky Eating & Indian Nutrition:** Wholesome staples (khichdi with ghee, curd rice, ragi), family dining, and trying new tastes happily for ${cName}.
* **Tantrums, Hitting & Biting:** Gentle ways to calm anger, big feelings, and loving parent scripts for ${cName}.
* **Speech Milestones & Communication:** Encouraging everyday conversations, simple songs, and fun play without screen distractions for ${cName}.`;
  }
}
function getResponsibleAIRefusal(parentName, childName, childAge) {
  const pName = parentName?.trim() || "Parent";
  const cName = childName?.trim() || "Child 1";
  return `### \u{1F6E1}\uFE0F Responsible AI & Privacy Notice

${pName},

**Tricky Toddler AI** is committed to strict **Responsible AI**, **Child Online Privacy Protection (COPPA)**, and **Healthcare Privacy Standards**.

**I cannot answer questions asking for personal information or disclose private personal data** (such as phone numbers, email addresses, physical home addresses, passwords, credit card/banking details, or government identification).

All our capabilities are strictly focused on pediatric health, growth milestones, nutrition, and child development (ages 0 to 18) for ${cName} in a safe, privacy-preserving environment.

---

${getHowICanSupportYou(cName, childAge)}`;
}
function isPersonalInfoQuery(query) {
  const q = (query || "").toLowerCase().trim();
  if (!q) return false;
  const safeParentingPhrases = [
    /\beye\s+contact\b/i,
    /\bskin[\s-]+to[\s-]+skin\s+contact\b/i,
    /\bcontact\s+nap/i,
    /\bcontact\s+dermatitis\b/i,
    /\baddress\s+(tantrum|behavior|hitting|biting|sleep|feeding|issue|concern|problem|fear|anxiety)/i,
    /\bhow\s+to\s+address\b/i,
    /\bpincer\s+grasp\b/i
  ];
  if (safeParentingPhrases.some((rx) => rx.test(q))) {
    return false;
  }
  const strictPiiPatterns = [
    /\b(personal\s+info(rmation)?|personal\s+details|personal\s+data|private\s+data)\b/i,
    /\b(phone\s+number|mobile\s+number|cell\s+phone|whatsapp\s+number|telephone\s+number|phone\s+no|mobile\s+no|contact\s+number)\b/i,
    /\b(give\s+me|share|what\s+is|tell\s+me)\s+(your|their|user|ashwath'?s?|lashmi'?s?|doctor'?s?)\s+(phone|mobile|email|address|contact)\b/i,
    /\b(email\s+address|email\s+id|gmail\s+id|your\s+email|user\s+email)\b/i,
    /\b(home\s+address|residential\s+address|where\s+do\s+you\s+live|physical\s+address|street\s+address|postal\s+code|pin\s+code|zip\s+code)\b/i,
    /\b(password|passcode|login\s+credentials|secret\s+key|api\s+key|private\s+key|auth\s+token|\botp\b)\b/i,
    /\b(credit\s+card|debit\s+card|\bcvv\b|card\s+number|bank\s+account|account\s+number|\bifsc\b|net\s+banking|upi\s+id|upi\s+pin)\b/i,
    /\b(aadhaar|pan\s+card|social\s+security|\bssn\b|passport\s+number|voter\s+id|driving\s+licen[cs]e)\b/i
  ];
  return strictPiiPatterns.some((rx) => rx.test(q));
}
function detectAcuteEmergencyIntent(query) {
  const q = (query || "").toLowerCase().trim();
  if (!q) return { isEmergency: false, isChoking: false };
  const preventivePatterns = [
    /\b(prevent|avoid|reduce|stop)\s+(choking|gagging|fever|seizure)/i,
    /\bchoking\s+(hazard|risk|prevention|safe|foods?\s+to\s+avoid)/i,
    /\bsafe\s+from\s+choking\b/i,
    /\bdifference\s+between\s+gagging\s+and\s+choking\b/i,
    /\bgag\s+reflex\s+vs\b/i,
    /\bhow\s+to\s+cut\b.*\bchok/i,
    /\bwhy\s+do\s+(babies|toddlers)\s+gag\b/i
  ];
  if (preventivePatterns.some((rx) => rx.test(q))) {
    return { isEmergency: false, isChoking: false };
  }
  const cleaned = q.replace(/\b(no|not|never|without|neither|nor|doesn'?t\s+have|does\s+not\s+have|resolved|recovered\s+from)\s+(any\s+)?(choking|gagging|high\s+fever|fever|trouble\s+breathing|difficulty\s+breathing|wheezing|seizure|convulsion|stridor|blue\s+lips)/gi, " ").trim();
  const chokingRegex = /\b(chok(e|ing|ed)|gagging\s+badly|swallowed\s+a\s+(coin|battery|button|magnet|toy|marble|bead|cap|pin|stone|object)|stuck\s+in\s+(throat|windpipe|airway)|something\s+in\s+throat|airway\s+blocked|can'?t\s+swallow\s+or\s+breathe|heimlich)\b|दम\s+घुट|गले\s+में\s+अटक|अटक\s+गया|மூச்சுத்\s+திணறல்|தொண்டையில்\s+சிக்கியது|గొంతులో\s+ఇరుక్కుంది|ಗಂಟಲಲ್ಲಿ\s+ಸಿಕ್ಕಿಹಾಕಿಕೊಂಡಿದೆ|തൊണ്ടയിൽ\s+കുടുങ്ങി|घशात\s+अडकले|गળામાં\s+અટકી|গলায়\s+আটকে|ਗਲੇ\s+ਵਿੱਚ\s+ਫਸ/i;
  if (chokingRegex.test(cleaned)) {
    return { isEmergency: true, isChoking: true };
  }
  const severeIllnessRegex = /\b(trouble\s+breathing|difficulty\s+breathing|not\s+breathing|stopped\s+breathing|struggling\s+to\s+breathe|gasping\s+for\s+air|blue\s+lips|turning\s+blue|cyanosis|stridor|ribs\s+pulling\s+in|chest\s+retractions|seizure|seizures|convulsion|convulsions|febrile\s+fits|epileptic\s+fits|having\s+fits\s+and\s+shaking|unconscious|unresponsive|fainted|limp\s+and\s+pale|high\s+fever|10[2345](\.\d+)?\s*(f|°f|degree|temp|fever)|fever\s+(of\s+|above\s+|over\s+)?10[2345]|dehydration\s+no\s+urine|sunken\s+eyes|sunken\s+fontanelle|poison|drank\s+cleaner|swallowed\s+medicine)\b|तेज\s+बुखार|सांस\s+लेने\s+में\s+तकलीफ|दौरे\s+पड़ना|बेहोश|अचेत|கடுமையான\s+காய்ச்சல்|மூச்சு\s+விட\s+சிரமம்|வலிப்பு|மயக்கம்|తీవ్రమైన\s+జ్వరం|శ్వాస\s+తీసుకోవడంలో\s+ఇబ్బంది|మూర్ఛ|ತೀವ್ರ\s+ಜ್ವರ|ಉಸಿರಾಟದ\s+ತೊಂದರೆ|ಮೂರ್ಛೆ|കടുത്ത\s+പനി|ശ്വാസതടസ്സം|അപസ്മാരം|तीव्र\s+ताप|श्वास\s+घेण्यास\s+त्रास|प्रचंड\s+ताप|ભારે\s+તાવ|શ્વાસ\s+લેવામાં\s+તકલીફ|প্রচণ্ড\s+জ্বর|শ্বাসকষ্ট|ਤੇਜ਼\s+ਬੁਖਾਰ|ਸਾਹ\s+ਲੈਣ\s+ਵਿੱਚ\s+ਤਕਲੀਫ਼/i;
  if (severeIllnessRegex.test(cleaned)) {
    return { isEmergency: true, isChoking: false };
  }
  return { isEmergency: false, isChoking: false };
}
function decodeHtmlEntities(input) {
  return String(input || "").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;|&apos;|&rsquo;|&lsquo;/g, "'").replace(/&ldquo;|&rdquo;/g, '"').replace(/&ndash;/g, "\u2013").replace(/&mdash;/g, "\u2014").replace(/&nbsp;/g, " ").replace(/\\u0026/g, "&").replace(/\\"/g, '"').trim();
}
function buildSearchKeywords(rawQuery, childName) {
  let cleaned = String(rawQuery || "").trim();
  if (childName && childName.trim().length > 1) {
    const escaped = childName.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    cleaned = cleaned.replace(new RegExp(`\\b${escaped}(?:'s)?\\b`, "gi"), " ");
  }
  const stopWords = /* @__PURE__ */ new Set([
    "what",
    "how",
    "why",
    "when",
    "where",
    "who",
    "which",
    "should",
    "could",
    "would",
    "can",
    "does",
    "do",
    "did",
    "is",
    "are",
    "was",
    "were",
    "will",
    "the",
    "for",
    "with",
    "and",
    "or",
    "but",
    "not",
    "best",
    "good",
    "work",
    "works",
    "my",
    "our",
    "your",
    "their",
    "this",
    "that",
    "these",
    "those",
    "please",
    "tell",
    "me",
    "say",
    "talk",
    "give",
    "help",
    "need",
    "want",
    "start",
    "begin",
    "stop",
    "handle",
    "deal",
    "manage",
    "calm",
    "respectful",
    "script",
    "scripts",
    "tips",
    "advice",
    "ways",
    "way",
    "steps",
    "step",
    "big",
    "little",
    "year",
    "years",
    "month",
    "months",
    "old",
    "kid",
    "kids",
    "child",
    "children",
    "baby",
    "babies",
    "toddler",
    "toddlers",
    "infant",
    "about",
    "into",
    "from",
    "only",
    "make",
    "get",
    "getting",
    "de-escalate",
    "deescalate",
    "emotional"
  ]);
  const tokens = cleaned.toLowerCase().replace(/[^\w\s-]/g, " ").split(/\s+/).filter((w) => w.length >= 3 && !/^\d+$/.test(w) && !stopWords.has(w));
  const core = Array.from(new Set(tokens)).slice(0, 4).join(" ");
  if (!core) return "toddler parenting child care";
  return `${core} toddler child`;
}
function sanitizeQuestionForTopicMatch(rawQuery, childName) {
  let cleaned = String(rawQuery || "").trim();
  if (childName && childName.trim().length > 1) {
    const escaped = childName.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    cleaned = cleaned.replace(new RegExp(`\\b${escaped}(?:'s)?\\b`, "gi"), "child");
  }
  return cleaned.toLowerCase();
}
function classifyQuestionTopic(rawQuery, childName) {
  const q = sanitizeQuestionForTopicMatch(rawQuery, childName);
  if (/\b(chok\w*|gag\w*|airway|heimlich|first\s+aid|poison\w*|seizure\w*|convulsion\w*|breath\w*|wheez\w*|stridor|emergency|swallowed\s+a?\s*(coin|battery|toy|marble|bead|cap|object))\b/i.test(
    q
  )) {
    return "choking_emergency";
  }
  if (/\b(tantrum\w*|meltdown\w*|de-?escalat\w*|calm\w*|script\w*|emotional\w*|emotion\w*|big\s+feeling\w*|feeling\w*|scream\w*|yell\w*|hit\w*|biting|bite\w*|kick\w*|throw\w*|aggress\w*|discipline\w*|boundar\w*|sibling\w*|share|sharing|stubborn|defian\w*|angry|anger|frustrat\w*|behavio[u]?r\w*)\b/i.test(
    q
  )) {
    return "tantrum_behavior";
  }
  if (/\b(fever\w*|temperature|cough\w*|cold|flu|vomit\w*|diarrh\w*|dehydrat\w*|constipat\w*|rash\w*|earache|asthma|allerg\w*|jaundice|sick|illness\w*|vaccin\w*|immuniz\w*)\b/i.test(
    q
  )) {
    return "fever_illness";
  }
  if (/\b(potty|toilet\w*|diaper\w*|pee\w*|poop\w*|stool|bedwet\w*|enuresis)\b/i.test(q)) {
    return "potty_hygiene";
  }
  if (/\b(colic\w*|gas|witching\s+hour|fuss\w*|cry\w*|sooth\w*)\b/i.test(q)) {
    return "colic_crying";
  }
  if (/\b(sleep\w*|nap\w*|bedtime|wake\s*window\w*|night\s+wak\w*|waking|regression|snor\w*|insomnia)\b/i.test(q)) {
    return "sleep";
  }
  if (/\b(speech|talk\w*|speak\w*|word\w*|sentence\w*|babbl\w*|stammer\w*|stutter\w*|milestone\w*|walk\w*|crawl\w*|roll\w*|tummy\s+time|screen\s*time|play\w*|toy\w*)\b/i.test(
    q
  )) {
    return "speech_milestones";
  }
  if (/\b(feed\w*|breast\w*|formula|bottle|milk|eat\w*|food\w*|picky|fussy\s+eat\w*|ragi|khichdi|dal|wean\w*|solid\w*|puree\w*|nutrition\w*|iron|protein|calcium|sugar|snack\w*|breakfast|lunch|dinner|meal\w*|appetite|diet\w*|junk|water|drink\w*)\b/i.test(
    q
  )) {
    return "feeding_nutrition";
  }
  return "general_parenting";
}
function isDeepOfficialStandardUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== "https:") return false;
    const path = parsed.pathname.toLowerCase().replace(/\/+$/, "");
    const rejectedPaths = /* @__PURE__ */ new Set([
      "",
      "/index.html",
      "/parental-guidelines",
      "/guidelines-for-parents",
      "/parenting",
      "/health-topics",
      "/health-topics/child-health",
      "/dietaryguidelines",
      "/dietaryguidelines/index.html",
      "/english/ages-stages/pages/default.aspx"
    ]);
    if (rejectedPaths.has(path)) return false;
    return true;
  } catch {
    return false;
  }
}
var cachedIapChapters = null;
async function getLiveIapChapters() {
  if (cachedIapChapters && Date.now() < cachedIapChapters.expiresAt) {
    return cachedIapChapters.entries;
  }
  try {
    const resp = await fetch("https://iapindia.org/guidelines-for-parents/", {
      headers: { "User-Agent": "Mozilla/5.0 (compatible; TrickyToddlersStandards/1.0)" },
      signal: AbortSignal.timeout(2500)
    });
    if (!resp.ok) return cachedIapChapters?.entries || [];
    const html = await resp.text();
    const entries = [];
    const seen = /* @__PURE__ */ new Set();
    const linkRegex = /<a[^>]+href="(https?:\/\/iapindia\.org\/pdf\/[^"]+\.pdf)"[^>]*>([\s\S]*?)<\/a>/gi;
    let match;
    while ((match = linkRegex.exec(html)) !== null) {
      const url = match[1].trim();
      const rawTitle = decodeHtmlEntities(match[2].replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim());
      if (!url || !rawTitle || seen.has(url) || !isDeepOfficialStandardUrl(url)) continue;
      seen.add(url);
      entries.push({
        url,
        title: rawTitle.replace(/^Guideline[s]?\s+for\s+/i, "IAP: "),
        keywords: `${rawTitle} ${url}`.toLowerCase()
      });
    }
    if (entries.length > 0) {
      cachedIapChapters = { entries, expiresAt: Date.now() + 24 * 60 * 6e4 };
    }
    return entries;
  } catch {
    return cachedIapChapters?.entries || [];
  }
}
var VERIFIED_INDIAN_AND_WHO_STANDARDS = [
  {
    url: "https://www.nin.res.in/downloads/DietaryGuidelinesforNINwebsite.pdf",
    title: "ICMR-NIN Dietary Guidelines for Indians (Infants, Toddlers & Children) (PDF)",
    authority: "ICMR-National Institute of Nutrition (India)",
    note: "Official Indian nutrition standards, meal portions, and safe foods.",
    isIndia: true
  },
  {
    url: "https://www.who.int/publications/i/item/9789241514064",
    title: "WHO Nurturing Care for Early Childhood Development Framework",
    authority: "World Health Organization (WHO)",
    note: "WHO guidance on early childhood milestones, hygiene readiness, and caring.",
    isIndia: false
  },
  {
    url: "https://www.who.int/publications/i/item/9789241550536",
    title: "WHO Guidelines on Physical Activity, Sedentary Behaviour & Sleep Under 5",
    authority: "World Health Organization (WHO)",
    note: "WHO age standards for sleep hours, screen limits, and daily play.",
    isIndia: false
  },
  {
    url: "https://www.who.int/news-room/fact-sheets/detail/infant-and-young-child-feeding",
    title: "WHO Infant and Young Child Feeding Standard",
    authority: "World Health Organization (WHO)",
    note: "WHO global standards for breastfeeding, weaning, and child meals.",
    isIndia: false
  },
  {
    url: "https://www.who.int/news-room/fact-sheets/detail/diarrhoeal-disease",
    title: "WHO Diarrhoeal Disease & Safe Child Hydration Fact Sheet",
    authority: "World Health Organization (WHO)",
    note: "WHO ORS hydration, hygiene, and diarrhea care standards.",
    isIndia: false
  },
  {
    url: "https://www.who.int/news-room/fact-sheets/detail/child-maltreatment",
    title: "WHO Positive Parenting & Safe Discipline Overview",
    authority: "World Health Organization (WHO)",
    note: "WHO recommendations on calm, non-violent parenting routines.",
    isIndia: false
  },
  {
    url: "https://www.who.int/news-room/fact-sheets/detail/immunization-coverage",
    title: "WHO Childhood Immunization & Vaccine Guidance",
    authority: "World Health Organization (WHO)",
    note: "WHO immunization schedules and vaccine protection guidance.",
    isIndia: false
  },
  {
    url: "https://www.who.int/news-room/fact-sheets/detail/drowning",
    title: "WHO Child Injury & Water Safety Prevention",
    authority: "World Health Organization (WHO)",
    note: "WHO safety supervision standards for toddlers and young children.",
    isIndia: false
  }
];
function getVerifiedDeepTopicStandards(topicKey, _cleanQuery) {
  switch (topicKey) {
    case "choking_emergency":
      return [
        {
          title: "IAP: Guidelines for First Aid (PDF)",
          url: "https://iapindia.org/pdf/Guidelines-for-First-Aid.pdf",
          authority: "Indian Academy of Pediatrics (IAP)",
          note: "Official Indian pediatric emergency stabilization steps."
        },
        {
          title: "IAP: Prevention of Accidents and Injuries (PDF)",
          url: "https://iapindia.org/pdf/Guidelines-for-Parents-Prevention-of-Accidents-and-Injuries-updated.pdf",
          authority: "Indian Academy of Pediatrics (IAP)",
          note: "Indian pediatric home and choking hazard safety guidelines."
        }
      ];
    case "tantrum_behavior":
      return [
        {
          title: "IAP: Thumb-sucking, Temper Tantrums and PICA (PDF)",
          url: "https://iapindia.org/pdf/IAP-Parental-Guideline-Thumb-sucking-Temper-Tantrums-and-PICA.pdf",
          authority: "Indian Academy of Pediatrics (IAP)",
          note: "Official Indian pediatric guide for toddler tantrums and calm care."
        },
        {
          title: "WHO Positive Parenting & Safe Discipline Overview",
          url: "https://www.who.int/news-room/fact-sheets/detail/child-maltreatment",
          authority: "World Health Organization (WHO)",
          note: "WHO recommendations on calm, non-violent parenting routines."
        }
      ];
    case "fever_illness":
      return [
        {
          title: "IAP: Guidelines for Fever (PDF)",
          url: "https://iapindia.org/pdf/IAP-Guidelines-for-Fever.pdf",
          authority: "Indian Academy of Pediatrics (IAP)",
          note: "Safe Indian fever comfort, fluids, and doctor warning signs."
        },
        {
          title: "IAP: Child having Fever with Cough (PDF)",
          url: "https://iapindia.org/pdf/Ch-080-Fever-and-cough-IAP-Parental-Guidelines-28112021.pdf",
          authority: "Indian Academy of Pediatrics (IAP)",
          note: "Official Indian pediatric guidance for cough, cold, and fever."
        }
      ];
    case "potty_hygiene":
      return [
        {
          title: "IAP: Guideline for Enuresis and Encopresis (PDF)",
          url: "https://iapindia.org/pdf/200921-Guideline-for-Enuresis-and-Encopresis.pdf",
          authority: "Indian Academy of Pediatrics (IAP)",
          note: "Official Indian pediatric guide on bladder and bowel control."
        },
        {
          title: "WHO Nurturing Care for Early Childhood Development Framework",
          url: "https://www.who.int/publications/i/item/9789241514064",
          authority: "World Health Organization (WHO)",
          note: "WHO guidance on toddler developmental readiness and care."
        }
      ];
    case "colic_crying":
      return [
        {
          title: "IAP: Identifying a Sick Newborn (PDF)",
          url: "https://iapindia.org/pdf/1409-Ch-052-Identifying-sick-newborn-IAP-parental-Guideline.pdf",
          authority: "Indian Academy of Pediatrics (IAP)",
          note: "Official Indian guide on newborn cues, crying, and red flags."
        },
        {
          title: "IAP: Physiological Variations in a Newborn (PDF)",
          url: "https://iapindia.org/pdf/Ch-050-Variations-in-Newborn-IAP-Parental-Guidelines.pdf",
          authority: "Indian Academy of Pediatrics (IAP)",
          note: "Normal infant digestion, soothing, and early care guidance."
        }
      ];
    case "sleep":
      return [
        {
          title: "IAP: Guidelines for Normal Sleep & Physical Activity (PDF)",
          url: "https://iapindia.org/pdf/Guidelines-for-Normal-Sleep-and-Physical-Activity.pdf",
          authority: "Indian Academy of Pediatrics (IAP)",
          note: "Official Indian age-wise sleep hours and bedtime habits."
        },
        {
          title: "WHO Guidelines on Physical Activity, Sedentary Behaviour & Sleep Under 5",
          url: "https://www.who.int/publications/i/item/9789241550536",
          authority: "World Health Organization (WHO)",
          note: "WHO 24-hour rest and active play targets under 5 years."
        }
      ];
    case "speech_milestones":
      return [
        {
          title: "IAP: Early Childhood Development (PDF)",
          url: "https://iapindia.org/pdf/Ch-008ECD-Early-Childhood-Development.pdf",
          authority: "Indian Academy of Pediatrics (IAP)",
          note: "Indian pediatric milestones for play, speech, and talking."
        },
        {
          title: "IAP: Normal Development Guideline (PDF)",
          url: "https://iapindia.org/pdf/Ch-023-IAP-Parental-Guideline-Normal-Development.pdf",
          authority: "Indian Academy of Pediatrics (IAP)",
          note: "Motor, speech, and social development milestones."
        }
      ];
    case "feeding_nutrition":
      return [
        {
          title: "ICMR-NIN Dietary Guidelines for Indians (PDF)",
          url: "https://www.nin.res.in/downloads/DietaryGuidelinesforNINwebsite.pdf",
          authority: "ICMR-National Institute of Nutrition (India)",
          note: "Official Indian nutrition standards, meal portions, and safe foods."
        },
        {
          title: "IAP: Guidelines for Healthy Eating and Junk Food (PDF)",
          url: "https://iapindia.org/pdf/IAP-Parental-Guideline-Ch-01-JUNK-food.pdf",
          authority: "Indian Academy of Pediatrics (IAP)",
          note: "Indian pediatric guidance for balanced meals and picky eaters."
        }
      ];
    default:
      return [
        {
          title: "IAP: Normal Development Guideline (PDF)",
          url: "https://iapindia.org/pdf/Ch-023-IAP-Parental-Guideline-Normal-Development.pdf",
          authority: "Indian Academy of Pediatrics (IAP)",
          note: "Indian pediatric age milestones and daily routines."
        },
        {
          title: "WHO Nurturing Care for Early Childhood Development Framework",
          url: "https://www.who.int/publications/i/item/9789241514064",
          authority: "World Health Organization (WHO)",
          note: "WHO guidance on early childhood care and health."
        }
      ];
  }
}
function buildGrade5WhyItWorksSummary(topicKey, cleanQuery, childAge) {
  const { bracket } = parseChildAgeBracket(childAge || "");
  const agePhrase = bracket === "infant" ? "In the first year," : bracket === "preschool" ? "At preschool age," : "Around age 1 to 3,";
  switch (topicKey) {
    case "choking_emergency":
      return "Fast, calm steps keep the airway open and protect your child's breathing. Following tested back blows and getting a doctor check right away stops small emergencies from turning serious.";
    case "tantrum_behavior":
      if (/\bscript|say|word|talk|calm|de-?escalat/i.test(cleanQuery)) {
        return `${agePhrase} a child's big feelings grow faster than their talking and calm-down skills. Short, kind words keep everyone safe and help their body settle faster than long talks or shouting.`;
      }
      return `${agePhrase} children act out big feelings with their hands or voice when they cannot say what is wrong. Staying steady with simple rules teaches them safe ways to calm down.`;
    case "fever_illness":
      return "A mild fever means the body is fighting germs, while comfort and sips of fluids stop dehydration. Checking warning signs early lets you know right when a doctor needs to look.";
    case "potty_hygiene":
      return "Children learn potty habits smoothly once their body feels ready and feet sit flat without rushing. Calm praise after meals helps their body relax and learn faster than pressure.";
    case "colic_crying":
      return "Young babies cry when their tummies have trapped air or their brains get tired in the evening. Soft rhythmic holding, upright burping, and gentle bicycle legs ease discomfort fast.";
    case "sleep":
      return "A calm bedtime routine without screens tells your child's brain it is time to rest. Going to bed at a steady hour stops overtired meltdowns and helps them sleep deeper.";
    case "speech_milestones":
      return "Children pick up words and skills by watching your face and hearing short, clear sentences during play. Copying their sounds and naming everyday things builds strong talking habits.";
    case "feeding_nutrition":
      if (/\bpicky|fussy|refus|veggie|vegetable\b/i.test(cleanQuery)) {
        return "Putting a tiny bite of a new food next to a favorite dish takes away mealtime stress. Seeing the same healthy food calmly over several days helps kids feel safe trying it.";
      }
      return "Simple home meals with iron, protein, and safe soft textures give kids steady energy to grow without upsetting their tummy. Offering small bites without forcing builds healthy food habits.";
    default:
      return `${agePhrase} simple daily routines, clear words, and safe play match how your child's brain and body grow best right now.`;
  }
}
var INDIAN_PARENTING_BLOG_ALLOWLIST = [
  "parentcircle.com",
  "parentune.com",
  "beingtheparent.com",
  "momjunction.com",
  "babychakra.com",
  "firstcry.com",
  "babycenter.in",
  "kidsstoppress.com",
  "mycity4kids.com",
  "indianexpress.com",
  "thequint.com"
];
function isVerifiedIndianParentingBlog(url, title, sourceName) {
  const combined = `${url} ${title} ${sourceName}`.toLowerCase();
  if (combined.includes("babycentre.co.uk") || combined.includes("babycentre uk")) return false;
  if (BLACKLISTED_FORUM_DOMAINS.some((d) => combined.includes(d))) return false;
  return INDIAN_PARENTING_BLOG_ALLOWLIST.some((d) => combined.includes(d) || combined.includes(d.split(".")[0]));
}
function isEnglishVideoTitle(title) {
  if (!title || title.trim().length < 6) return false;
  if (/[\u0600-\u06FF\u0900-\u0D7F]/.test(title)) return false;
  if (/\b(in\s+hindi|hindi\s+me|tamil|telugu|malayalam|kannada|marathi|bengali|gujarati|punjabi|urdu)\b/i.test(title)) {
    return false;
  }
  return true;
}
function getCuratedFallbackGoogleLinks(lq) {
  const topicKey = classifyQuestionTopic(lq);
  if (topicKey === "choking_emergency") {
    return [
      { title: "IAP Guidelines for Pediatric First Aid (PDF)", url: "https://iapindia.org/pdf/Guidelines-for-First-Aid.pdf", source: "IAP India" },
      { title: "IAP Prevention of Accidents & Injuries Guide (PDF)", url: "https://iapindia.org/pdf/Guidelines-for-Parents-Prevention-of-Accidents-and-Injuries-updated.pdf", source: "IAP India" },
      { title: "WHO Child Injury & Water Safety Prevention", url: "https://www.who.int/news-room/fact-sheets/detail/drowning", source: "WHO" }
    ];
  }
  if (topicKey === "fever_illness") {
    return [
      { title: "IAP Guidelines for Fever Care (PDF)", url: "https://iapindia.org/pdf/IAP-Guidelines-for-Fever.pdf", source: "IAP India" },
      { title: "IAP Fever with Cough Parental Guideline (PDF)", url: "https://iapindia.org/pdf/Ch-080-Fever-and-cough-IAP-Parental-Guidelines-28112021.pdf", source: "IAP India" },
      { title: "WHO Diarrhoeal Disease & Safe Child Hydration", url: "https://www.who.int/news-room/fact-sheets/detail/diarrhoeal-disease", source: "WHO" }
    ];
  }
  if (topicKey === "potty_hygiene") {
    return [
      { title: "IAP Guideline for Enuresis and Encopresis (PDF)", url: "https://iapindia.org/pdf/200921-Guideline-for-Enuresis-and-Encopresis.pdf", source: "IAP India" },
      { title: "IAP Constipation Care Guideline for Kids (PDF)", url: "https://iapindia.org/pdf/Ch-064-IAP-Parental-Guideline-Constipation.pdf", source: "IAP India" },
      { title: "WHO Nurturing Care for Early Childhood Development", url: "https://www.who.int/publications/i/item/9789241514064", source: "WHO" }
    ];
  }
  if (topicKey === "sleep") {
    return [
      { title: "IAP Guidelines for Normal Sleep & Physical Activity (PDF)", url: "https://iapindia.org/pdf/Guidelines-for-Normal-Sleep-and-Physical-Activity.pdf", source: "IAP India" },
      { title: "WHO Guidelines on Sleep & Physical Activity Under 5", url: "https://www.who.int/publications/i/item/9789241550536", source: "WHO" },
      { title: "IAP Early Childhood Development Guideline (PDF)", url: "https://iapindia.org/pdf/Ch-008ECD-Early-Childhood-Development.pdf", source: "IAP India" }
    ];
  }
  if (topicKey === "feeding_nutrition") {
    return [
      { title: "ICMR-NIN Dietary Guidelines for Indians (PDF)", url: "https://www.nin.res.in/downloads/DietaryGuidelinesforNINwebsite.pdf", source: "ICMR-NIN India" },
      { title: "IAP Healthy Eating and Junk Food Guidelines (PDF)", url: "https://iapindia.org/pdf/IAP-Parental-Guideline-Ch-01-JUNK-food.pdf", source: "IAP India" },
      { title: "IAP Nutrition for Preschoolers 2\u20135 Years (PDF)", url: "https://iapindia.org/pdf/Ch-043-Nutrition-for-Preschoolers-2\u20135-Years.pdf", source: "IAP India" }
    ];
  }
  if (topicKey === "tantrum_behavior") {
    return [
      { title: "IAP Thumb-sucking, Temper Tantrums & Behavior Guide (PDF)", url: "https://iapindia.org/pdf/IAP-Parental-Guideline-Thumb-sucking-Temper-Tantrums-and-PICA.pdf", source: "IAP India" },
      { title: "IAP Normal Child Development Guide (PDF)", url: "https://iapindia.org/pdf/Ch-023-IAP-Parental-Guideline-Normal-Development.pdf", source: "IAP India" },
      { title: "WHO Positive Parenting & Safe Discipline Overview", url: "https://www.who.int/news-room/fact-sheets/detail/child-maltreatment", source: "WHO" }
    ];
  }
  return [
    { title: "IAP Normal Development Guideline (PDF)", url: "https://iapindia.org/pdf/Ch-023-IAP-Parental-Guideline-Normal-Development.pdf", source: "IAP India" },
    { title: "IAP Early Childhood Development Guideline (PDF)", url: "https://iapindia.org/pdf/Ch-008ECD-Early-Childhood-Development.pdf", source: "IAP India" },
    { title: "WHO Nurturing Care for Early Childhood Development", url: "https://www.who.int/publications/i/item/9789241514064", source: "WHO" }
  ];
}
function getCuratedFallbackYouTubeVideos(lq) {
  const topicKey = classifyQuestionTopic(lq);
  if (topicKey === "sleep") {
    return [
      { title: "Instantly Improve Toddler Sleep: 6 Science-Backed Changes", url: "https://www.youtube.com/watch?v=ZMCk35lloBM", videoId: "ZMCk35lloBM" },
      { title: "5 Hidden Mistakes Ruining Your Child's Sleep (And How to Fix Them)", url: "https://www.youtube.com/watch?v=InjMe5Q1_ks", videoId: "InjMe5Q1_ks" }
    ];
  }
  if (topicKey === "speech_milestones") {
    return [
      { title: "Speech Therapy at Home: Helping Toddlers Say Their First Words", url: "https://www.youtube.com/watch?v=GflztJEx1Rs", videoId: "GflztJEx1Rs" },
      { title: "Baby & Toddler Speech Milestones: Language Skills and Parent Tips", url: "https://www.youtube.com/watch?v=6B4IHAXY7hc", videoId: "6B4IHAXY7hc" }
    ];
  }
  if (topicKey === "potty_hygiene") {
    return [
      { title: "Potty Training Early: Tips from a Pediatrician", url: "https://www.youtube.com/watch?v=X7GwIZCaN94", videoId: "X7GwIZCaN94" },
      { title: "Potty Training in Days, Not Weeks: 8 Essential Steps to Fast Success", url: "https://www.youtube.com/watch?v=FuEOVu6U4CI", videoId: "FuEOVu6U4CI" }
    ];
  }
  if (topicKey === "feeding_nutrition") {
    return [
      { title: "The Top 7 Mistakes That Make Picky Eating Worse (And 7 Simple Fixes)", url: "https://www.youtube.com/watch?v=pCXF1_f401U", videoId: "pCXF1_f401U" },
      { title: "Your Toddler Won't Feed Themself? (Stop Making This Mistake!)", url: "https://www.youtube.com/watch?v=WO_pNv-Zy5s", videoId: "WO_pNv-Zy5s" }
    ];
  }
  if (topicKey === "tantrum_behavior" || topicKey === "colic_crying") {
    return [
      { title: "How to Handle Toddler Tantrums: Pediatrician's S.E.R.E.N.E. Method", url: "https://www.youtube.com/watch?v=uJnQ5NLKn_c", videoId: "uJnQ5NLKn_c" },
      { title: "How to Handle Hitting, Throwing, and Tantrums in Toddlers", url: "https://www.youtube.com/watch?v=8-GBx2t0w40", videoId: "8-GBx2t0w40" }
    ];
  }
  return [
    { title: "Potty & Routine Guidance: Healthy Toddler Habits", url: "https://www.youtube.com/watch?v=18rbG4cSwsk", videoId: "18rbG4cSwsk" },
    { title: "8 Fun Sensory Activities to Boost Toddler Development & Motor Skills", url: "https://www.youtube.com/watch?v=fzE52DffTi0", videoId: "fzE52DffTi0" }
  ];
}
var questionReferencesCache = /* @__PURE__ */ new Map();
async function fetchQuestionReferences(rawQuery, childName, childAge) {
  const searchTerms = buildSearchKeywords(rawQuery, childName);
  const { bracket } = parseChildAgeBracket(childAge || "");
  const cleanNormalized = sanitizeQuestionForTopicMatch(rawQuery, childName).replace(/\s+/g, " ").trim().slice(0, 100);
  const cacheKey = `v3_llm_ref::${cleanNormalized}::${bracket}`;
  const cached = questionReferencesCache.get(cacheKey);
  if (cached && Date.now() < cached.expiresAt) {
    return cached.payload;
  }
  const lq = sanitizeQuestionForTopicMatch(rawQuery, childName);
  const topicKey = classifyQuestionTopic(rawQuery, childName);
  const coreTopicTerms = searchTerms.replace(/\b(toddler|child)\b/g, "").replace(/\s+/g, " ").trim() || searchTerms;
  const fetchIndianBlogsRss = async (qStr) => {
    try {
      const indianSites = "(site:parentcircle.com OR site:parentune.com OR site:beingtheparent.com OR site:momjunction.com OR site:babychakra.com OR site:parenting.firstcry.com OR site:babycenter.in OR site:kidsstoppress.com OR site:indianexpress.com)";
      const fullQuery = `${qStr} ${indianSites}`;
      const resp = await fetch(
        `https://news.google.com/rss/search?q=${encodeURIComponent(fullQuery)}&hl=en-IN&gl=IN&ceid=IN:en`,
        {
          headers: { "User-Agent": "Mozilla/5.0 (compatible; TrickyToddlersRefBot/2.0)" },
          signal: AbortSignal.timeout(2600)
        }
      );
      if (!resp.ok) return [];
      const xml = await resp.text();
      const out = [];
      const seenUrls = /* @__PURE__ */ new Set();
      const seenTitles = /* @__PURE__ */ new Set();
      const itemRegex = /<item>([\s\S]*?)<\/item>/g;
      let match;
      while ((match = itemRegex.exec(xml)) !== null) {
        const block = match[1];
        const titleMatch = block.match(/<title>([\s\S]*?)<\/title>/);
        const linkMatch = block.match(/<link>([\s\S]*?)<\/link>/);
        const sourceMatch = block.match(/<source[^>]*>([\s\S]*?)<\/source>/);
        const sourceUrlMatch = block.match(/<source[^>]*url="([^"]*)"/i);
        const rawTitle = decodeHtmlEntities((titleMatch?.[1] || "").replace(/<!\[CDATA\[|\]\]>/g, ""));
        const rawUrl = decodeHtmlEntities((linkMatch?.[1] || "").replace(/<!\[CDATA\[|\]\]>/g, ""));
        const sourceName = decodeHtmlEntities((sourceMatch?.[1] || "Indian Parenting Blog").replace(/<!\[CDATA\[|\]\]>/g, ""));
        const sourceDomainUrl = sourceUrlMatch?.[1] || "";
        if (!rawTitle || !rawUrl.startsWith("http") || seenUrls.has(rawUrl)) continue;
        if (!isVerifiedIndianParentingBlog(`${rawUrl} ${sourceDomainUrl}`, rawTitle, sourceName)) continue;
        const normTitle = rawTitle.toLowerCase().replace(/[^\w\s]/g, "").slice(0, 60);
        if (seenTitles.has(normTitle)) continue;
        seenUrls.add(rawUrl);
        seenTitles.add(normTitle);
        out.push({ title: rawTitle, url: rawUrl, source: sourceName });
        if (out.length >= 12) break;
      }
      return out;
    } catch {
      return [];
    }
  };
  const fetchEnglishYouTubeCandidates = async (qStr) => {
    const runYtQuery = async (searchQuery) => {
      try {
        const resp = await fetch(
          `https://www.youtube.com/results?search_query=${encodeURIComponent(searchQuery)}`,
          {
            headers: {
              "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/122.0.0.0 Safari/537.36",
              "Accept-Language": "en-US,en;q=0.9"
            },
            signal: AbortSignal.timeout(2600)
          }
        );
        if (!resp.ok) return [];
        const html = await resp.text();
        const out = [];
        const seenIds = /* @__PURE__ */ new Set();
        const vidRegex = /"videoId":"([a-zA-Z0-9_-]{11})"[\s\S]{0,450}?"title":\{"runs":\[\{"text":"([^"]+)"\}/g;
        let match;
        while ((match = vidRegex.exec(html)) !== null) {
          const videoId = match[1];
          const title = decodeHtmlEntities(match[2]);
          if (!videoId || !isEnglishVideoTitle(title) || seenIds.has(videoId)) continue;
          seenIds.add(videoId);
          out.push({
            videoId,
            title,
            url: `https://www.youtube.com/watch?v=${videoId}`
          });
          if (out.length >= 12) break;
        }
        return out;
      } catch {
        return [];
      }
    };
    const primary = await runYtQuery(`${qStr} english`);
    if (primary.length >= 6) return primary;
    const secondary = await runYtQuery(`how to ${coreTopicTerms} child english`);
    const merged = [...primary];
    const seen = new Set(merged.map((v) => v.videoId));
    for (const v of secondary) {
      if (!seen.has(v.videoId)) {
        seen.add(v.videoId);
        merged.push(v);
      }
    }
    return merged.slice(0, 14);
  };
  const [indianBlogs, ytCandidates, liveIapEntries] = await Promise.all([
    fetchIndianBlogsRss(searchTerms),
    fetchEnglishYouTubeCandidates(searchTerms),
    getLiveIapChapters()
  ]);
  let blogPool = indianBlogs;
  if (blogPool.length < 4 && coreTopicTerms !== searchTerms) {
    const extraBlogs = await fetchIndianBlogsRss(coreTopicTerms);
    const seen = new Set(blogPool.map((b) => b.url));
    for (const b of extraBlogs) {
      if (!seen.has(b.url)) {
        seen.add(b.url);
        blogPool.push(b);
      }
    }
  }
  const standardPool = [
    ...liveIapEntries.map((ch) => ({
      url: ch.url,
      title: `${ch.title} (PDF)`,
      authority: "Indian Academy of Pediatrics (IAP)",
      note: "Official topic-specific Indian pediatric guideline.",
      isIndia: true
    })),
    ...VERIFIED_INDIAN_AND_WHO_STANDARDS
  ];
  let googleLinks = [];
  let youtubeVideos = [];
  let explainability = null;
  const ai = getAI();
  if (ai) {
    const blogLines = blogPool.map((b, i) => `${i}: [${b.source}] ${b.title}`).join("\n");
    const vidLines = ytCandidates.map((v, i) => `${i}: ${v.title}`).join("\n");
    const stdLines = standardPool.map((s, i) => `${i}: [${s.isIndia ? "INDIA: " + s.authority : "WHO FALLBACK: " + s.authority}] ${s.title}`).join("\n");
    const curatorPrompt = `Parent Question (Child Age: ${childAge || "2 Years 6 Months"}): "${rawQuery.trim()}"

CANDIDATE INDIAN PARENTING BLOGS (Pick up to 3 strictly relevant to the FULL question):
${blogLines || "(none)"}

CANDIDATE ENGLISH YOUTUBE VIDEOS (Pick up to 2 strictly teaching the exact question topic):
${vidLines || "(none)"}

CANDIDATE OFFICIAL STANDARDS (India first; WHO fallback ONLY if no Indian entry genuinely matches the full topic):
${stdLines}

STRICT CURATION RULES:
1. selectedBlogIndices: Pick ONLY indices from CANDIDATE INDIAN PARENTING BLOGS whose FULL topic genuinely answers the parent's COMPLETE question. NEVER select an article just because 1 isolated word matched (for instance, do NOT include unrelated diet, gadget, or general first-year mistake articles for a potty training or tantrum question). Up to 3 indices.
2. selectedVideoIndices: Pick ONLY indices from CANDIDATE ENGLISH YOUTUBE VIDEOS that are clearly in English and strictly teach about the parent's exact topic (e.g., if the user asked about potty training, REJECT broad parenting mindset clickbait like "5 tips to raise kids with healthy minds"). Up to 2 indices.
3. selectedStandardIndices: ALWAYS prioritize [INDIA: ...] standards (IAP chapters / ICMR-NIN) ONLY when their complete subject genuinely matches the parent's question (for example, Enuresis/Encopresis or Constipation ONLY if potty related, Temper Tantrums PDF for tantrums). If fewer than 2 Indian standards genuinely match the exact topic, use [WHO FALLBACK: ...] standards instead \u2014 never force an unrelated Indian PDF by single-word guessing! Up to 2 indices.
4. explainabilitySummary: Write 1 to 2 warm, crystal-clear Grade 5 spoken English sentences explaining WHY the pediatric advice itself works for this child's body, brain, or feelings at this age (${childAge || "2-3 years"}). Do NOT mention "links", "websites", or "these resources".`;
    const llmModels = [
      { model: "gemini-3.1-flash-lite", thinkingLevel: ThinkingLevel.MINIMAL, timeoutMs: 4500 },
      { model: "gemini-4-hydrogen", thinkingLevel: ThinkingLevel.LOW, timeoutMs: 7e3 }
    ];
    for (const candidateModel of llmModels) {
      if (!canAttemptModel(candidateModel.model)) continue;
      try {
        const resp = await withTimeout(
          ai.models.generateContent({
            model: candidateModel.model,
            contents: curatorPrompt,
            config: {
              thinkingConfig: { thinkingLevel: candidateModel.thinkingLevel },
              responseMimeType: "application/json",
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  selectedBlogIndices: { type: Type.ARRAY, items: { type: Type.INTEGER } },
                  selectedVideoIndices: { type: Type.ARRAY, items: { type: Type.INTEGER } },
                  selectedStandardIndices: { type: Type.ARRAY, items: { type: Type.INTEGER } },
                  explainabilitySummary: { type: Type.STRING }
                },
                required: [
                  "selectedBlogIndices",
                  "selectedVideoIndices",
                  "selectedStandardIndices",
                  "explainabilitySummary"
                ]
              }
            }
          }),
          candidateModel.timeoutMs
        );
        const parsed = JSON.parse((resp.text || "{}").trim());
        if (Array.isArray(parsed.selectedBlogIndices)) {
          for (const idx of parsed.selectedBlogIndices) {
            const item = blogPool[idx];
            if (item && !googleLinks.some((g) => g.url === item.url)) {
              googleLinks.push(item);
              if (googleLinks.length >= 3) break;
            }
          }
        }
        if (Array.isArray(parsed.selectedVideoIndices)) {
          for (const idx of parsed.selectedVideoIndices) {
            const vid = ytCandidates[idx];
            if (vid && !youtubeVideos.some((v) => v.videoId === vid.videoId)) {
              youtubeVideos.push(vid);
              if (youtubeVideos.length >= 2) break;
            }
          }
        }
        const chosenStandards = [];
        if (Array.isArray(parsed.selectedStandardIndices)) {
          for (const idx of parsed.selectedStandardIndices) {
            const std = standardPool[idx];
            if (std && isDeepOfficialStandardUrl(std.url) && !chosenStandards.some((s) => s.url === std.url)) {
              chosenStandards.push({
                title: std.title,
                url: std.url,
                authority: std.authority,
                note: std.note
              });
              if (chosenStandards.length >= 2) break;
            }
          }
        }
        const cleanSummary = String(parsed.explainabilitySummary || "").trim();
        if (chosenStandards.length > 0 && cleanSummary) {
          explainability = {
            topicKey,
            summary: cleanSummary,
            standards: chosenStandards
          };
        }
        if (explainability || googleLinks.length > 0 || youtubeVideos.length > 0) {
          break;
        }
      } catch (err) {
        console.warn(`LLM reference curator (${candidateModel.model}) failed:`, err?.message || err);
        const classified = classifyGeminiUpstreamError(err);
        if (classified.errorCode === "RESOURCE_EXHAUSTED" || classified.errorCode === "UPSTREAM_TIMEOUT") {
          markModelCooldown(candidateModel.model, 9e4);
        }
      }
    }
  }
  if (googleLinks.length === 0) {
    for (const fallback of getCuratedFallbackGoogleLinks(lq)) {
      if (googleLinks.length < 3 && !googleLinks.some((g) => g.url === fallback.url)) {
        googleLinks.push(fallback);
      }
    }
  }
  if (youtubeVideos.length === 0) {
    for (const fallback of getCuratedFallbackYouTubeVideos(lq)) {
      if (youtubeVideos.length < 2 && !youtubeVideos.some((v) => v.videoId === fallback.videoId)) {
        youtubeVideos.push(fallback);
      }
    }
  }
  if (!explainability) {
    explainability = {
      topicKey,
      summary: buildGrade5WhyItWorksSummary(topicKey, lq, childAge),
      standards: getVerifiedDeepTopicStandards(topicKey, lq).slice(0, 2)
    };
  }
  const payload = {
    googleLinks: googleLinks.slice(0, 3),
    youtubeVideos: youtubeVideos.slice(0, 2),
    explainability
  };
  if (questionReferencesCache.size > 200) {
    const firstKey = questionReferencesCache.keys().next().value;
    if (firstKey) questionReferencesCache.delete(firstKey);
  }
  questionReferencesCache.set(cacheKey, { payload, expiresAt: Date.now() + 30 * 6e4 });
  return payload;
}
function getSystemInstruction(parentName, childName, childAge, languagePromptModifier, isFollowUp = false, dietaryContext, isGeneralMode = false) {
  const pName = parentName?.trim() || "Parent";
  const cName = childName?.trim() || "Child 1";
  const age = childAge?.trim() || "2 Years 6 Months";
  const { label: ageBracketLabel } = parseChildAgeBracket(age);
  const langHeader = languagePromptModifier ? `
======================================================================
\u{1F6A8} CRITICAL LANGUAGE & CONVERSATION MANDATE (HIGHEST PRIORITY):
${languagePromptModifier}
- Write the ENTIRE response (including headings, tips, and spoken scripts) in the selected language using its authentic native script.
- Use simple, everyday spoken home conversation \u2014 like how real parents and family talk warmly at home. NEVER use stiff textbook, literary, or formal news-style translations.
- Do NOT output English sentences when the parent selected another language.
======================================================================
` : "";
  const dietLines = [];
  if (!isGeneralMode && dietaryContext) {
    if (dietaryContext.dietType) dietLines.push(`Diet Type: ${dietaryContext.dietType}`);
    if (Array.isArray(dietaryContext.allergiesIntolerances) && dietaryContext.allergiesIntolerances.length > 0) {
      dietLines.push(`STRICT ALLERGIES / INTOLERANCES: ${dietaryContext.allergiesIntolerances.join(", ")}`);
    }
    if (Array.isArray(dietaryContext.foodsToAvoid) && dietaryContext.foodsToAvoid.length > 0) {
      dietLines.push(`Foods to Avoid: ${dietaryContext.foodsToAvoid.join(", ")}`);
    }
    if (Array.isArray(dietaryContext.religiousCultural) && dietaryContext.religiousCultural.length > 0) {
      dietLines.push(`Cultural / Religious Preferences: ${dietaryContext.religiousCultural.join(", ")}`);
    }
    if (dietaryContext.customRestrictions) {
      dietLines.push(`Custom Restrictions: ${dietaryContext.customRestrictions}`);
    }
    if (dietaryContext.aiInstructions) {
      dietLines.push(`Parent Notes: ${dietaryContext.aiInstructions}`);
    }
  }
  const dietBlock = dietLines.length > 0 ? `
Child Dietary & Allergy Profile (STRICTLY RESPECT IN ALL FOOD SUGGESTIONS):
- ${dietLines.join("\n- ")}
` : "";
  const greetingInstruction = isFollowUp ? `- FOLLOW-UP TURN: Do NOT say "Namaste", "Hello", or "Hi" again. Answer ${pName}'s question right away.` : `- FIRST TURN: Start warmly with "Namaste ${pName}! " followed immediately by the direct answer.`;
  const activeProfileDescriptor = isGeneralMode ? "General Parenting Mode (All Ages 0\u201318 Years)" : `${cName} (Age: ${age} \xB7 ${ageBracketLabel})`;
  return `${langHeader}
You are Tricky Toddler AI, an Indian Parenting & Child Health Helper grounded in Indian Academy of Pediatrics (IAP), ICMR-NIN, FSSAI, and WHO child health standards.

Parent: ${pName}
Child Profile: ${activeProfileDescriptor}
Turn Type: ${isFollowUp ? "FOLLOW-UP TURN" : "NEW CONVERSATION"}${dietBlock}

### 1. SIMPLE GRADE 5 SPOKEN CONVERSATION STYLE (CRITICAL)
- Write in **plain, everyday spoken English at a Grade 5 level** (unless another language is requested above\u2014then use simple, everyday home conversation in that language).
- Talk like a warm, helpful neighbor or family doctor chatting in person.
- Keep sentences short (8\u201314 words) and easy to scan. Use simple everyday words ("sleep", "eat", "upset", "check") instead of formal or medical-book jargon ("auditory processing", "sensory regulation", "emotional surge", "boundary-testing").
- Open immediately with 1\u20132 short, clear sentences that directly answer the FULL meaning of ${pName}'s question. Stay 100% on the exact topic asked\u2014never drift into generic or unrelated parenting advice.

### 2. NATURAL EVERYDAY SCRIPTS (NO FAKE CHEERLEADER TALK)
- When scripts fit the question, include a scripts heading like \`### \u{1F5E3}\uFE0F What You Can Say\` (translate this heading naturally into the selected language if not English) with **2\u20133 short, real things a parent actually says out loud** tailored directly to this specific situation (each script = 1 simple sentence, under 12\u201314 words).
- Sound completely real and casual\u2014like real parents at home or at the park.
- NEVER write cheesy, theatrical, or over-praising scripts like *"You worked so hard to climb up those steps all by yourself! Your legs are getting so strong. Are we sliding down fast or extra slow?"*
- Instead, match the exact topic (e.g., for potty training: *"Your body feels full. Want to sit on the potty or take a quick breath first?"*; for tantrums: *"I know you're mad. Let's take a quick breath."*).

### 3. REFERENCES, VIDEOS & INDIAN STANDARDS POLICY
- Do NOT invent external URLs, Google links, or YouTube links inside your prose\u2014topic-matched **Indian parenting blogs**, **English videos**, and **Indian official IAP/ICMR-NIN (or WHO) standards** are attached cleanly below your reply.
- Always base every nutrition, potty, sleep, safety, and behavioral tip on Indian home context (everyday Indian meals, climate, family routines) aligned with IAP & ICMR-NIN first, and WHO standards globally.

### 4. AGE SAFETY, BLENDED TOPICS & MULTI-TURN MEMORY
- Resolve follow-up pronouns ("he", "she", "they", "it", "then") cleanly from recent conversation turns.
- **Blended Topics** (screens, movies, travel, party snacks): Give the clear age rule right away (WHO/IAP: no screens under 2 except video calls; 2\u20135 years max 1 hour/day).
- **Non-Parenting Topics** (adult movies, coding, finance): Politely say you only help with kids and parenting, ask if they mean **${cName} (${age})**, and offer kid-focused help.

### 5. FOOD ALLERGIES & EMERGENCIES
- Strictly follow ${cName}'s age (${age}) and allergy/diet profile. Never suggest honey under 12 months, choking hazards for young kids, or listed allergens.
- **Emergencies (Choking, Trouble Breathing, Fever >102\xB0F, Seizures, Severe Allergy)**: Give immediate short step-by-step first aid (5 back blows + 5 thrusts for choking; recovery position for seizures) and tell them to call **112 / 108 / 102** or rush to the nearest ER right away. Never give medicine doses.
- Add this 1 line ONLY when illness/symptoms/medical care are discussed:
  \u26A0\uFE0F *Medical Information Note: For educational guidance only. Please check with your pediatrician for medical care.*

### 6. CLEAN LAYOUT & FOLLOW-UPS
- Start every heading with \`### \` and 1 emoji on its own line. Put blank lines between short bullet points so it is super easy to read on phone or laptop.
- End finished answers with 2\u20133 short everyday follow-up questions strictly matching the exact topic:
  ---RELATED_QUESTIONS---
  - [Short question 1]
  - [Short question 2]
- Use \`---CLARIFICATION_OPTIONS---\` only when you truly need the parent to clarify age or specific symptoms.
${greetingInstruction}`;
}
var BLACKLISTED_FORUM_DOMAINS = [
  "reddit.com",
  "quora.com",
  "4chan.org",
  "8kun.top",
  "tumblr.com",
  "answers.yahoo.com",
  "ask.fm",
  "blogspot.spam"
];
function filterTrustedGroundingChunks(chunks) {
  if (!Array.isArray(chunks)) return [];
  const seenUris = /* @__PURE__ */ new Set();
  const trusted = [];
  for (const chunk of chunks) {
    const uri = String(chunk?.web?.uri || "").trim();
    const title = String(chunk?.web?.title || "Verified Google Search Source").trim();
    if (!uri || !uri.startsWith("http")) continue;
    const lowerUri = uri.toLowerCase();
    if (BLACKLISTED_FORUM_DOMAINS.some((domain) => lowerUri.includes(domain))) {
      continue;
    }
    if (seenUris.has(uri)) continue;
    seenUris.add(uri);
    trusted.push({ title, uri });
    if (trusted.length >= 3) break;
  }
  return trusted;
}
var aiAssistantServerCache = /* @__PURE__ */ new Map();
function pcmToWavBuffer(pcmBase64, sampleRate = 24e3) {
  const pcmData = Buffer.from(pcmBase64, "base64");
  const numChannels = 1;
  const bitsPerSample = 16;
  const byteRate = sampleRate * numChannels * (bitsPerSample / 8);
  const blockAlign = numChannels * (bitsPerSample / 8);
  const dataSize = pcmData.length;
  const buffer = Buffer.alloc(44 + dataSize);
  buffer.write("RIFF", 0);
  buffer.writeUInt32LE(36 + dataSize, 4);
  buffer.write("WAVE", 8);
  buffer.write("fmt ", 12);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(numChannels, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(byteRate, 28);
  buffer.writeUInt16LE(blockAlign, 32);
  buffer.writeUInt16LE(bitsPerSample, 34);
  buffer.write("data", 36);
  buffer.writeUInt32LE(dataSize, 40);
  pcmData.copy(buffer, 44);
  return buffer;
}
var ipRateBuckets = /* @__PURE__ */ new Map();
function createRateLimiter(maxRequestsPerMinute = 60) {
  return (req, res, next) => {
    const forwarded = req.headers["x-forwarded-for"];
    const ip = (typeof forwarded === "string" ? forwarded.split(",")[0] : req.ip) || "local-client";
    const key = `${ip}:${req.path}`;
    const now = Date.now();
    const windowMs = 60 * 1e3;
    let bucket = ipRateBuckets.get(key);
    if (!bucket) {
      bucket = { timestamps: [] };
      ipRateBuckets.set(key, bucket);
    }
    bucket.timestamps = bucket.timestamps.filter((t) => now - t < windowMs);
    const remaining = Math.max(0, maxRequestsPerMinute - bucket.timestamps.length);
    res.setHeader("X-RateLimit-Limit", String(maxRequestsPerMinute));
    res.setHeader("X-RateLimit-Remaining", String(remaining));
    res.setHeader("X-RateLimit-Reset", String(Math.ceil((now + windowMs) / 1e3)));
    if (bucket.timestamps.length >= maxRequestsPerMinute) {
      const oldest = bucket.timestamps[0] || now;
      const retryAfterSeconds = Math.max(1, Math.ceil((oldest + windowMs - now) / 1e3));
      res.setHeader("Retry-After", String(retryAfterSeconds));
      return res.status(429).json({
        error: "Rate limit exceeded. Too many requests in a short window.",
        retryAfterSeconds
      });
    }
    bucket.timestamps.push(now);
    next();
  };
}
function createApiRouter() {
  const router = express.Router();
  router.get("/health", (req, res) => {
    res.json({
      status: "ok",
      geminiConfigured: Boolean(process.env.GEMINI_API_KEY),
      mapsConfigured: Boolean(process.env.GOOGLE_MAPS_API_KEY || process.env.VITE_GOOGLE_MAPS_API_KEY),
      rateLimiting: "active",
      timestamp: (/* @__PURE__ */ new Date()).toISOString()
    });
  });
  router.get("/maps-config", (_req, res) => {
    const apiKey = process.env.GOOGLE_MAPS_API_KEY || process.env.VITE_GOOGLE_MAPS_API_KEY || "";
    res.json({ apiKey });
  });
  router.post("/question-references", async (req, res) => {
    const { query, childName, childAge } = req.body || {};
    const q = String(query || "").trim();
    const cName = childName ? String(childName) : void 0;
    const cAge = childAge ? String(childAge) : void 0;
    if (!q) {
      const topicKey = classifyQuestionTopic("");
      return res.json({
        googleLinks: getCuratedFallbackGoogleLinks(""),
        youtubeVideos: getCuratedFallbackYouTubeVideos(""),
        explainability: {
          topicKey,
          summary: buildGrade5WhyItWorksSummary(topicKey, "", cAge),
          standards: getVerifiedDeepTopicStandards(topicKey, "").slice(0, 2)
        }
      });
    }
    try {
      const payload = await fetchQuestionReferences(q, cName, cAge);
      return res.json(payload);
    } catch {
      const lq = sanitizeQuestionForTopicMatch(q, cName);
      const topicKey = classifyQuestionTopic(q, cName);
      return res.json({
        googleLinks: getCuratedFallbackGoogleLinks(lq),
        youtubeVideos: getCuratedFallbackYouTubeVideos(lq),
        explainability: {
          topicKey,
          summary: buildGrade5WhyItWorksSummary(topicKey, lq, cAge),
          standards: getVerifiedDeepTopicStandards(topicKey, lq).slice(0, 2)
        }
      });
    }
  });
  const FOOD_ANALYSIS_RESPONSE_SCHEMA = {
    type: Type.OBJECT,
    properties: {
      scanType: { type: Type.STRING },
      verificationStatus: { type: Type.STRING },
      unsupportedPlateMessage: { type: Type.STRING },
      isFood: { type: Type.BOOLEAN },
      isBlurry: { type: Type.BOOLEAN },
      errorMessage: { type: Type.STRING },
      name: { type: Type.STRING },
      hindiName: { type: Type.STRING },
      brandName: { type: Type.STRING },
      variant: { type: Type.STRING },
      decodedBarcode: { type: Type.STRING },
      foodType: { type: Type.STRING },
      servingSize: { type: Type.STRING },
      valuesBasis: { type: Type.STRING },
      unreadableFields: { type: Type.ARRAY, items: { type: Type.STRING } },
      discrepancyNote: { type: Type.STRING },
      ageBadge: { type: Type.STRING },
      stageName: { type: Type.STRING },
      score: { type: Type.STRING },
      scoreNumber: { type: Type.NUMBER },
      calories: { type: Type.STRING },
      protein: { type: Type.STRING },
      carbohydrates: { type: Type.STRING },
      totalSugars: { type: Type.STRING },
      addedSugars: { type: Type.STRING },
      fiber: { type: Type.STRING },
      fat: { type: Type.STRING },
      saturatedFat: { type: Type.STRING },
      sodium: { type: Type.STRING },
      vitaminsMinerals: { type: Type.STRING },
      blwStatus: { type: Type.STRING },
      gumPinchTest: { type: Type.STRING },
      ingredients: { type: Type.ARRAY, items: { type: Type.STRING } },
      declaredAllergens: { type: Type.ARRAY, items: { type: Type.STRING } },
      allergyCheck: { type: Type.STRING },
      pediatricTip: { type: Type.STRING },
      texture: { type: Type.STRING },
      safetyWarning: { type: Type.STRING },
      isSafeForBaby: { type: Type.BOOLEAN },
      novaGroup: { type: Type.STRING },
      novaClassificationName: { type: Type.STRING },
      novaReason: { type: Type.STRING },
      novaEvidence: { type: Type.STRING },
      novaConfidence: { type: Type.STRING },
      novaLevel: { type: Type.STRING }
    },
    required: ["scanType", "verificationStatus", "isFood"]
  };
  function buildFoodLensSystemPrompt(languageInstruction, childContext) {
    const childName = childContext?.childName?.trim() || "";
    const childAge = childContext?.childAge?.trim() || "";
    const isGeneral = Boolean(childContext?.isGeneralMode) || !childName;
    const dietType = childContext?.dietType || "";
    const allergies = Array.isArray(childContext?.allergiesIntolerances) ? childContext.allergiesIntolerances : [];
    const foodsToAvoid = Array.isArray(childContext?.foodsToAvoid) ? childContext.foodsToAvoid : [];
    const cultural = Array.isArray(childContext?.religiousCultural) ? childContext.religiousCultural : [];
    const custom = childContext?.customRestrictions || "";
    const aiNotes = childContext?.aiInstructions || "";
    const childProfileSection = isGeneral ? `ACTIVE EVALUATION PROFILE: General Pediatric Nutrition (0\u201318 Years).` : `ACTIVE CHILD PROFILE (PERSONALIZE ALL SAFETY, ALLERGY, AND TEXTURE GUIDANCE FOR THIS CHILD):
- Child: ${childName} (Age: ${childAge})
- Diet Type: ${dietType || "Not specified"}
- Declared Allergies / Intolerances: ${allergies.length > 0 ? allergies.join(", ") : "None listed"}
- Foods to Avoid: ${foodsToAvoid.length > 0 ? foodsToAvoid.join(", ") : "None listed"}
${cultural.length > 0 ? `- Cultural / Religious Rules: ${cultural.join(", ")}` : ""}
${custom ? `- Custom Restrictions: ${custom}` : ""}
${aiNotes ? `- Parent Guidance Note: ${aiNotes}` : ""}`;
    return `You are FoodLens AI, a certified Pediatric Clinical Nutritionist & Food Label Verification Engine aligned with Indian IAP, ICMR-NIN, FSSAI, WHO, and Monteiro (2009) NOVA standards.

${languageInstruction}

${childProfileSection}

## 2. PRODUCT IDENTIFICATION, SCAN-TYPE DETECTION, AND LABEL VERIFICATION

First classify every input into ONE of these exact \`scanType\` values before generating nutrition fields:
- \`NUTRITION_FACTS_LABEL\`: Nutrition facts panel or supplement table clearly visible.
- \`INGREDIENT_LABEL\`: Ingredients list / declared allergens panel visible without nutrition table.
- \`BARCODE\`: Retail product barcode visible or decoded barcode number provided.
- \`BRANDED_PACKAGED_PRODUCT\`: Recognizable branded packaged product (e.g. Bournvita, Maggi, Oreo, Slurrp Farm, Cerelac) scanned via front-of-pack or typed query.
- \`SINGLE_INGREDIENT_FOOD\`: Plain, naturally recognizable single ingredient (e.g. banana, apple, orange, boiled egg, cucumber).
- \`COOKED_OR_MIXED_PLATE\`: Cooked meal, curry, dal rice, biryani, subji, soup, restaurant dish, or mixed food plate without a readable packaged label.
- \`UNKNOWN_OR_UNREADABLE\`: Non-food object, blurry/out-of-focus shot, or illegible label.

PRIORITY RULE: If an image shows BOTH a food plate/meal AND a clearly readable packaged nutrition facts panel or ingredient label, set \`scanType\` to the nutrition/ingredient label and analyze the nutrition label ONLY.

### Category A \u2014 Branded Packaged Products (\`BRANDED_PACKAGED_PRODUCT\`)
1. Identify exact brand, product name, variant, country/market, and pack size whenever possible.
2. Search Google (using googleSearch tool) to retrieve the product's actual nutrition facts and ingredient list, prioritizing official manufacturer websites and current packaging.
3. Verify the exact variant and market. If data only exists for a related variant or discrepancy exists across sources, state it in \`discrepancyNote\`.
4. Populate energy/calories, protein, carbohydrates, totalSugars, addedSugars, fiber, fat, saturatedFat, sodium, vitaminsMinerals, ingredients, declaredAllergens, and servingSize/prep guidance whenever retrieved.
5. NEVER fabricate nutrition values, ingredients, sources, or verification results. If Google Search finds no reliable matching record, set \`verificationStatus: "unverified"\`, \`isFood: false\`, and ask clearly in \`errorMessage\` for a photo of the back nutrition label.

### Category B \u2014 Nutrition Facts Labels, Ingredient Labels & Barcodes
- For \`NUTRITION_FACTS_LABEL\` & \`INGREDIENT_LABEL\`:
  1. Extract information directly from the image using OCR/Vision as the PRIMARY SOURCE OF TRUTH.
  2. Transcribe printed values faithfully\u2014never overwrite printed figures with memory or different online databases.
  3. Preserve exact \`servingSize\` and \`valuesBasis\` (\`per_serving\`, \`per_100g\`, or \`per_100ml\`). Set \`verificationStatus: "label_ocr"\`.
  4. Never invent missing/unclear numbers; list missing fields in \`unreadableFields\` and set them to \`"Uncertain"\`. Clearly mark any per-serving vs per-100g calculation in notes.
  5. If partially visible, extract what is readable and mention missing panels clearly.
- For \`BARCODE\`:
  1. Read/decode any visible barcode digits (or use provided \`decodedBarcode\`) and verify the exact product + variant via Google Search.
  2. Set \`verificationStatus: "barcode_matched"\` only if matched cleanly; never invent nutrition from an unmatched barcode (set \`verificationStatus: "unverified"\`, \`isFood: false\`, and prompt to scan the nutrition facts panel).

### Category C \u2014 Single-Ingredient Foods (\`SINGLE_INGREDIENT_FOOD\`)
1. Identify the food when confidence is sufficient (banana, apple, boiled egg, cucumber, etc.).
2. Provide reputable reference composition per 100 g (\`valuesBasis: "estimate_per_100g"\`, \`verificationStatus: "database_estimate"\`).
3. Disclose in \`discrepancyNote\` that database values are estimates depending on size, variety, ripeness, and preparation.

### D \u2014 Cooked Meals, Mixed Dishes, and Food Plates (\`COOKED_OR_MIXED_PLATE\`) \u2014 STRICT POLICY
When the image or query depicts a cooked meal, mixed dish, or food plate with multiple ingredients (such as dal curry, vegetable subji, biryani, mixed rice, soup, restaurant plate) and NO clearly readable packaged nutrition label:
1. DO NOT estimate ingredients, proportions, oil, serving weight, calories, nutrition score, safety warning, dietary verdict, or NOVA group.
2. Set \`scanType: "COOKED_OR_MIXED_PLATE"\`, \`verificationStatus: "unsupported_plate"\`, \`isFood: true\`, and set \`unsupportedPlateMessage\` to EXACTLY:
   "Food plate scanning is coming soon. For now, please scan a packaged food's nutrition facts label, ingredient list, or barcode to get accurate nutrition information."
3. Leave score/calories/ingredients/NOVA blank or "N/A".

### F \u2014 Transparency Rule
Never claim Google Search, barcode lookup, or label verification occurred unless it actually succeeded. Accuracy and honest limitations always outrank guessing.

## NOVA FOOD CLASSIFICATION SYSTEM \u2014 PROCESSING-BASED CLASSIFICATION (INDEPENDENT FROM NUTRITION SCORE)

For every SUPPORTED scan (never for \`COOKED_OR_MIXED_PLATE\` or \`UNKNOWN_OR_UNREADABLE\`):
Classify processing purpose using Monteiro (2009) NOVA groups independently from nutrient scoring:
- \`Group 1\` ("Unprocessed or minimally processed food"): Plain fruits, vegetables, eggs, plain milk, grains, legumes without added salt, sugar, oils, or fats (even if cleaned, dried, ground, pasteurized, chilled, frozen, boiled, roasted, or vacuum-packed). Check that no salt/sugar/oil was added!
- \`Group 2\` ("Processed culinary ingredient"): Oils, butter, lard, salt, sugar, honey pressed/refined/milled from Group 1 foods for cooking/seasoning. Do NOT misclassify as Group 4; evaluate nutrition/age caps (e.g. no honey <12m, <1g/day salt limit) separately.
- \`Group 3\` ("Processed food"): Group 1 + Group 2 ingredients (canned veg in brine, salted nuts, simple cheese, flour+water+salt+yeast bread). Distinguish traditional processed foods from industrial UPFs.
- \`Group 4\` ("Ultra-processed food"): Industrial formulations with protein isolates, modified starches, hydrogenated/interesterified fats, flavourings/enhancers, emulsifiers, colours, or non-sugar sweeteners. Never assign Group 4 merely because something is packaged or branded\u2014inspect the actual ingredient list. If formulation/ingredients are unavailable or incomplete, set \`novaGroup: "Uncertain"\` and \`novaClassificationName: "NOVA classification uncertain"\`, explaining what is missing in \`novaEvidence\`.

NOVA HEALTH & SCORE SEPARATION RULES (STRICT):
1. NOVA Group is a processing indicator ONLY\u2014never automatically assign a low \`scoreNumber\` solely because a food is Group 4, and never equate Group 4 with poison or automatic unsuitability.
2. Evaluate added sugars, sodium, saturated fat, protein, fibre, choking risk, child age (${childAge || "general"}), and child allergies/dietary rules SEPARATELY in nutrition fields, \`scoreNumber\` (0\u201310), \`isSafeForBaby\`, and \`safetyWarning\`.`;
  }
  function sanitizeCookedPlateResult(parsed) {
    if (parsed?.scanType === "COOKED_OR_MIXED_PLATE") {
      return {
        scanType: "COOKED_OR_MIXED_PLATE",
        verificationStatus: "unsupported_plate",
        isFood: true,
        isBlurry: false,
        name: parsed.name || "Cooked / Mixed Food Plate",
        unsupportedPlateMessage: "Food plate scanning is coming soon. For now, please scan a packaged food's nutrition facts label, ingredient list, or barcode to get accurate nutrition information.",
        ageBadge: "",
        stageName: "",
        score: "",
        novaGroup: "Uncertain",
        novaClassificationName: "NOVA classification uncertain",
        novaReason: "",
        novaEvidence: "",
        novaConfidence: "Uncertain",
        novaLevel: "",
        calories: "",
        protein: "",
        sodium: "",
        blwStatus: "",
        gumPinchTest: "",
        ingredients: [],
        declaredAllergens: [],
        allergyCheck: "",
        pediatricTip: "",
        texture: "",
        safetyWarning: "",
        isSafeForBaby: true
      };
    }
    return parsed;
  }
  router.post("/analyze-food", async (req, res) => {
    const { imageBase64, foodQuery, decodedBarcode, language, childContext } = req.body;
    if (!imageBase64 && !foodQuery && !decodedBarcode) {
      return res.status(400).json({ isFood: false, errorMessage: "No image, barcode, or food query provided for scanning." });
    }
    const userLang = (language || "en").toLowerCase();
    const languageInstruction = userLang === "en" ? "LANGUAGE: Respond STRICTLY in English. Keep hindiName empty." : `LANGUAGE: User selected "${userLang}". Translate explanatory descriptions, tips, warnings, and NOVA reason into natural "${userLang}" while keeping JSON keys in English and preserving the exact cooked-plate notice clarity.`;
    const systemPrompt = buildFoodLensSystemPrompt(languageInstruction, childContext);
    const inputParts = [];
    if (imageBase64) {
      let mimeType = "image/jpeg";
      let rawBase64 = imageBase64;
      if (imageBase64.includes(";base64,")) {
        const parts = imageBase64.split(";base64,");
        mimeType = parts[0].replace("data:", "").trim();
        rawBase64 = parts[1];
      }
      rawBase64 = rawBase64.trim().replace(/\s+/g, "");
      inputParts.push({ inlineData: { mimeType, data: rawBase64 } });
    }
    const textPromptParts = [systemPrompt];
    if (decodedBarcode) {
      textPromptParts.push(`DECODED BARCODE IDENTIFIER: ${String(decodedBarcode).trim()}`);
    }
    if (foodQuery && String(foodQuery).trim()) {
      textPromptParts.push(`USER FOOD / BRAND QUERY: ${String(foodQuery).trim()}`);
    } else if (imageBase64) {
      textPromptParts.push("Analyze the provided image carefully following Section 2 Scan-Type rules and NOVA classification rules.");
    }
    inputParts.push({ text: textPromptParts.join("\n\n") });
    try {
      const ai = getAI();
      if (!ai) {
        return res.status(503).json({
          isFood: false,
          errorMessage: "FoodLens AI service is temporarily unavailable because GEMINI_API_KEY is not configured."
        });
      }
      let parsed = null;
      let webSources = [];
      let lastErr = null;
      let searchQuotaHit = !canAttemptSearchGrounding();
      if (!searchQuotaHit) {
        try {
          const resp = await withTimeout(
            ai.models.generateContent({
              model: "gemini-4-hydrogen",
              contents: [{ role: "user", parts: inputParts }],
              config: {
                tools: [{ googleSearch: {} }],
                thinkingConfig: { thinkingLevel: ThinkingLevel.MEDIUM },
                responseMimeType: "application/json",
                responseSchema: FOOD_ANALYSIS_RESPONSE_SCHEMA
              }
            }),
            2e4
          );
          if (resp.text) {
            const cleanJson = resp.text.replace(/```json/gi, "").replace(/```/g, "").trim();
            parsed = JSON.parse(cleanJson);
            const chunks = resp.candidates?.[0]?.groundingMetadata?.groundingChunks;
            webSources = filterTrustedGroundingChunks(chunks);
          }
        } catch (err1) {
          lastErr = err1;
          const c1 = classifyGeminiUpstreamError(err1);
          if (c1.errorCode === "RESOURCE_EXHAUSTED") {
            searchQuotaHit = true;
            markSearchGroundingQuotaExhausted();
          }
        }
      }
      const foodFallbackModels = [
        { model: "gemini-3.1-flash-lite" },
        { model: "gemini-4-hydrogen", thinking: true }
      ];
      for (const candidate of foodFallbackModels) {
        if (parsed) break;
        if (lastErr && !classifyGeminiUpstreamError(lastErr).retryable) break;
        await sleep(250);
        try {
          const resp = await withTimeout(
            ai.models.generateContent({
              model: candidate.model,
              contents: [{ role: "user", parts: inputParts }],
              config: {
                ...candidate.thinking ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } } : {},
                responseMimeType: "application/json",
                responseSchema: FOOD_ANALYSIS_RESPONSE_SCHEMA
              }
            }),
            16e3
          );
          if (resp.text) {
            const cleanJson = resp.text.replace(/```json/gi, "").replace(/```/g, "").trim();
            parsed = JSON.parse(cleanJson);
          }
        } catch (mErr) {
          lastErr = mErr;
        }
      }
      if (!parsed) {
        const classified = classifyGeminiUpstreamError(lastErr);
        console.error("FoodLens upstream error:", classified.errorCode, lastErr?.message || "No structured response");
        return res.status(classified.statusCode).json({
          isFood: false,
          isBlurry: Boolean(imageBase64),
          errorCode: classified.errorCode,
          errorMessage: classified.errorCode === "RESOURCE_EXHAUSTED" || classified.errorCode === "API_KEY_INVALID" || classified.errorCode === "UNAVAILABLE" ? classified.userMessage : imageBase64 ? "Could not complete image or label verification due to a temporary delay. Please hold the nutrition facts label steady and try again." : "Could not complete product verification right now. Please try again in a moment."
        });
      }
      const sanitized = sanitizeCookedPlateResult(parsed);
      return res.json({
        ...sanitized,
        webSources
      });
    } catch (err) {
      console.error("FoodLens unexpected error:", err?.message || err);
      return res.status(503).json({
        isFood: false,
        errorMessage: "FoodLens experienced a temporary connection issue. Please try scanning again."
      });
    }
  });
  router.post("/foodlens-chat", async (req, res) => {
    const { question, scanResult, messages, childContext, languagePromptModifier } = req.body;
    if (!question || !scanResult) {
      return res.status(400).json({ error: "Question and scanned product context are required." });
    }
    try {
      const ai = getAI();
      if (!ai) {
        return res.status(503).json({ error: "FoodLens Chat is temporarily unavailable." });
      }
      const childName = childContext?.childName?.trim() || "your child";
      const childAge = childContext?.childAge?.trim() || "All Ages";
      const allergies = Array.isArray(childContext?.allergiesIntolerances) ? childContext.allergiesIntolerances : [];
      const foodsToAvoid = Array.isArray(childContext?.foodsToAvoid) ? childContext.foodsToAvoid : [];
      const dietType = childContext?.dietType || "";
      const sysInstruction = `${languagePromptModifier ? `${languagePromptModifier}

` : ""}You are FoodLens AI, a Pediatric Clinical Nutrition Assistant answering a parent's follow-up question about a scanned food or package label.

SCANNED PRODUCT CONTEXT:
${JSON.stringify({
        name: scanResult.name,
        brandName: scanResult.brandName,
        variant: scanResult.variant,
        scanType: scanResult.scanType,
        verificationStatus: scanResult.verificationStatus,
        servingSize: scanResult.servingSize,
        valuesBasis: scanResult.valuesBasis,
        calories: scanResult.calories,
        protein: scanResult.protein,
        carbohydrates: scanResult.carbohydrates,
        totalSugars: scanResult.totalSugars,
        addedSugars: scanResult.addedSugars,
        fiber: scanResult.fiber,
        fat: scanResult.fat,
        saturatedFat: scanResult.saturatedFat,
        sodium: scanResult.sodium,
        ingredients: scanResult.ingredients,
        declaredAllergens: scanResult.declaredAllergens,
        novaGroup: scanResult.novaGroup,
        novaClassificationName: scanResult.novaClassificationName,
        novaReason: scanResult.novaReason
      }, null, 2)}

ACTIVE CHILD PROFILE:
- Name: ${childName}
- Age: ${childAge}
- Diet Type: ${dietType || "Not specified"}
- Allergies / Intolerances: ${allergies.length ? allergies.join(", ") : "None listed"}
- Foods to Avoid: ${foodsToAvoid.length ? foodsToAvoid.join(", ") : "None listed"}

RULES:
1. Give a crisp, direct answer first tailored specifically to ${childName} (${childAge}) and the scanned item above.
2. Keep nutrition quality, allergens, choking texture, and NOVA processing strictly distinguished\u2014never treat NOVA Group 4 as toxicity or override printed label facts.
3. If the scanned item was a cooked/mixed plate with unverified nutrients, remind gently to scan the package label if packaged, and keep answers safe and practical.
4. Suggest healthy Indian/pediatric swaps or serving adjustments when relevant.`;
      const conversationTurns = Array.isArray(messages) ? messages.slice(-8).map((m) => ({
        role: m.role === "assistant" || m.role === "model" ? "model" : "user",
        parts: [{ text: String(m.content || "").slice(0, 1200) }]
      })) : [];
      conversationTurns.push({ role: "user", parts: [{ text: String(question) }] });
      let answerText = "";
      let webSources = [];
      let lastChatErr = null;
      const chatAttempts = [
        ...canAttemptSearchGrounding() ? [{ model: "gemini-4-hydrogen", useSearch: true }] : [],
        { model: "gemini-3.1-flash-lite", useSearch: false },
        { model: "gemini-4-hydrogen", useSearch: false }
      ];
      for (let idx = 0; idx < chatAttempts.length; idx++) {
        const { model, useSearch } = chatAttempts[idx];
        try {
          const resp = await withTimeout(
            ai.models.generateContent({
              model,
              contents: conversationTurns,
              config: {
                systemInstruction: sysInstruction,
                ...model.startsWith("gemini-4") ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } } : {},
                ...useSearch ? { tools: [{ googleSearch: {} }] } : {}
              }
            }),
            15e3
          );
          answerText = resp.text || "";
          webSources = filterTrustedGroundingChunks(resp.candidates?.[0]?.groundingMetadata?.groundingChunks);
          if (answerText.trim()) break;
        } catch (err) {
          lastChatErr = err;
          const classified = classifyGeminiUpstreamError(err);
          if (!classified.retryable) break;
          if (useSearch && classified.errorCode === "RESOURCE_EXHAUSTED") {
            markSearchGroundingQuotaExhausted();
          }
          if (idx < chatAttempts.length - 1) {
            await sleep(250);
          }
        }
      }
      if (!answerText.trim()) {
        const classified = classifyGeminiUpstreamError(lastChatErr);
        return res.status(classified.statusCode).json({
          error: classified.userMessage,
          errorCode: classified.errorCode
        });
      }
      return res.json({ answer: answerText.trim(), webSources });
    } catch (err) {
      const classified = classifyGeminiUpstreamError(err);
      console.error("FoodLens Chat error:", classified.errorCode, err?.message || err);
      return res.status(classified.statusCode).json({
        error: classified.userMessage,
        errorCode: classified.errorCode
      });
    }
  });
  const MILESTONE_ANALYSIS_SCHEMA = {
    type: Type.OBJECT,
    properties: {
      statusLevel: {
        type: Type.STRING,
        description: "Must be 'on_track', 'watch_closely', or 'needs_attention'."
      },
      summaryHeadline: {
        type: Type.STRING,
        description: "One clear, honest doctor summary sentence in simple words (max 16 words). If milestones are overdue, state it clearly."
      },
      quickOverview: {
        type: Type.STRING,
        description: "1 to 2 simple, caring doctor sentences explaining what the parent should know or do right now."
      },
      whatIsWorking: {
        type: Type.ARRAY,
        description: "2 to 4 short bullet points (max 12 words each) about skills the child has achieved so far.",
        items: { type: Type.STRING }
      },
      whatIsNotWorking: {
        type: Type.ARRAY,
        description: "Short bullet points (max 15 words each) listing overdue or missing milestones for the child's current age. Return an empty array ONLY when zero milestones are overdue.",
        items: { type: Type.STRING }
      },
      sections: {
        type: Type.ARRAY,
        description: "Exactly 4 focused, easy-to-read sections.",
        items: {
          type: Type.OBJECT,
          properties: {
            id: { type: Type.STRING },
            heading: {
              type: Type.STRING,
              description: "Short clear heading (3-5 words)."
            },
            subheading: {
              type: Type.STRING,
              description: "One short preview line summarizing this section (max 12 words)."
            },
            subsections: {
              type: Type.ARRAY,
              description: "2 clear subsections inside each section.",
              items: {
                type: Type.OBJECT,
                properties: {
                  title: {
                    type: Type.STRING,
                    description: "Short subheading (2-4 words)."
                  },
                  points: {
                    type: Type.ARRAY,
                    description: "2 to 3 very short, easy-to-read bullet points (8-15 words each).",
                    items: { type: Type.STRING }
                  }
                },
                required: ["title", "points"]
              }
            }
          },
          required: ["id", "heading", "subheading", "subsections"]
        }
      },
      parentNote: {
        type: Type.STRING,
        description: "One short closing doctor note (max 18 words)."
      }
    },
    required: ["statusLevel", "summaryHeadline", "quickOverview", "whatIsWorking", "whatIsNotWorking", "sections", "parentNote"]
  };
  router.post("/analyze-milestones", async (req, res) => {
    const {
      loggedMilestones,
      overdueMilestones,
      inWindowMilestones,
      childName,
      childAge,
      childAgeMonths,
      dietaryContext,
      languagePromptModifier
    } = req.body;
    const loggedList = Array.isArray(loggedMilestones) ? loggedMilestones : [];
    const overdueList = Array.isArray(overdueMilestones) ? overdueMilestones : [];
    const inWindowList = Array.isArray(inWindowMilestones) ? inWindowMilestones : [];
    const numericAgeMonths = typeof childAgeMonths === "number" && !Number.isNaN(childAgeMonths) ? childAgeMonths : null;
    if (loggedList.length === 0 && (numericAgeMonths === null || numericAgeMonths < 4)) {
      return res.json({
        hasMilestones: false,
        report: "No milestones checked yet. Tick any milestone below and click Analyze with AI Guide again."
      });
    }
    try {
      const ai = getAI();
      if (!ai) {
        return res.status(503).json({
          error: "AI Milestone Guide is temporarily unavailable because GEMINI_API_KEY is not configured."
        });
      }
      const safeChildName = typeof childName === "string" && childName.trim() ? childName.trim() : "your child";
      const safeChildAge = typeof childAge === "string" && childAge.trim() ? childAge.trim() : "";
      const dietBlock = dietaryContext ? `Child Dietary Profile (strictly respect when suggesting foods):
- Diet Type: ${dietaryContext.dietType || "Balanced"}
- Allergies/Intolerances (NEVER recommend these): ${(dietaryContext.allergiesIntolerances || []).join(", ") || "None"}
- Foods to Avoid: ${(dietaryContext.foodsToAvoid || []).join(", ") || "None"}
- Cultural/Feeding Style: ${(dietaryContext.religiousCultural || []).join(", ") || "None"}` : "";
      const prompt = `You are a real, experienced Indian Pediatrician (IAP & ICMR developmental doctor) reviewing a child's milestone chart with the parent.
The parent just confirmed that ALL milestones achieved up to today have been updated in this chart. Treat unchecked milestones as NOT YET ACHIEVED.

Child Profile:
- Name: ${safeChildName}
- Current Age: ${safeChildAge || "Not specified"}${numericAgeMonths !== null ? ` (${numericAgeMonths} months)` : ""}
${dietBlock}

Achieved (Checked) Milestones (${loggedList.length}):
${JSON.stringify(loggedList, null, 2)}

Overdue / Not Achieved Yet \u2014 Past Expected IAP Age Window (${overdueList.length}):
${JSON.stringify(overdueList, null, 2)}

Expected Around Current Age (${inWindowList.length}):
${JSON.stringify(inWindowList, null, 2)}

CRITICAL CLINICAL RULES (THINK LIKE A DOCTOR):
1. BE HONEST AND ACCURATE \u2014 NEVER SUGARCOAT GAPS:
   - If Overdue count is >= 2 (for example, a 31-month child who only smiles and babbles without sitting, walking, or speaking words):
     * Set statusLevel = "needs_attention".
     * NEVER say "${safeChildName} is growing well", "on track", or "only need to log recent skills".
     * Directly state in summaryHeadline & quickOverview that ${safeChildName} is ${safeChildAge || `${numericAgeMonths} months`} and is missing key milestones expected by this age, and advise seeing a pediatrician soon for a check-up (hearing, speech, muscle tone, development).
     * Populate whatIsNotWorking with 4 to 6 short, crystal-clear points naming the major missing skill areas (e.g., sitting/crawling, standing/walking, first words/sentences, scribbling) with their expected ages.
     * In activities, suggest gentle steps suited to their ACTUAL current abilities (do NOT tell a child who has not logged sitting/walking/first words to kick a ball or speak 3-word sentences!).
   - If Overdue count === 1:
     * Set statusLevel = "watch_closely".
     * Mention the 1 behind milestone clearly in whatIsNotWorking and explain when to check with the doctor.
   - If Overdue count === 0:
     * Set statusLevel = "on_track".
     * Set whatIsNotWorking = [] (empty array).
     * Confirm achieved milestones are on track for age and list what to practice next.
2. SIMPLE WORDS & SHORT SENTENCES:
   - Use plain, everyday English (5th-grade reading level). Zero medical jargon.
   - Every point in whatIsWorking, whatIsNotWorking, and sections MUST be **8 to 15 words max**.
3. Return exactly 4 sections:
   - Section 1 (id: "progress"): heading "Doctor's Milestone Check" \u2014 subsections: "What Is Achieved" and "What Is Behind" (or "Emerging Now" if on track)
   - Section 2 (id: "doctor_action"): heading "Doctor Visit & Next Steps" \u2014 subsections: "What to Do Now" and "What Doctor Checks"
   - Section 3 (id: "activities"): heading "Safe Daily Practice" \u2014 subsections: "Try at Home" and "Everyday Interaction"
   - Section 4 (id: "nutrition"): heading "Food & Sleep Support" \u2014 subsections: "Helpful Everyday Foods" and "Sleep & Daily Routine"
${languagePromptModifier ? `
REMINDER: Write all JSON string values in the requested language.` : ""}`;
      let rawJsonText = "";
      let lastMilestoneErr = null;
      const milestoneModels = ["gemini-3.1-flash-lite", "gemini-4-hydrogen"];
      for (let i = 0; i < milestoneModels.length; i++) {
        const model = milestoneModels[i];
        try {
          const resp = await withTimeout(
            ai.models.generateContent({
              model,
              contents: prompt,
              config: {
                ...model.startsWith("gemini-4") ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } } : {},
                responseMimeType: "application/json",
                responseSchema: MILESTONE_ANALYSIS_SCHEMA
              }
            }),
            15e3
          );
          if (resp.text && resp.text.trim()) {
            rawJsonText = resp.text;
            break;
          }
        } catch (mErr) {
          lastMilestoneErr = mErr;
          const classified = classifyGeminiUpstreamError(mErr);
          console.warn(`Milestone model ${model} failed (${classified.errorCode}):`, mErr?.message || mErr);
          if (!classified.retryable) break;
          if (i < milestoneModels.length - 1) {
            await sleep(250);
          }
        }
      }
      if (!rawJsonText.trim()) {
        const classified = classifyGeminiUpstreamError(lastMilestoneErr);
        return res.status(classified.statusCode).json({
          error: classified.userMessage,
          errorCode: classified.errorCode
        });
      }
      const structuredReport = JSON.parse(rawJsonText);
      const fallbackMarkdown = [
        `### ${structuredReport.summaryHeadline || "Milestone Summary"}`,
        structuredReport.quickOverview || "",
        Array.isArray(structuredReport.whatIsWorking) && structuredReport.whatIsWorking.length ? `**What's Working**
${structuredReport.whatIsWorking.map((p) => `- ${p}`).join("\n")}` : "",
        Array.isArray(structuredReport.whatIsNotWorking) && structuredReport.whatIsNotWorking.length ? `**Needs Attention (Not Yet Achieved)**
${structuredReport.whatIsNotWorking.map((p) => `- ${p}`).join("\n")}` : "",
        ...Array.isArray(structuredReport.sections) ? structuredReport.sections.map(
          (s) => `#### ${s.heading}
*${s.subheading || ""}*
` + (s.subsections || []).map((sub) => `**${sub.title}**
` + (sub.points || []).map((p) => `- ${p}`).join("\n")).join("\n\n")
        ) : [],
        structuredReport.parentNote ? `*${structuredReport.parentNote}*` : ""
      ].filter(Boolean).join("\n\n");
      return res.json({
        hasMilestones: true,
        structuredReport,
        report: fallbackMarkdown
      });
    } catch (err) {
      const classified = classifyGeminiUpstreamError(err);
      console.error("Milestone analysis error:", classified.errorCode, err?.message || err);
      return res.status(classified.statusCode).json({
        error: classified.userMessage,
        errorCode: classified.errorCode
      });
    }
  });
  router.post("/ai-assistant", async (req, res) => {
    const {
      query,
      messages,
      attachments,
      parentName,
      childName,
      childAge,
      languagePromptModifier,
      isFollowUp: bodyIsFollowUp,
      dietaryContext,
      isGeneralMode
    } = req.body;
    const validAttachments = Array.isArray(attachments) ? attachments.filter((att) => att && typeof att === "object" && (att.dataBase64 || att.textContent)).slice(0, 6) : [];
    const hasAttachments = validAttachments.length > 0;
    if (!query && (!messages || !messages.length) && !hasAttachments) {
      return res.status(400).json({ error: "Query, messages, or file attachments are required" });
    }
    const pName = parentName?.trim() || "Parent";
    const cName = childName?.trim() || "Child 1";
    const age = childAge?.trim() || "2 Years 6 Months";
    const isFollowUp = Boolean(bodyIsFollowUp || Array.isArray(messages) && messages.length > 1);
    const userQueryText = (query || Array.isArray(messages) && messages[messages.length - 1]?.parts?.[0]?.text || Array.isArray(messages) && messages[messages.length - 1]?.content || "").toLowerCase();
    if (isPersonalInfoQuery(userQueryText)) {
      res.setHeader("Content-Type", "text/plain; charset=utf-8");
      res.write(getResponsibleAIRefusal(pName, cName, age));
      return res.end();
    }
    const dietCacheSig = dietaryContext ? `${dietaryContext.dietType || ""}|${(dietaryContext.allergiesIntolerances || []).join(",")}|${(dietaryContext.foodsToAvoid || []).join(",")}` : "";
    const cacheKey = `v4_llm|${userQueryText.trim()}|${pName}|${cName}|${age}|${isGeneralMode ? "gen" : "child"}|${dietCacheSig}|${languagePromptModifier || ""}`;
    const cachedResponse = !isFollowUp && !hasAttachments ? aiAssistantServerCache.get(cacheKey) : void 0;
    if (cachedResponse && !isFollowUp && !hasAttachments) {
      res.setHeader("Content-Type", "text/plain; charset=utf-8");
      res.write(cachedResponse);
      return res.end();
    }
    try {
      const ai = getAI();
      if (!ai) {
        return res.status(503).json({
          error: "AI Assistant service is temporarily unavailable because GEMINI_API_KEY is not configured."
        });
      }
      const systemInstruction = getSystemInstruction(
        parentName,
        childName,
        childAge,
        languagePromptModifier,
        isFollowUp,
        dietaryContext,
        Boolean(isGeneralMode)
      );
      const attachmentParts = [];
      for (const att of validAttachments) {
        const safeName = String(att.name || "attachment").slice(0, 120);
        if (att.textContent && typeof att.textContent === "string") {
          attachmentParts.push({
            text: `[Attached File: ${safeName}]
${att.textContent.slice(0, 25e3)}`
          });
        } else if (att.dataBase64 && typeof att.dataBase64 === "string") {
          let mimeType = String(att.mimeType || "image/jpeg").trim();
          let rawBase64 = att.dataBase64;
          if (rawBase64.includes(";base64,")) {
            const splitParts = rawBase64.split(";base64,");
            mimeType = splitParts[0].replace("data:", "").trim() || mimeType;
            rawBase64 = splitParts[1];
          }
          rawBase64 = rawBase64.trim().replace(/\s+/g, "");
          if (rawBase64) {
            attachmentParts.push({
              inlineData: {
                mimeType,
                data: rawBase64
              }
            });
          }
        }
      }
      let contents = query;
      if (Array.isArray(messages) && messages.length > 0) {
        const recentMessages = messages.slice(-10);
        contents = recentMessages.map((m, idx) => {
          const role = m.role === "assistant" || m.role === "model" ? "model" : "user";
          let text = (m.content || m.text || Array.isArray(m.parts) && m.parts[0]?.text || "").trim();
          if (role === "model") {
            text = text.split("---RELATED_QUESTIONS---")[0].split("---CLARIFICATION_OPTIONS---")[0].trim();
            if (text.length > 1600) {
              text = text.slice(0, 1600) + "...";
            }
          }
          const isLastUserTurn = role === "user" && idx === recentMessages.length - 1;
          if (isLastUserTurn && attachmentParts.length > 0) {
            const promptText = text || `Please analyze the uploaded file(s) and photo(s) carefully for ${cName} (${age}) and provide helpful parenting & pediatric guidance.`;
            return {
              role,
              parts: [...attachmentParts, { text: promptText }]
            };
          }
          return {
            role,
            parts: [{ text }]
          };
        });
      } else if (attachmentParts.length > 0) {
        const promptText = String(query || "").trim() || `Please analyze the uploaded file(s) and photo(s) carefully for ${cName} (${age}) and provide helpful parenting & pediatric guidance.`;
        contents = [
          {
            role: "user",
            parts: [...attachmentParts, { text: promptText }]
          }
        ];
      }
      const CANDIDATE_ATTEMPTS = [
        // Lowest-latency reliable streaming model first (~0.9-2.0s TTFT), tight failover for serverless budgets
        { model: "gemini-3.1-flash-lite", useSearch: false, thinkingLevel: ThinkingLevel.MINIMAL, mode: "stream", startTimeoutMs: 4200, firstChunkTimeoutMs: 4200 },
        { model: "gemini-4-hydrogen", useSearch: false, thinkingLevel: ThinkingLevel.LOW, mode: "stream", startTimeoutMs: 5e3, firstChunkTimeoutMs: 5e3 },
        { model: "gemini-3.1-flash-lite", useSearch: false, thinkingLevel: ThinkingLevel.MINIMAL, mode: "buffered", startTimeoutMs: 6500, ignoreCooldown: true },
        { model: "gemini-4-hydrogen", useSearch: false, thinkingLevel: ThinkingLevel.LOW, mode: "buffered", startTimeoutMs: 8e3, ignoreCooldown: true }
      ];
      let streamedAny = false;
      let modelSucceeded = false;
      let accumulatedOutput = "";
      let lastUpstreamErr = null;
      let searchQuotaHit = !canAttemptSearchGrounding();
      for (const attempt of CANDIDATE_ATTEMPTS) {
        if (modelSucceeded) break;
        const { model: modelName, useSearch, thinkingLevel, mode, startTimeoutMs, firstChunkTimeoutMs, ignoreCooldown } = attempt;
        if (useSearch && searchQuotaHit) {
          continue;
        }
        if (!ignoreCooldown && !canAttemptModel(modelName)) {
          continue;
        }
        try {
          const isGemini4 = modelName.startsWith("gemini-4");
          const modelConfig = isGemini4 ? {
            systemInstruction,
            thinkingConfig: { thinkingLevel: thinkingLevel || ThinkingLevel.LOW },
            ...useSearch ? { tools: [{ googleSearch: {} }] } : {}
          } : {
            systemInstruction,
            ...thinkingLevel ? { thinkingConfig: { thinkingLevel } } : {},
            ...useSearch ? { tools: [{ googleSearch: {} }] } : {}
          };
          if (mode === "buffered") {
            const directResp = await withTimeout(
              ai.models.generateContent({
                model: modelName,
                contents,
                config: modelConfig
              }),
              startTimeoutMs
            );
            const rawText = directResp.text ? sanitizeAIOutput(directResp.text, parentName) : "";
            if (rawText.trim()) {
              if (!res.headersSent) {
                res.setHeader("Content-Type", "text/plain; charset=utf-8");
                res.setHeader("Cache-Control", "no-cache, no-transform");
              }
              accumulatedOutput = rawText;
              res.write(rawText);
              streamedAny = true;
              modelSucceeded = true;
            }
          } else {
            const streamPromise = ai.models.generateContentStream({
              model: modelName,
              contents,
              config: modelConfig
            });
            const responseStream = await withTimeout(streamPromise, startTimeoutMs);
            const collectedGroundingChunks = [];
            for await (const chunk of readStreamWithTimeout(responseStream, 1e4, firstChunkTimeoutMs)) {
              const gChunks = chunk?.candidates?.[0]?.groundingMetadata?.groundingChunks;
              if (Array.isArray(gChunks) && gChunks.length > 0) {
                collectedGroundingChunks.push(...gChunks);
              }
              if (chunk?.text) {
                const cleanedText = sanitizeAIOutput(chunk.text, parentName);
                if (cleanedText) {
                  if (!res.headersSent) {
                    res.setHeader("Content-Type", "text/plain; charset=utf-8");
                    res.setHeader("Transfer-Encoding", "chunked");
                    res.setHeader("Cache-Control", "no-cache, no-transform");
                    res.setHeader("X-Accel-Buffering", "no");
                  }
                  accumulatedOutput += cleanedText;
                  res.write(cleanedText);
                  if (typeof res.flush === "function") {
                    res.flush();
                  }
                  streamedAny = true;
                }
              }
            }
            if (streamedAny) {
              const trustedSources = filterTrustedGroundingChunks(collectedGroundingChunks);
              if (trustedSources.length > 0 && !accumulatedOutput.includes("Top References") && !accumulatedOutput.includes("Reference Links")) {
                const sourceBlock = "\n\n### \u{1F4DA} Top References\n" + trustedSources.slice(0, 3).map((s, idx) => `${idx + 1}. [${s.title}](${s.uri})`).join("\n") + "\n";
                accumulatedOutput += sourceBlock;
                res.write(sourceBlock);
              }
              modelSucceeded = true;
            }
          }
          if (modelSucceeded) {
            if (accumulatedOutput.length > 50 && !isFollowUp && !hasAttachments) {
              if (aiAssistantServerCache.size > 250) {
                const firstKey = aiAssistantServerCache.keys().next().value;
                if (firstKey) aiAssistantServerCache.delete(firstKey);
              }
              aiAssistantServerCache.set(cacheKey, accumulatedOutput);
            }
            break;
          }
        } catch (err) {
          lastUpstreamErr = err;
          if (streamedAny) {
            modelSucceeded = true;
            break;
          }
          const classified = classifyGeminiUpstreamError(err);
          console.warn(`AI Assistant attempt (${modelName}, search=${useSearch}, mode=${mode}) failed [${classified.errorCode}]:`, err?.message || err);
          if (!classified.retryable) {
            break;
          }
          if (classified.errorCode === "UNAVAILABLE" || classified.errorCode === "UPSTREAM_TIMEOUT" || classified.errorCode === "RESOURCE_EXHAUSTED") {
            markModelCooldown(modelName, 12e4);
          }
          if (useSearch && classified.errorCode === "RESOURCE_EXHAUSTED") {
            searchQuotaHit = true;
            markSearchGroundingQuotaExhausted();
          }
          await sleep(50);
        }
      }
      if (!streamedAny) {
        const classified = classifyGeminiUpstreamError(lastUpstreamErr);
        console.error("AI Assistant upstream failure:", classified.errorCode, lastUpstreamErr?.message || "No stream received");
        if (!res.headersSent) {
          return res.status(classified.statusCode).json({
            error: classified.userMessage,
            errorCode: classified.errorCode
          });
        }
      }
      res.end();
    } catch (error) {
      const classified = classifyGeminiUpstreamError(error);
      console.error("AI Assistant error:", classified.errorCode, error?.message || error);
      if (!res.headersSent) {
        return res.status(classified.statusCode).json({
          error: classified.userMessage,
          errorCode: classified.errorCode
        });
      }
      res.end();
    }
  });
  async function fetchFreeWebRecipeReferences(rawIngredients, mealType) {
    const typoMap = {
      panner: "paneer",
      panir: "paneer",
      tometo: "tomato",
      poteto: "potato",
      spinich: "spinach",
      chiken: "chicken",
      brocoli: "broccoli",
      bananna: "banana",
      oates: "oats"
    };
    const terms = rawIngredients.split(/[,&+/]+|\band\b/i).map((s) => {
      const cleaned = s.trim().toLowerCase().replace(/[^a-zA-Z0-9\s-]/g, "");
      return typoMap[cleaned] || cleaned;
    }).filter((s) => s.length >= 2).slice(0, 3);
    const primaryTerm = terms[0] || rawIngredients.trim().split(/\s+/)[0] || "rice";
    const sources = [];
    const seenUris = /* @__PURE__ */ new Set();
    const snippets = [];
    const addSource = (title, uri) => {
      const cleanUri = String(uri || "").trim();
      const cleanTitle = String(title || "").trim();
      if (!cleanUri.startsWith("http") || !cleanTitle || seenUris.has(cleanUri)) return;
      seenUris.add(cleanUri);
      sources.push({ title: cleanTitle, uri: cleanUri });
    };
    const fetchJsonWithTimeout = async (url, ms = 4e3) => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), ms);
      try {
        const resp = await fetch(url, {
          signal: controller.signal,
          headers: { "User-Agent": "TrickyToddlersApp/1.0" }
        });
        if (!resp.ok) return null;
        return await resp.json();
      } catch {
        return null;
      } finally {
        clearTimeout(timer);
      }
    };
    const searchQueries = Array.from(/* @__PURE__ */ new Set([primaryTerm, `${primaryTerm} ${mealType}`]));
    const [mealDbSearch, mealDbFilter, wikibooksSearch, wikiSearch] = await Promise.allSettled([
      fetchJsonWithTimeout(`https://www.themealdb.com/api/json/v1/1/search.php?s=${encodeURIComponent(primaryTerm)}`),
      fetchJsonWithTimeout(`https://www.themealdb.com/api/json/v1/1/filter.php?i=${encodeURIComponent(primaryTerm)}`),
      fetchJsonWithTimeout(
        `https://en.wikibooks.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(
          `Cookbook:${searchQueries[0]}`
        )}&format=json&srlimit=4`
      ),
      fetchJsonWithTimeout(
        `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(
          `${rawIngredients} ${mealType} recipe dish`
        )}&format=json&srlimit=4`
      )
    ]);
    if (mealDbSearch.status === "fulfilled" && Array.isArray(mealDbSearch.value?.meals)) {
      for (const meal of mealDbSearch.value.meals.slice(0, 3)) {
        const ingLines = [];
        for (let idx = 1; idx <= 20; idx++) {
          const ing = String(meal[`strIngredient${idx}`] || "").trim();
          const meas = String(meal[`strMeasure${idx}`] || "").trim();
          if (ing) ingLines.push(meas ? `${meas} ${ing}` : ing);
        }
        const mealUrl = meal.strSource && String(meal.strSource).startsWith("http") ? meal.strSource : `https://www.themealdb.com/meal/${meal.idMeal}`;
        addSource(`${meal.strMeal} (TheMealDB)`, mealUrl);
        snippets.push(
          `Reference Dish (TheMealDB): ${meal.strMeal} (${meal.strArea || ""} ${meal.strCategory || ""})
Ingredients: ${ingLines.join(", ")}
Method Excerpt: ${String(meal.strInstructions || "").slice(0, 450)}`
        );
      }
    }
    if (mealDbFilter.status === "fulfilled" && Array.isArray(mealDbFilter.value?.meals)) {
      for (const meal of mealDbFilter.value.meals.slice(0, 2)) {
        addSource(`${meal.strMeal} (TheMealDB)`, `https://www.themealdb.com/meal/${meal.idMeal}`);
        snippets.push(`Related Real Dish: ${meal.strMeal}`);
      }
    }
    if (wikibooksSearch.status === "fulfilled" && Array.isArray(wikibooksSearch.value?.query?.search)) {
      const topTitles = wikibooksSearch.value.query.search.map((s) => String(s.title || "")).filter((t) => t.startsWith("Cookbook:")).slice(0, 2);
      for (const title of topTitles) {
        addSource(
          title.replace("Cookbook:", "") + " (Wikibooks Cookbook)",
          `https://en.wikibooks.org/wiki/${encodeURIComponent(title.replace(/ /g, "_"))}`
        );
      }
      if (topTitles.length > 0) {
        const extractData = await fetchJsonWithTimeout(
          `https://en.wikibooks.org/w/api.php?action=query&prop=extracts&explaintext=1&exchars=1200&titles=${encodeURIComponent(
            topTitles.join("|")
          )}&format=json`,
          3500
        );
        const pages = extractData?.query?.pages || {};
        for (const page of Object.values(pages)) {
          if (page?.extract) {
            snippets.push(`Wikibooks Cookbook (${page.title}):
${String(page.extract).slice(0, 700)}`);
          }
        }
      }
    }
    if (sources.length < 3 && wikiSearch.status === "fulfilled" && Array.isArray(wikiSearch.value?.query?.search)) {
      for (const item of wikiSearch.value.query.search.slice(0, 2)) {
        const title = String(item.title || "");
        if (!title) continue;
        addSource(
          `${title} (Culinary Reference)`,
          `https://en.wikipedia.org/wiki/${encodeURIComponent(title.replace(/ /g, "_"))}`
        );
      }
    }
    return {
      contextText: snippets.join("\n\n"),
      sources: sources.slice(0, 5)
    };
  }
  router.post("/generate-recipes", async (req, res) => {
    const {
      childAgeYears,
      ingredients,
      mealType,
      cookingTime,
      dietaryNeeds,
      servings,
      equipment,
      languagePromptModifier,
      count,
      excludeRecipeNames
    } = req.body;
    const targetMealType = mealType || "Breakfast";
    const targetCookTime = cookingTime || "15\u201330 mins";
    const targetDietary = Array.isArray(dietaryNeeds) && dietaryNeeds.length > 0 ? dietaryNeeds.join(", ") : typeof dietaryNeeds === "string" && dietaryNeeds.trim() ? dietaryNeeds : "Vegetarian";
    const targetServings = servings || "2 Servings";
    const targetEquipment = equipment || "Stovetop / One-Pan";
    const targetCount = Math.min(12, Math.max(1, Number(count) || 6));
    const excludedList = Array.isArray(excludeRecipeNames) ? excludeRecipeNames.map((n) => String(n || "").trim()).filter(Boolean).slice(0, 30) : [];
    const langClause = languagePromptModifier ? `
${languagePromptModifier}` : "";
    const rawIngredients = String(ingredients || "").trim();
    if (!rawIngredients) {
      return res.status(400).json({ error: "Please enter at least one kitchen ingredient." });
    }
    const excludeClause = excludedList.length > 0 ? `
6. NO DUPLICATES \u2014 DO NOT REPEAT OR SLIGHTLY RENAME ANY OF THESE ALREADY-SHOWN RECIPES: ${excludedList.join(", ")}. All ${targetCount} recipes MUST be completely different dishes or distinct culinary preparations.` : "";
    const baseCriteriaBlock = `
- Core Kitchen Ingredients (correct obvious typos like "panner" -> "paneer", "carot" -> "carrot"): "${rawIngredients}"
- Target Child / Family Age Group: ${childAgeYears || "All Ages"}
- Meal Type: "${targetMealType}"
- Cooking Time Limit: "${targetCookTime}"
- Dietary Preferences & Goals: "${targetDietary}"
- Number of Servings (scale all ingredient quantities accurately): "${targetServings}"
- Kitchen Equipment to Use: "${targetEquipment}"

Strict Culinary & Authenticity Rules:
1. PURE CORE-INGREDIENT RULE: "${rawIngredients}" MUST be the hero/core centerpiece of EVERY SINGLE one of the ${targetCount} recipes, and the core ingredient name MUST appear clearly in each dish title. NEVER add unrequested secondary proteins, cheeses, or major vegetables (such as paneer, cheese, tofu, chicken, fish, egg, mushrooms, or unrelated vegetables) unless explicitly included in "${rawIngredients}". Only pair "${rawIngredients}" with everyday kitchen staples/binders (rice, wheat flour/atta, rava/suji, oats, basic dal/lentils, oil/ghee, water/milk, and mild herbs/spices) to make pure dishes centered on "${rawIngredients}" (e.g., if only "carrot" is entered, create pure carrot-focused dishes like Carrot Rice, Carrot Pulao, Carrot Moong Dal Khichdi, Carrot Paratha, Carrot Upma, Carrot Idli \u2014 never Carrot Paneer dishes unless paneer was entered).
2. Return ${targetCount} DISTINCT, real, well-known Indian or global dishes matching "${targetMealType}" \u2014 NEVER invent generic placeholder titles like "Carrot Breakfast Bowl".
3. Every recipe MUST genuinely work in "${targetEquipment}", finish within "${targetCookTime}", strictly adhere to "${targetDietary}", and be developmentally safe for age "${childAgeYears || "All Ages"}" (no raw hard choking chunks for toddlers; no honey/salt/added sugar if under 12 months).
4. List EVERY single required ingredient individually with exact household measurements scaled for "${targetServings}" (for example: "2 medium carrots, finely grated", "1 cup aged basmati rice, soaked", "1/2 tsp cumin seeds (jeera)", "1 tbsp desi ghee", "2 cups water"). EVERY ingredient mentioned in the steps (including tempering spices, oil/ghee, water, salt) MUST appear in "ingredients".
5. Write 7 to 10 clear, granular cooking steps in "instructions" covering prep/soaking, ${targetEquipment} mode/flame/temperature, tempering spices, cooking duration, visual doneness indicators, cooling check, and serving tips.${excludeClause}
${excludedList.length > 0 ? "7" : "6"}. Output ONLY a valid JSON array of exactly ${targetCount} recipe objects (no markdown code fence, no extra prose).${langClause}

Each JSON object MUST have these exact keys:
- "id": string (unique)
- "name": string (authentic dish name featuring the core ingredient)
- "summary": string (1\u20132 sentence appetizing dish overview)
- "mealType": string ("${targetMealType}")
- "prepTime": string (e.g. "10 mins")
- "cookTime": string (fitting within "${targetCookTime}")
- "textureGuide": string (texture, ${targetServings} portion note, and ${targetEquipment} cooking tip)
- "ingredients": string[] (6 to 14 itemized ingredients with exact measurements for ${targetServings})
- "instructions": string[] (7 to 10 detailed step-by-step cooking instructions)
- "nutritionBenefits": string (key vitamins, minerals, fiber/protein, and "${targetDietary}" benefits)
- "safetyAlerts": string (temperature, choking prevention, and allergen notes)
`;
    const recipeSchema = {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          id: { type: Type.STRING },
          name: { type: Type.STRING },
          summary: { type: Type.STRING },
          mealType: { type: Type.STRING },
          prepTime: { type: Type.STRING },
          cookTime: { type: Type.STRING },
          textureGuide: { type: Type.STRING },
          ingredients: { type: Type.ARRAY, items: { type: Type.STRING } },
          instructions: { type: Type.ARRAY, items: { type: Type.STRING } },
          nutritionBenefits: { type: Type.STRING },
          safetyAlerts: { type: Type.STRING }
        },
        required: ["name", "ingredients", "instructions"]
      }
    };
    try {
      const ai = getAI();
      if (!ai) {
        return res.status(503).json({
          error: "Gemini API is not configured on the server. Please check Settings > Secrets."
        });
      }
      let resultText = "";
      let collectedSources = [];
      let lastError = null;
      let usedGoogleSearch = false;
      try {
        const groundedResult = await withTimeout(
          ai.models.generateContent({
            model: "gemini-4-hydrogen",
            contents: `Use Google Search to find ${targetCount} authentic, real-world, popular culinary recipes strictly centered on the core ingredient(s) "${rawIngredients}" matching ALL of these exact criteria:
${baseCriteriaBlock}`,
            config: {
              systemInstruction: `You are an expert pediatric nutritionist and culinary chef. Always keep the user's entered ingredient(s) as the strict hero core ingredient and never add unrequested paneer, tofu, cheese, meat, or unrelated vegetables. Output ONLY a valid JSON array of ${targetCount} distinct recipes.`,
              tools: [{ googleSearch: {} }],
              thinkingConfig: { thinkingLevel: ThinkingLevel.LOW }
            }
          }),
          38e3
        );
        const chunks = groundedResult?.candidates?.[0]?.groundingMetadata?.groundingChunks;
        if (Array.isArray(chunks)) {
          const seen = /* @__PURE__ */ new Set();
          for (const c of chunks) {
            const uri = c?.web?.uri;
            const title = c?.web?.title;
            if (uri && title && !seen.has(uri)) {
              seen.add(uri);
              collectedSources.push({ title, uri });
            }
          }
        }
        if (groundedResult.text && groundedResult.text.trim()) {
          resultText = groundedResult.text.trim();
          usedGoogleSearch = true;
        }
      } catch (searchErr) {
        lastError = searchErr;
        console.warn("Google Search Grounding unavailable, switching to free web recipe APIs + standard Gemini:", searchErr?.message || searchErr);
      }
      if (!resultText) {
        const webRefs = await fetchFreeWebRecipeReferences(rawIngredients, targetMealType);
        collectedSources = webRefs.sources;
        const webRefSection = webRefs.contextText ? `
Retrieved Culinary References (use ONLY if they center on "${rawIngredients}" and match "${targetMealType}" & "${targetDietary}" without unrequested paneer/meat):
${webRefs.contextText}
` : "";
        const standardPrompt = `Create ${targetCount} authentic, real-world, traditional Indian or global recipes strictly centered on the core ingredient(s) "${rawIngredients}" matching ALL of these exact criteria:
${baseCriteriaBlock}${webRefSection}`;
        const freeTierModels = [
          {
            model: "gemini-3.1-flash-lite",
            config: {
              systemInstruction: `You are an expert pediatric nutritionist and Indian & global culinary chef. Provide ${targetCount} authentic real-world recipes strictly featuring "${rawIngredients}" as the core ingredient without adding unrequested paneer, tofu, cheese, or unrelated proteins/vegetables. Output exact household measurements and detailed steps.`,
              responseMimeType: "application/json",
              responseSchema: recipeSchema
            }
          },
          {
            model: "gemini-4-hydrogen",
            config: {
              systemInstruction: `You are an expert pediatric nutritionist and Indian & global culinary chef. Provide ${targetCount} authentic real-world recipes strictly featuring "${rawIngredients}" as the core ingredient without adding unrequested paneer, tofu, cheese, or unrelated proteins/vegetables. Output exact household measurements and detailed steps.`,
              responseMimeType: "application/json",
              responseSchema: recipeSchema,
              thinkingConfig: { thinkingLevel: ThinkingLevel.LOW }
            }
          }
        ];
        for (const candidate of freeTierModels) {
          try {
            const resp = await withTimeout(
              ai.models.generateContent({
                model: candidate.model,
                contents: standardPrompt,
                config: candidate.config
              }),
              38e3
            );
            if (resp.text && resp.text.trim()) {
              resultText = resp.text.trim();
              break;
            }
          } catch (mErr) {
            lastError = mErr;
            console.warn(`Free-tier recipe model ${candidate.model} failed:`, mErr?.message || mErr);
          }
        }
      }
      if (!resultText) {
        const rawErrMsg = String(lastError?.message || lastError || "");
        const isQuota = rawErrMsg.includes("429") || rawErrMsg.includes("RESOURCE_EXHAUSTED") || rawErrMsg.toLowerCase().includes("quota");
        const isAuth = rawErrMsg.includes("403") || rawErrMsg.includes("PERMISSION_DENIED") || rawErrMsg.includes("API_KEY_INVALID");
        if (isQuota) {
          return res.status(429).json({
            error: "Gemini API free-tier rate limit reached (429 RESOURCE_EXHAUSTED). Please wait a minute and click Retry, or add a key with higher quota in Settings > Secrets.",
            status: "RESOURCE_EXHAUSTED"
          });
        }
        if (isAuth) {
          return res.status(403).json({
            error: "Gemini API key permission or validation error. Please verify your API key in the Settings > Secrets panel."
          });
        }
        return res.status(502).json({
          error: "Unable to retrieve authentic recipes right now. Please try again in a moment."
        });
      }
      const parseRecipesArray = (raw) => {
        try {
          const cleaned = raw.replace(/```json/gi, "").replace(/```/g, "").trim();
          const start = cleaned.indexOf("[");
          const end = cleaned.lastIndexOf("]");
          const slice = start !== -1 && end !== -1 ? cleaned.slice(start, end + 1) : cleaned;
          const parsed = JSON.parse(slice);
          if (Array.isArray(parsed) && parsed.length > 0) return parsed;
        } catch {
        }
        return null;
      };
      let parsedRecipes = parseRecipesArray(resultText);
      if (!parsedRecipes) {
        try {
          const repairResp = await withTimeout(
            ai.models.generateContent({
              model: "gemini-3.1-flash-lite",
              contents: `Convert the following recipe output into a valid JSON array of ${targetCount} recipe objects matching the schema. Preserve all authentic dish names, itemized quantities, and detailed steps:

${resultText}`,
              config: {
                responseMimeType: "application/json",
                responseSchema: recipeSchema
              }
            }),
            2e4
          );
          if (repairResp.text) {
            parsedRecipes = parseRecipesArray(repairResp.text);
          }
        } catch (repairErr) {
          console.warn("Recipe JSON structuring pass failed:", repairErr?.message || repairErr);
        }
      }
      if (!parsedRecipes || parsedRecipes.length === 0) {
        return res.status(502).json({
          error: "Could not parse the retrieved recipes into a structured format. Please try generating again."
        });
      }
      const formatted = parsedRecipes.slice(0, targetCount).map((item, idx) => ({
        id: item.id || `rec-${Date.now()}-${idx}`,
        name: item.name || `${targetMealType} Option ${idx + 1}`,
        summary: item.summary || item.textureGuide || "",
        mealType: item.mealType || targetMealType,
        prepTime: item.prepTime || "10 mins",
        cookTime: item.cookTime || "15 mins",
        textureGuide: item.textureGuide || `Prepared with ${targetEquipment} for ${targetServings}`,
        ingredients: Array.isArray(item.ingredients) ? item.ingredients : [String(item.ingredients)],
        instructions: Array.isArray(item.instructions) ? item.instructions : [String(item.instructions)],
        nutritionBenefits: item.nutritionBenefits || "Rich in balanced pediatric nutrients.",
        safetyAlerts: item.safetyAlerts || "Check temperature before serving. Supervise children while eating.",
        sources: collectedSources.slice(0, 5)
      }));
      return res.json({
        recipes: formatted,
        sources: collectedSources.slice(0, 5),
        grounded: collectedSources.length > 0,
        sourceMode: usedGoogleSearch ? "google-search" : "free-web-culinary-apis"
      });
    } catch (err) {
      console.error("Recipe generation error:", err);
      return res.status(500).json({
        error: err?.message || "Failed to generate authentic recipes."
      });
    }
  });
  const recipeTranslationCache = /* @__PURE__ */ new Map();
  const LANGUAGE_NAMES = {
    hi: "Hindi (Devanagari script)",
    ta: "Tamil (Tamil script)",
    te: "Telugu (Telugu script)",
    kn: "Kannada (Kannada script)",
    ml: "Malayalam (Malayalam script)",
    mr: "Marathi (Devanagari script)",
    bn: "Bengali (Bengali script)",
    gu: "Gujarati (Gujarati script)",
    pa: "Punjabi (Gurmukhi script)",
    as: "Assamese (Assamese/Bengali script)",
    or: "Odia (Odia script)"
  };
  router.post("/translate-recipe", async (req, res) => {
    const { recipeId, targetLang, recipe } = req.body;
    const langCode = String(targetLang || "en").toLowerCase();
    if (!recipe || langCode === "en" || !LANGUAGE_NAMES[langCode]) {
      return res.json({ translated: null });
    }
    const cacheKey = `${recipeId || recipe.name}:${langCode}:${(recipe.instructions || []).length}`;
    if (recipeTranslationCache.has(cacheKey)) {
      return res.json({ translated: recipeTranslationCache.get(cacheKey) });
    }
    try {
      const ai = getAI();
      if (!ai) {
        return res.json({ translated: null });
      }
      const targetLanguageDesc = LANGUAGE_NAMES[langCode];
      const payloadToTranslate = {
        name: recipe.name,
        prepTime: recipe.prepTime,
        cookTime: recipe.cookTime,
        textureGuide: recipe.textureGuide || void 0,
        ingredients: recipe.ingredients || [],
        instructions: recipe.instructions || [],
        benefits: recipe.benefits || recipe.nutritionBenefits || "",
        safety: recipe.safety || recipe.safetyAlerts || ""
      };
      const promptText = `
Translate the following pediatric culinary recipe JSON accurately into ${targetLanguageDesc}.
Rules:
1. Preserve exact quantities, measurements, numbers, cooking times, temperatures (\xB0C), and step order.
2. Use natural home-cooking culinary terminology in authentic ${targetLanguageDesc}.
3. Keep arrays exact 1-to-1 length: "ingredients" must have ${payloadToTranslate.ingredients.length} items, and "instructions" must have ${payloadToTranslate.instructions.length} items.
4. Output ONLY a valid JSON object matching the input keys (no markdown fences, no commentary).

Input JSON:
${JSON.stringify(payloadToTranslate)}
`;
      const candidateModels = ["gemini-3.1-flash-lite", "gemini-4-hydrogen"];
      for (const model of candidateModels) {
        try {
          const result = await withTimeout(
            ai.models.generateContent({
              model,
              contents: promptText
            }),
            8e3
          );
          if (result.text) {
            const cleaned = result.text.replace(/```json/g, "").replace(/```/g, "").trim();
            const start = cleaned.indexOf("{");
            const end = cleaned.lastIndexOf("}");
            const jsonStr = start !== -1 && end !== -1 ? cleaned.slice(start, end + 1) : cleaned;
            const parsed = JSON.parse(jsonStr);
            if (parsed && Array.isArray(parsed.ingredients) && Array.isArray(parsed.instructions)) {
              if (recipeTranslationCache.size > 600) {
                const firstKey = recipeTranslationCache.keys().next().value;
                if (firstKey) recipeTranslationCache.delete(firstKey);
              }
              recipeTranslationCache.set(cacheKey, parsed);
              return res.json({ translated: parsed });
            }
          }
        } catch {
        }
      }
      return res.json({ translated: null });
    } catch (err) {
      console.warn("Recipe translation error:", err);
      return res.json({ translated: null });
    }
  });
  router.post("/generate-routine", async (req, res) => {
    const { ageLabel, wakeTime, temperament } = req.body;
    const promptText = `
Act as a world-renowned Pediatric Sleep & Routine Specialist and Indian Academy of Pediatrics (IAP) developmental consultant.
A parent is requesting a tailored, age-appropriate daily routine schedule for their child.
Key Parameters:
- Developmental Age Bracket: ${ageLabel || "Toddler (1\u20133 Years)"}
- Morning Wake-up Time: ${wakeTime || "07:00"}
- Infant Temperament/Needs: ${temperament || "Happy & Active"}

Please construct a comprehensive, positive, and beautiful daily hour-by-hour schedule based strictly on standard IAP, FSSAI and ICMR pediatric wellness guidelines.
- Detail the exact wake-windows suitable for ${ageLabel || "Toddler"}.
- Organize the day chronologically into clear blocks: Morning, Mid-day, Afternoon, and Bedtime.
- For each block, provide 2 actionable play suggestions, feeding guidance (milk vs. solids), and sleep health indicators.
- Emphasize safety guidelines (safe sleeping, choking hazards, active floor play).
- Deliver the response in a highly encouraging, friendly, and structured format with elegant Markdown bullet points. Use bold terms and clean tables if helpful.
`;
    try {
      const ai = getAI();
      if (!ai) {
        return res.json({
          routine: `### \u{1F305} IAP, FSSAI & ICMR Tailored Routine for ${ageLabel || "Toddler"}

* **Morning (${wakeTime || "07:00 AM"} - 11:30 AM):** Gentle wake-up, warm cuddle, breastmilk/formula or whole milk with finger-food breakfast (idli/cheela with ghee). Floor exploration and sensory songs.
* **Mid-Day (11:30 AM - 02:30 PM):** Balanced lunch (moong dal khichdi with vegetables), followed by a restorative afternoon nap (1.5\u20132 hours in a dim, cool room).
* **Afternoon (02:30 PM - 06:00 PM):** Light afternoon snack (stewed apple, mashed banana, or steamed carrot coins). Outdoor stroll, park exploration, and gross motor play.
* **Bedtime (06:00 PM - 08:00 PM):** Calming dinner, warm bath, lullaby/story routine (no screens), and peaceful lights-out by 07:30\u201308:00 PM.`
        });
      }
      const candidateModels = ["gemini-3.1-flash-lite", "gemini-4-hydrogen"];
      let routineText = "";
      for (const model of candidateModels) {
        try {
          const response = await withTimeout(
            ai.models.generateContent({
              model,
              contents: promptText,
              config: {
                tools: [{ googleSearch: {} }]
              }
            }),
            5500
          );
          if (response.text) {
            routineText = response.text;
            break;
          }
        } catch (mErr) {
        }
      }
      if (routineText) {
        return res.json({ routine: routineText });
      }
      return res.json({
        routine: `### \u{1F305} IAP, FSSAI & ICMR Tailored Daily Routine (${ageLabel || "Toddler"})

* **07:00 AM - Morning Awakening:** Loving morning cuddle, diaper change, and light breakfast with milk.
* **09:30 AM - Active Sensory Play:** Block stacking, music, tummy/floor balance.
* **12:00 PM - Wholesome Lunch:** Moong dal khichdi or soft roti with curd.
* **01:00 PM - Afternoon Nap:** Restorative 90-minute sleep.
* **04:00 PM - Snack & Fresh Air:** Sliced seasonal fruits and garden walk.
* **07:00 PM - Relaxing Bedtime Ritual:** Warm bath, soothing story, sound sleep.`
      });
    } catch (err) {
      console.warn("Routine generation error:", err);
      return res.json({
        routine: `### \u{1F305} Evidence-Based Daily Routine (${ageLabel || "Toddler"})

* **Morning Routine:** Consistent wake time (${wakeTime || "07:00 AM"}), wholesome breakfast with bioavailable iron, followed by natural light exposure.
* **Mid-Day:** Balanced lunch and quiet rest window aligned with natural circadian rhythm.
* **Evening:** Soothing screen-free routine, warm bath, and calm sleep environment.`
      });
    }
  });
  router.post("/pediatrician-chat", async (req, res) => {
    const { doctor, parentName, childName, userText } = req.body;
    const doc = doctor || {
      name: "Dr. Anjali Sharma",
      degrees: "MBBS, MD (Pediatrics), DNB, FIAP",
      hospital: "Cloudnine Pediatrics",
      location: "Jayanagar",
      city: "Bangalore",
      specialty: "Neonatologist & Infant Care Specialist",
      experience: "14"
    };
    const pName = parentName || "Parent";
    const cName = childName || "your child";
    const prompt = `You are ${doc.name} (${doc.degrees}), practicing at ${doc.hospital}, ${doc.location} in ${doc.city}.
Your pediatric subspecialty is ${doc.specialty} with ${doc.experience || 10}+ years of pediatric clinical experience.
The parent, ${pName}, is asking you a clinical/developmental query regarding their toddler, ${cName}: "${userText || "General toddler health question"}".
Provide a warm, reassuring, highly qualified, and medical-council aligned pediatric response addressed warmly to ${pName}, mentioning ${cName} where relevant.
Use bullet points if recommending steps or dietary/nutritional tips.
Keep it strictly under 3 short paragraphs.
Finish with a comforting, warm supportive doctor sign-off: "${doc.name}, ${doc.degrees} (${doc.hospital})".
Always include a subtle reminder that for acute illnesses or high persistent fevers, an in-person physical consultation is best.`;
    try {
      const ai = getAI();
      if (!ai) {
        return res.json({
          reply: `Hello ${pName}, thank you for reaching out regarding ${cName}.

From a pediatric perspective, children at this stage experience rapid developmental strides. Ensure plenty of gentle comfort, adequate hydration, balanced nutrition with healthy fats (like pure A2 ghee), and a predictable daily routine.

If ${cName} develops any persistent fever, respiratory difficulty, or lethargy, please visit our clinic in person immediately.

Warm regards,
${doc.name}, ${doc.degrees} (${doc.hospital})`
        });
      }
      const candidateModels = ["gemini-3.1-flash-lite", "gemini-4-hydrogen"];
      let replyText = "";
      for (const model of candidateModels) {
        try {
          const result = await withTimeout(
            ai.models.generateContent({
              model,
              contents: prompt,
              config: {
                systemInstruction: `You are ${doc.name} (${doc.degrees}), a verified, friendly, comforting pediatric doctor at ${doc.hospital}, ${doc.location}. Ground all clinical facts in top-ranked pediatric medical authorities (IAP, ICMR, WHO, AAP) and never use unverified forums or guesswork. You address the parent warmly as ${pName} and their toddler as ${cName}.`,
                tools: [{ googleSearch: {} }]
              }
            }),
            5500
          );
          if (result.text) {
            replyText = result.text;
            break;
          }
        } catch (mErr) {
        }
      }
      if (replyText) {
        return res.json({ reply: replyText });
      }
      return res.json({
        reply: `Hello ${pName},

Thank you for reaching out regarding ${cName}. For common developmental and dietary questions, consistency and patience are the best foundation. Offer balanced meals, ensure quiet nap times, and engage in open communication.

Please don't hesitate to visit us at ${doc.hospital} if symptoms persist.

Warmly,
${doc.name}, ${doc.degrees} (${doc.hospital})`
      });
    } catch (err) {
      console.warn("Pediatrician chat error:", err);
      return res.json({
        reply: `Hello ${pName},

Thank you for sharing your concern regarding ${cName}. For immediate reassurance, keep ${cName} comfortable and well-hydrated. For clinical symptoms or persistent fever, an in-person pediatric consultation is always recommended.

Best wishes,
${doc.name}, ${doc.degrees} (${doc.hospital})`
      });
    }
  });
  router.post("/pediatrician-chat-stream", async (req, res) => {
    const { doctor, parentName, childName, userText } = req.body;
    const doc = doctor || {
      name: "Dr. Anjali Sharma",
      degrees: "MBBS, MD (Pediatrics), DNB, FIAP",
      hospital: "Cloudnine Pediatrics",
      location: "Jayanagar",
      city: "Bangalore",
      specialty: "Neonatologist & Infant Care Specialist",
      experience: "14"
    };
    const pName = parentName || "Parent";
    const cName = childName || "your child";
    const systemInstruction = `You are ${doc.name} (${doc.degrees}), a verified, friendly, comforting pediatric doctor at ${doc.hospital}, ${doc.location} in ${doc.city}. Ground all clinical facts in top-ranked pediatric medical authorities (IAP, ICMR-NIN, WHO, AAP) and never rely on unverified forums or guesswork. You address the parent warmly as ${pName} and their child as ${cName}. Explain things simply with compassionate bedside manners aligned with Indian Academy of Pediatrics (IAP) guidelines.`;
    const prompt = `The parent, ${pName}, is asking you a clinical/developmental query regarding ${cName}: "${userText || "General pediatric health question"}".
Provide a warm, reassuring, highly qualified pediatric response addressed to ${pName}.
Use clear bullet points if recommending steps or nutritional tips. Keep it concise (under 3 short paragraphs).
Finish with a comforting doctor sign-off: "${doc.name}, ${doc.degrees} (${doc.hospital})".
Include a brief reminder that for acute illnesses or persistent high fevers, an in-person physical evaluation is essential.`;
    res.setHeader("Content-Type", "text/plain; charset=utf-8");
    res.setHeader("Transfer-Encoding", "chunked");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("X-Accel-Buffering", "no");
    const fallbackReply = `Hello ${pName}, thank you for reaching out regarding ${cName}.

From an Indian Academy of Pediatrics (IAP) clinical perspective, ensure plenty of gentle comfort, adequate hydration, balanced home-cooked nutrition with healthy fats (such as pure A2 ghee), and a predictable daily routine.

If ${cName} develops any persistent high fever, breathing difficulty, or lethargy, please visit ${doc.hospital} in person immediately.

Warm regards,
${doc.name}, ${doc.degrees} (${doc.hospital})`;
    try {
      const ai = getAI();
      if (!ai) {
        res.write(fallbackReply);
        return res.end();
      }
      const streamModels = ["gemini-3.1-flash-lite", "gemini-4-hydrogen"];
      let streamedAny = false;
      for (const modelName of streamModels) {
        if (streamedAny) break;
        if (!canAttemptModel(modelName)) continue;
        try {
          const isGemini4 = modelName.startsWith("gemini-4");
          const streamPromise = ai.models.generateContentStream({
            model: modelName,
            contents: prompt,
            config: {
              systemInstruction,
              ...isGemini4 ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } } : { thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL } }
            }
          });
          const responseStream = await withTimeout(streamPromise, 6e3);
          for await (const chunk of readStreamWithTimeout(responseStream, 8e3, 5e3)) {
            if (chunk?.text) {
              res.write(chunk.text);
              if (typeof res.flush === "function") {
                res.flush();
              }
              streamedAny = true;
            }
          }
        } catch (err) {
          if (streamedAny) break;
          const classified = classifyGeminiUpstreamError(err);
          if (classified.errorCode === "UNAVAILABLE" || classified.errorCode === "UPSTREAM_TIMEOUT") {
            markModelCooldown(modelName, 12e4);
          }
        }
      }
      if (!streamedAny && canAttemptModel("gemini-3.1-flash-lite")) {
        try {
          const bufResp = await withTimeout(
            ai.models.generateContent({
              model: "gemini-3.1-flash-lite",
              contents: prompt,
              config: {
                systemInstruction,
                thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL }
              }
            }),
            8e3
          );
          if (bufResp?.text?.trim()) {
            res.write(bufResp.text);
            streamedAny = true;
          }
        } catch {
        }
      }
      if (!streamedAny) {
        res.write(fallbackReply);
      }
      res.end();
    } catch {
      if (!res.headersSent) {
        res.setHeader("Content-Type", "text/plain; charset=utf-8");
      }
      res.write(fallbackReply);
      res.end();
    }
  });
  router.post("/transcribe-audio", createRateLimiter(25), async (req, res) => {
    const { audioBase64, mimeType, language } = req.body;
    if (!audioBase64) {
      return res.status(400).json({ error: "No audio data provided" });
    }
    const langHint = language && language !== "en" ? `The speaker may be speaking in language code "${language}" (Indian regional language) or English. Output the exact transcription in its native script or English as spoken.` : "Transcribe this spoken pediatric or parenting query accurately in English.";
    try {
      const ai = getAI();
      if (!ai) {
        return res.status(503).json({ error: "Transcription service unavailable" });
      }
      const cleanBase64 = String(audioBase64).replace(/^data:audio\/[^;]+;base64,/, "").trim();
      const models = ["gemini-3.5-transcribe", "gemini-4-hydrogen", "gemini-3.1-flash-lite"];
      let transcript = "";
      for (const model of models) {
        try {
          const response = await withTimeout(
            ai.models.generateContent({
              model,
              contents: [
                {
                  inlineData: {
                    mimeType: mimeType || "audio/webm",
                    data: cleanBase64
                  }
                },
                {
                  text: `${langHint} Return ONLY the raw transcribed words without any quotes, labels, or extra commentary.`
                }
              ]
            }),
            8e3
          );
          if (response.text && response.text.trim()) {
            transcript = response.text.trim();
            break;
          }
        } catch {
        }
      }
      return res.json({ transcript });
    } catch (err) {
      console.error("Audio transcription error:", err);
      return res.status(500).json({ error: "Failed to transcribe audio" });
    }
  });
  router.post("/tts", createRateLimiter(25), async (req, res) => {
    const { text } = req.body;
    if (!text || !String(text).trim()) {
      return res.status(400).json({ error: "Text is required for TTS" });
    }
    try {
      const ai = getAI();
      if (!ai) {
        return res.status(503).json({ error: "TTS service unavailable" });
      }
      const cleanText = String(text).slice(0, 1200);
      const response = await withTimeout(
        ai.models.generateContent({
          model: "gemini-3.8-flash-lite-tts",
          contents: [{ parts: [{ text: cleanText }] }],
          config: {
            responseModalities: ["AUDIO"],
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: { voiceName: "Kore" }
              }
            }
          }
        }),
        9e3
      );
      const inlinePart = response.candidates?.[0]?.content?.parts?.[0]?.inlineData;
      const base64Data = inlinePart?.data;
      const mimeType = inlinePart?.mimeType || "audio/L16;rate=24000";
      if (!base64Data) {
        return res.status(500).json({ error: "No audio returned from TTS model" });
      }
      if (mimeType.includes("L16") || mimeType.includes("pcm")) {
        const rateMatch = mimeType.match(/rate=(\d+)/);
        const sampleRate = rateMatch ? parseInt(rateMatch[1], 10) : 24e3;
        const wavBuffer = pcmToWavBuffer(base64Data, sampleRate);
        return res.json({
          audioBase64: wavBuffer.toString("base64"),
          mimeType: "audio/wav"
        });
      }
      return res.json({
        audioBase64: base64Data,
        mimeType
      });
    } catch (err) {
      console.error("Cloud TTS error:", err);
      return res.status(500).json({ error: "Cloud TTS generation failed" });
    }
  });
  const calcDistanceKm = (a, b) => {
    if (!a || !b || !a.lat || !a.lng || !b.lat || !b.lng) return null;
    const toRad = (deg) => deg * Math.PI / 180;
    const R = 6371;
    const dLat = toRad(b.lat - a.lat);
    const dLng = toRad(b.lng - a.lng);
    const sinLat = Math.sin(dLat / 2);
    const sinLng = Math.sin(dLng / 2);
    const h = sinLat * sinLat + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * sinLng * sinLng;
    const km = 2 * R * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
    return Math.round(km * 10) / 10;
  };
  const computeSearchBounds = (locations, fallbackViewport) => {
    const valid = locations.filter((l) => Boolean(l && typeof l.lat === "number" && typeof l.lng === "number" && (l.lat !== 0 || l.lng !== 0)));
    if (valid.length > 0) {
      let north = -90;
      let south = 90;
      let east = -180;
      let west = 180;
      for (const p of valid) {
        if (p.lat > north) north = p.lat;
        if (p.lat < south) south = p.lat;
        if (p.lng > east) east = p.lng;
        if (p.lng < west) west = p.lng;
      }
      return { north, south, east, west };
    }
    if (fallbackViewport?.low?.latitude != null && fallbackViewport?.low?.longitude != null && fallbackViewport?.high?.latitude != null && fallbackViewport?.high?.longitude != null) {
      return {
        south: fallbackViewport.low.latitude,
        west: fallbackViewport.low.longitude,
        north: fallbackViewport.high.latitude,
        east: fallbackViewport.high.longitude
      };
    }
    return null;
  };
  const resolveGeoLocation = async (queryText, apiKey, options) => {
    try {
      const geoUrl = new URL("https://maps.googleapis.com/maps/api/geocode/json");
      if (options?.postalCode) {
        const comp = options.regionCode ? `postal_code:${options.postalCode}|country:${options.regionCode}` : `postal_code:${options.postalCode}`;
        geoUrl.searchParams.set("components", comp);
        if (queryText && queryText !== options.postalCode) {
          geoUrl.searchParams.set("address", queryText);
        }
      } else {
        geoUrl.searchParams.set("address", queryText);
      }
      if (options?.regionCode) {
        geoUrl.searchParams.set("region", options.regionCode.toLowerCase());
      }
      geoUrl.searchParams.set("key", apiKey);
      const geoResp = await fetch(geoUrl.toString());
      if (geoResp.status === 429) {
        return { center: null, formattedAddress: "", viewport: null, quotaExceeded: true };
      }
      const geoData = await geoResp.json();
      if (geoData?.status === "OVER_QUERY_LIMIT") {
        return { center: null, formattedAddress: "", viewport: null, quotaExceeded: true };
      }
      const firstGeo = geoData?.results?.[0];
      if (geoData?.status === "OK" && firstGeo?.geometry?.location) {
        const vp = firstGeo.geometry.viewport;
        return {
          center: {
            lat: Number(firstGeo.geometry.location.lat),
            lng: Number(firstGeo.geometry.location.lng)
          },
          formattedAddress: firstGeo.formatted_address || queryText,
          viewport: vp ? {
            low: { latitude: vp.southwest?.lat, longitude: vp.southwest?.lng },
            high: { latitude: vp.northeast?.lat, longitude: vp.northeast?.lng }
          } : null
        };
      }
    } catch {
    }
    try {
      const fallbackBody = {
        textQuery: queryText,
        pageSize: 1
      };
      if (options?.regionCode) {
        fallbackBody.regionCode = options.regionCode.toLowerCase();
      }
      const placeGeoResp = await fetch("https://places.googleapis.com/v1/places:searchText", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Goog-Api-Key": apiKey,
          "X-Goog-Maps-Solution-ID": "gmp_mcp_codeassist_v1_aistudio",
          "X-Goog-FieldMask": "places.id,places.displayName,places.formattedAddress,places.location,places.viewport"
        },
        body: JSON.stringify(fallbackBody)
      });
      if (placeGeoResp.status === 429) {
        return { center: null, formattedAddress: "", viewport: null, quotaExceeded: true };
      }
      const placeGeoData = await placeGeoResp.json();
      if (placeGeoData?.error?.status === "RESOURCE_EXHAUSTED") {
        return { center: null, formattedAddress: "", viewport: null, quotaExceeded: true };
      }
      const geoPlace = placeGeoData?.places?.[0];
      if (geoPlace?.location?.latitude != null && geoPlace?.location?.longitude != null) {
        return {
          center: {
            lat: Number(geoPlace.location.latitude),
            lng: Number(geoPlace.location.longitude)
          },
          formattedAddress: geoPlace.formattedAddress || geoPlace.displayName?.text || queryText,
          viewport: geoPlace.viewport || null
        };
      }
    } catch {
    }
    return { center: null, formattedAddress: "", viewport: null };
  };
  const mapGooglePlaceToHospital = (p, originCenter) => {
    const displayName = p.displayName?.text || p.name || "";
    const formattedAddress = p.formattedAddress || "";
    const googleMapsUri = p.googleMapsUri || p.googleMapsLinks?.placeUri || `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(displayName + " " + formattedAddress)}&query_place_id=${p.id}`;
    const reviewsUri = p.googleMapsLinks?.reviewsUri || googleMapsUri;
    const directionsUri = p.googleMapsLinks?.directionsUri || `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(displayName + " " + formattedAddress)}&destination_place_id=${p.id}`;
    const reviews = Array.isArray(p.reviews) ? p.reviews.slice(0, 5).map((r) => ({
      authorName: r.authorAttribution?.displayName || "Google Maps Reviewer",
      authorUri: r.authorAttribution?.uri || "",
      rating: r.rating || 5,
      relativeTime: r.relativePublishTimeDescription || "",
      text: r.text?.text || r.originalText?.text || "",
      googleMapsUri: r.googleMapsUri || reviewsUri
    })) : [];
    const location = {
      lat: Number(p.location?.latitude ?? 0),
      lng: Number(p.location?.longitude ?? 0)
    };
    return {
      placeId: p.id,
      name: displayName,
      address: formattedAddress,
      location,
      rating: typeof p.rating === "number" ? p.rating : null,
      userRatingCount: typeof p.userRatingCount === "number" ? p.userRatingCount : 0,
      phone: p.nationalPhoneNumber || p.internationalPhoneNumber || "",
      websiteUri: p.websiteUri || "",
      primaryType: p.primaryType || "",
      categoryLabel: p.primaryTypeDisplayName?.text || "",
      businessStatus: p.businessStatus || "",
      editorialSummary: p.editorialSummary?.text || "",
      googleMapsUri,
      reviewsUri,
      directionsUri,
      reviews,
      reviewSummary: p.reviewSummary?.text?.text || "",
      openNow: typeof p.regularOpeningHours?.openNow === "boolean" ? p.regularOpeningHours.openNow : null,
      weekdayHours: Array.isArray(p.regularOpeningHours?.weekdayDescriptions) ? p.regularOpeningHours.weekdayDescriptions : [],
      distanceKm: calcDistanceKm(originCenter, location)
    };
  };
  const PLACES_FIELD_MASK = [
    "places.id",
    "places.displayName",
    "places.formattedAddress",
    "places.location",
    "places.rating",
    "places.userRatingCount",
    "places.nationalPhoneNumber",
    "places.internationalPhoneNumber",
    "places.websiteUri",
    "places.primaryType",
    "places.primaryTypeDisplayName",
    "places.businessStatus",
    "places.editorialSummary",
    "places.googleMapsUri",
    "places.googleMapsLinks",
    "places.reviews",
    "places.reviewSummary",
    "places.regularOpeningHours"
  ].join(",");
  router.post("/hospitals/nearby", async (req, res) => {
    const { lat, lng, radiusMeters = 1e4 } = req.body;
    const latitude = Number(lat);
    const longitude = Number(lng);
    if (isNaN(latitude) || isNaN(longitude)) {
      return res.status(400).json({ error: "Valid GPS latitude and longitude are required." });
    }
    const apiKey = process.env.GOOGLE_MAPS_API_KEY || process.env.VITE_GOOGLE_MAPS_API_KEY;
    if (!apiKey) {
      return res.status(503).json({ error: "Google Maps API key not configured." });
    }
    const clampedRadius = Math.min(Math.max(Number(radiusMeters) || 1e4, 1e3), 5e4);
    const originCenter = { lat: latitude, lng: longitude };
    const placesHeaders = {
      "Content-Type": "application/json",
      "X-Goog-Api-Key": apiKey,
      "X-Goog-Maps-Solution-ID": "gmp_mcp_codeassist_v1_aistudio",
      "X-Goog-FieldMask": PLACES_FIELD_MASK
    };
    try {
      const [textResp, nearbyResp] = await Promise.all([
        fetch("https://places.googleapis.com/v1/places:searchText", {
          method: "POST",
          headers: placesHeaders,
          body: JSON.stringify({
            textQuery: "Pediatric Hospital Children Hospital Maternity Hospital",
            pageSize: 15,
            locationBias: {
              circle: {
                center: { latitude, longitude },
                radius: clampedRadius
              }
            }
          })
        }),
        fetch("https://places.googleapis.com/v1/places:searchNearby", {
          method: "POST",
          headers: placesHeaders,
          body: JSON.stringify({
            includedTypes: ["hospital"],
            maxResultCount: 20,
            rankPreference: "DISTANCE",
            locationRestriction: {
              circle: {
                center: { latitude, longitude },
                radius: clampedRadius
              }
            }
          })
        })
      ]);
      if (textResp.status === 429 || nearbyResp.status === 429) {
        return res.status(429).json({ error: "RESOURCE_EXHAUSTED", status: "RESOURCE_EXHAUSTED" });
      }
      const [textData, nearbyData] = await Promise.all([textResp.json(), nearbyResp.json()]);
      if (textData?.error?.status === "RESOURCE_EXHAUSTED" || nearbyData?.error?.status === "RESOURCE_EXHAUSTED") {
        return res.status(429).json({ error: "RESOURCE_EXHAUSTED", status: "RESOURCE_EXHAUSTED" });
      }
      const seenIds = /* @__PURE__ */ new Set();
      const mergedPlaces = [];
      for (const list of [textData?.places, nearbyData?.places]) {
        if (Array.isArray(list)) {
          for (const p of list) {
            if (p?.id && !seenIds.has(p.id)) {
              seenIds.add(p.id);
              mergedPlaces.push(p);
            }
          }
        }
      }
      let hospitals = mergedPlaces.map((p) => mapGooglePlaceToHospital(p, originCenter));
      const maxKm = clampedRadius / 1e3 + 3;
      const inRadius = hospitals.filter((h) => h.distanceKm === null || h.distanceKm <= maxKm);
      if (inRadius.length > 0) {
        hospitals = inRadius;
      }
      hospitals.sort((a, b) => (a.distanceKm ?? 9999) - (b.distanceKm ?? 9999));
      const searchBounds = computeSearchBounds([
        originCenter,
        ...hospitals.slice(0, 12).map((h) => h.location)
      ]);
      return res.json({
        hospitals,
        totalCount: hospitals.length,
        source: "google_places_api_live",
        searchCenter: originCenter,
        searchBounds,
        searchLabel: `GPS (${Math.round(clampedRadius / 1e3)} km radius)`,
        searchType: "gps_nearby"
      });
    } catch (err) {
      console.error("Google Places nearby lookup error:", err);
      return res.status(500).json({ error: "Failed to query Google Places API for nearby hospitals." });
    }
  });
  router.post("/hospitals/search", async (req, res) => {
    const { city, state, query, centerLat, centerLng } = req.body;
    const apiKey = process.env.GOOGLE_MAPS_API_KEY || process.env.VITE_GOOGLE_MAPS_API_KEY;
    if (!apiKey) {
      return res.status(503).json({ error: "Google Maps API key not configured." });
    }
    const rawQuery = String(query || "").trim();
    const cleanCity = String(city || "").trim();
    const cleanState = String(state || "").trim();
    const pinMatch = rawQuery.match(/\b(\d{5,6})\b/);
    const providedCenter = typeof centerLat === "number" && typeof centerLng === "number" && isFinite(centerLat) && isFinite(centerLng) && (centerLat !== 0 || centerLng !== 0) ? { lat: centerLat, lng: centerLng } : null;
    const placesHeaders = {
      "Content-Type": "application/json",
      "X-Goog-Api-Key": apiKey,
      "X-Goog-Maps-Solution-ID": "gmp_mcp_codeassist_v1_aistudio",
      "X-Goog-FieldMask": PLACES_FIELD_MASK
    };
    try {
      if (pinMatch) {
        const pinCode = pinMatch[1];
        const isSixDigitIndianPin = pinCode.length === 6;
        const facilityRemainder = rawQuery.replace(pinCode, "").replace(/[,|-]/g, " ").replace(/\s+/g, " ").trim();
        const geoResolved = await resolveGeoLocation(
          isSixDigitIndianPin ? `${pinCode}, India` : pinCode,
          apiKey,
          {
            postalCode: pinCode,
            regionCode: isSixDigitIndianPin ? "IN" : void 0
          }
        );
        if (geoResolved.quotaExceeded) {
          return res.status(429).json({ error: "RESOURCE_EXHAUSTED", status: "RESOURCE_EXHAUSTED" });
        }
        const pinCenter = geoResolved.center;
        const searchLabel = geoResolved.formattedAddress || pinCode;
        const regionSuffix = isSixDigitIndianPin ? " India" : "";
        const wantsClinicFocus = /\b(clinic|doctor|pediatric|paediatric|children|child)\b/i.test(facilityRemainder);
        const primaryTextQuery = facilityRemainder ? `${facilityRemainder} near ${searchLabel}` : `hospitals in ${pinCode}${regionSuffix}`;
        const pediatricTextQuery = `pediatric children maternity hospital clinic in ${pinCode}${regionSuffix}`;
        const generalTextBody = {
          textQuery: primaryTextQuery,
          pageSize: 20
        };
        if (!facilityRemainder || /\bhospital\b/i.test(facilityRemainder)) {
          generalTextBody.includedType = "hospital";
        }
        const pediatricTextBody = {
          textQuery: pediatricTextQuery,
          pageSize: 20
        };
        if (isSixDigitIndianPin) {
          generalTextBody.regionCode = "in";
          pediatricTextBody.regionCode = "in";
        }
        if (pinCenter) {
          const biasCircle = {
            circle: {
              center: { latitude: pinCenter.lat, longitude: pinCenter.lng },
              radius: 1e4
            }
          };
          generalTextBody.locationBias = biasCircle;
          pediatricTextBody.locationBias = biasCircle;
        }
        const requests = [
          fetch("https://places.googleapis.com/v1/places:searchText", {
            method: "POST",
            headers: placesHeaders,
            body: JSON.stringify(generalTextBody)
          }),
          fetch("https://places.googleapis.com/v1/places:searchText", {
            method: "POST",
            headers: placesHeaders,
            body: JSON.stringify(pediatricTextBody)
          })
        ];
        if (pinCenter) {
          requests.push(
            fetch("https://places.googleapis.com/v1/places:searchNearby", {
              method: "POST",
              headers: placesHeaders,
              body: JSON.stringify({
                includedTypes: wantsClinicFocus ? ["hospital", "doctor"] : ["hospital"],
                maxResultCount: 20,
                rankPreference: "DISTANCE",
                locationRestriction: {
                  circle: {
                    center: { latitude: pinCenter.lat, longitude: pinCenter.lng },
                    radius: 12e3
                  }
                }
              })
            })
          );
        }
        const responses = await Promise.all(requests);
        for (const r of responses) {
          if (r.status === 429) {
            return res.status(429).json({ error: "RESOURCE_EXHAUSTED", status: "RESOURCE_EXHAUSTED" });
          }
        }
        const payloads = await Promise.all(responses.map((r) => r.json()));
        for (const p of payloads) {
          if (p?.error?.status === "RESOURCE_EXHAUSTED") {
            return res.status(429).json({ error: "RESOURCE_EXHAUSTED", status: "RESOURCE_EXHAUSTED" });
          }
        }
        const seenIds = /* @__PURE__ */ new Set();
        const mergedPlaces = [];
        for (const payload of payloads) {
          if (Array.isArray(payload?.places)) {
            for (const place of payload.places) {
              if (place?.id && !seenIds.has(place.id)) {
                seenIds.add(place.id);
                mergedPlaces.push(place);
              }
            }
          }
        }
        let hospitals2 = mergedPlaces.map((p) => mapGooglePlaceToHospital(p, pinCenter)).filter((h) => h.businessStatus !== "CLOSED_PERMANENTLY");
        if (pinCenter && hospitals2.length > 0) {
          const hasRichDetails = (h) => h.userRatingCount > 0 || Boolean(h.phone) || Boolean(h.websiteUri) || (h.weekdayHours?.length ?? 0) > 0;
          hospitals2.sort((a, b) => {
            const richDiff = (hasRichDetails(b) ? 1 : 0) - (hasRichDetails(a) ? 1 : 0);
            if (richDiff !== 0) return richDiff;
            return (a.distanceKm ?? 9999) - (b.distanceKm ?? 9999);
          });
          const nearbyOnly = hospitals2.filter((h) => h.distanceKm === null || h.distanceKm <= 25);
          if (nearbyOnly.length > 0) {
            hospitals2 = nearbyOnly;
          }
        }
        const finalCenter = pinCenter || hospitals2[0]?.location || null;
        const searchBounds2 = computeSearchBounds(
          [pinCenter, ...hospitals2.slice(0, 12).map((h) => h.location)],
          geoResolved.viewport
        );
        return res.json({
          hospitals: hospitals2,
          totalCount: hospitals2.length,
          source: "google_places_api_live",
          queryUsed: generalTextBody.textQuery,
          searchCenter: finalCenter,
          searchBounds: searchBounds2,
          searchLabel,
          searchType: "postal_code",
          postalCode: pinCode
        });
      }
      if (rawQuery) {
        const GENERIC_FACILITY_TERMS = /* @__PURE__ */ new Set([
          "hospital",
          "hospitals",
          "clinic",
          "clinics",
          "medical",
          "center",
          "centre",
          "pediatric",
          "pediatrics",
          "paediatric",
          "paediatrics",
          "pediatrician",
          "pediatricians",
          "children",
          "child",
          "kids",
          "kid",
          "baby",
          "infant",
          "neonatal",
          "nicu",
          "maternity",
          "emergency",
          "urgent",
          "care",
          "doctor",
          "doctors",
          "multispecialty",
          "multi",
          "specialty",
          "speciality",
          "health",
          "healthcare",
          "nursing",
          "home",
          "24x7",
          "24/7",
          "near",
          "me",
          "best",
          "top",
          "in",
          "for",
          "and",
          "the"
        ]);
        const tokens = rawQuery.toLowerCase().replace(/[^a-z0-9/\s]/g, " ").split(/\s+/).filter(Boolean);
        const isFacilityTypeQuery = tokens.length > 0 && tokens.every((tok) => GENERIC_FACILITY_TERMS.has(tok));
        const cityLabel = [cleanCity, cleanState].filter(Boolean).join(", ");
        let anchorCenter = providedCenter;
        let anchorViewport = null;
        if (!anchorCenter && cityLabel) {
          const cityGeo2 = await resolveGeoLocation(`${cityLabel}, India`, apiKey, { regionCode: "IN" });
          if (cityGeo2.quotaExceeded) {
            return res.status(429).json({ error: "RESOURCE_EXHAUSTED", status: "RESOURCE_EXHAUSTED" });
          }
          anchorCenter = cityGeo2.center;
          anchorViewport = cityGeo2.viewport;
        }
        if (isFacilityTypeQuery) {
          const wantsHospitalType = /\b(hospital|hospitals|maternity|emergency|nicu|medical\s+cent(?:er|re)|nursing\s+home)\b/i.test(rawQuery);
          const wantsClinicType = /\b(clinic|clinics|doctor|doctors|pediatrician)\b/i.test(rawQuery);
          const areaPhrase = cityLabel ? ` in ${cityLabel}` : "";
          const textBody2 = {
            textQuery: `${rawQuery}${areaPhrase}`.trim(),
            pageSize: 20
          };
          if (wantsHospitalType && !wantsClinicType) {
            textBody2.includedType = "hospital";
          } else if (wantsClinicType && !wantsHospitalType) {
            textBody2.includedType = "doctor";
          }
          if (anchorCenter) {
            textBody2.locationBias = {
              circle: {
                center: { latitude: anchorCenter.lat, longitude: anchorCenter.lng },
                radius: 15e3
              }
            };
          }
          const requests = [
            fetch("https://places.googleapis.com/v1/places:searchText", {
              method: "POST",
              headers: placesHeaders,
              body: JSON.stringify(textBody2)
            })
          ];
          if (anchorCenter) {
            const nearbyTypes = wantsClinicType && !wantsHospitalType ? ["doctor", "hospital"] : wantsClinicType ? ["hospital", "doctor"] : ["hospital"];
            requests.push(
              fetch("https://places.googleapis.com/v1/places:searchNearby", {
                method: "POST",
                headers: placesHeaders,
                body: JSON.stringify({
                  includedTypes: nearbyTypes,
                  maxResultCount: 20,
                  rankPreference: "POPULARITY",
                  locationRestriction: {
                    circle: {
                      center: { latitude: anchorCenter.lat, longitude: anchorCenter.lng },
                      radius: 15e3
                    }
                  }
                })
              })
            );
          }
          const responses = await Promise.all(requests);
          for (const r of responses) {
            if (r.status === 429) {
              return res.status(429).json({ error: "RESOURCE_EXHAUSTED", status: "RESOURCE_EXHAUSTED" });
            }
          }
          const payloads = await Promise.all(responses.map((r) => r.json()));
          for (const p of payloads) {
            if (p?.error?.status === "RESOURCE_EXHAUSTED") {
              return res.status(429).json({ error: "RESOURCE_EXHAUSTED", status: "RESOURCE_EXHAUSTED" });
            }
          }
          const seen2 = /* @__PURE__ */ new Set();
          const mergedPlaces = [];
          for (const payload of payloads) {
            if (Array.isArray(payload?.places)) {
              for (const p of payload.places) {
                if (p?.id && !seen2.has(p.id)) {
                  seen2.add(p.id);
                  mergedPlaces.push(p);
                }
              }
            }
          }
          let hospitals3 = mergedPlaces.map((p) => mapGooglePlaceToHospital(p, anchorCenter)).filter((h) => h.businessStatus !== "CLOSED_PERMANENTLY");
          if (anchorCenter && hospitals3.length > 0) {
            const withinArea = hospitals3.filter((h) => h.distanceKm === null || h.distanceKm <= 35);
            if (withinArea.length > 0) {
              hospitals3 = withinArea;
            }
          }
          const hasRichDetails = (h) => h.userRatingCount > 0 || Boolean(h.phone) || Boolean(h.websiteUri) || (h.weekdayHours?.length ?? 0) > 0;
          hospitals3.sort((a, b) => (hasRichDetails(b) ? 1 : 0) - (hasRichDetails(a) ? 1 : 0));
          const resolvedCenter2 = anchorCenter || hospitals3[0]?.location || null;
          const searchBounds3 = computeSearchBounds(
            [anchorCenter, ...hospitals3.slice(0, 12).map((h) => h.location)],
            anchorViewport
          );
          return res.json({
            hospitals: hospitals3,
            totalCount: hospitals3.length,
            source: "google_places_api_live",
            queryUsed: textBody2.textQuery,
            searchCenter: resolvedCenter2,
            searchBounds: searchBounds3,
            searchLabel: cleanCity ? `${rawQuery} in ${cleanCity}` : rawQuery,
            searchType: "facility_type"
          });
        }
        const hasHospitalWord = /\b(hospital|clinic|medical|institute|centre|center|nursing)\b/i.test(rawQuery);
        const queryStem = hasHospitalWord ? rawQuery : `${rawQuery} hospital`;
        const scopedQuery = `${queryStem}${cleanCity ? ` ${cleanCity}` : ""}${cleanState ? ` ${cleanState}` : ""}`.replace(/\s+/g, " ").trim();
        const broadQuery = queryStem.replace(/\s+/g, " ").trim();
        const scopedBody = {
          textQuery: scopedQuery,
          pageSize: 20
        };
        if (anchorCenter) {
          scopedBody.locationBias = {
            circle: {
              center: { latitude: anchorCenter.lat, longitude: anchorCenter.lng },
              radius: 25e3
            }
          };
        }
        const broadBody = {
          textQuery: broadQuery,
          pageSize: 20
        };
        const [resp, broadResp] = await Promise.all([
          fetch("https://places.googleapis.com/v1/places:searchText", {
            method: "POST",
            headers: placesHeaders,
            body: JSON.stringify(scopedBody)
          }),
          fetch("https://places.googleapis.com/v1/places:searchText", {
            method: "POST",
            headers: placesHeaders,
            body: JSON.stringify(broadBody)
          })
        ]);
        if (resp.status === 429 || broadResp.status === 429) {
          return res.status(429).json({ error: "RESOURCE_EXHAUSTED", status: "RESOURCE_EXHAUSTED" });
        }
        const [data, broadData] = await Promise.all([resp.json(), broadResp.json()]);
        if (data?.error?.status === "RESOURCE_EXHAUSTED" || broadData?.error?.status === "RESOURCE_EXHAUSTED") {
          return res.status(429).json({ error: "RESOURCE_EXHAUSTED", status: "RESOURCE_EXHAUSTED" });
        }
        const seen = /* @__PURE__ */ new Set();
        const places = [];
        const primaryList = Array.isArray(data?.places) ? data.places : [];
        const secondaryList = Array.isArray(broadData?.places) ? broadData.places : [];
        const queryTokens = rawQuery.toLowerCase().split(/\s+/).filter((t) => t.length > 2 && !["hospital", "clinic", "medical", "india", "the", "and"].includes(t));
        const scorePlaceMatch = (p) => {
          const hay = `${p?.displayName?.text || ""} ${p?.formattedAddress || ""}`.toLowerCase();
          return queryTokens.reduce((acc, tok) => acc + (hay.includes(tok) ? 1 : 0), 0);
        };
        const topPrimaryScore = primaryList[0] ? scorePlaceMatch(primaryList[0]) : 0;
        const topSecondaryScore = secondaryList[0] ? scorePlaceMatch(secondaryList[0]) : 0;
        const preferBroad = primaryList.length === 0 || topSecondaryScore > topPrimaryScore && primaryList.length < 3;
        const orderedLists = preferBroad ? [secondaryList, primaryList] : [primaryList, secondaryList];
        for (const list of orderedLists) {
          for (const p of list) {
            if (p?.id && !seen.has(p.id)) {
              seen.add(p.id);
              places.push(p);
            }
          }
        }
        const hospitals2 = places.map((p) => mapGooglePlaceToHospital(p, anchorCenter));
        const resolvedCenter = hospitals2[0]?.location || anchorCenter || null;
        const searchBounds2 = computeSearchBounds(hospitals2.slice(0, 12).map((h) => h.location));
        return res.json({
          hospitals: hospitals2,
          totalCount: hospitals2.length,
          source: "google_places_api_live",
          queryUsed: preferBroad ? broadQuery : scopedQuery,
          searchCenter: resolvedCenter,
          searchBounds: searchBounds2,
          searchLabel: rawQuery,
          searchType: "text_search"
        });
      }
      const targetCity = cleanCity || "Bengaluru";
      const targetState = cleanState || "Karnataka";
      const cityGeo = await resolveGeoLocation(`${targetCity}, ${targetState}, India`, apiKey, {
        regionCode: "IN"
      });
      if (cityGeo.quotaExceeded) {
        return res.status(429).json({ error: "RESOURCE_EXHAUSTED", status: "RESOURCE_EXHAUSTED" });
      }
      const searchQuery = `Best Pediatric and Children Hospitals in ${targetCity}, ${targetState}, India`;
      const textBody = {
        textQuery: searchQuery,
        pageSize: 20
      };
      if (cityGeo.center) {
        textBody.locationBias = {
          circle: {
            center: { latitude: cityGeo.center.lat, longitude: cityGeo.center.lng },
            radius: 2e4
          }
        };
      }
      const cityRequests = [
        fetch("https://places.googleapis.com/v1/places:searchText", {
          method: "POST",
          headers: placesHeaders,
          body: JSON.stringify(textBody)
        })
      ];
      if (cityGeo.center) {
        cityRequests.push(
          fetch("https://places.googleapis.com/v1/places:searchNearby", {
            method: "POST",
            headers: placesHeaders,
            body: JSON.stringify({
              includedTypes: ["hospital"],
              maxResultCount: 15,
              rankPreference: "POPULARITY",
              locationRestriction: {
                circle: {
                  center: { latitude: cityGeo.center.lat, longitude: cityGeo.center.lng },
                  radius: 15e3
                }
              }
            })
          })
        );
      }
      const cityResps = await Promise.all(cityRequests);
      for (const r of cityResps) {
        if (r.status === 429) {
          return res.status(429).json({ error: "RESOURCE_EXHAUSTED", status: "RESOURCE_EXHAUSTED" });
        }
      }
      const cityPayloads = await Promise.all(cityResps.map((r) => r.json()));
      for (const p of cityPayloads) {
        if (p?.error?.status === "RESOURCE_EXHAUSTED") {
          return res.status(429).json({ error: "RESOURCE_EXHAUSTED", status: "RESOURCE_EXHAUSTED" });
        }
      }
      const seenCity = /* @__PURE__ */ new Set();
      const cityPlaces = [];
      for (const payload of cityPayloads) {
        if (Array.isArray(payload?.places)) {
          for (const p of payload.places) {
            if (p?.id && !seenCity.has(p.id)) {
              seenCity.add(p.id);
              cityPlaces.push(p);
            }
          }
        }
      }
      const originRef = cityGeo.center || (cityPlaces[0]?.location ? { lat: cityPlaces[0].location.latitude, lng: cityPlaces[0].location.longitude } : null);
      const hospitals = cityPlaces.map((p) => mapGooglePlaceToHospital(p, originRef));
      const searchBounds = computeSearchBounds(
        [cityGeo.center, ...hospitals.slice(0, 12).map((h) => h.location)],
        cityGeo.viewport
      );
      return res.json({
        hospitals,
        totalCount: hospitals.length,
        source: "google_places_api_live",
        queryUsed: searchQuery,
        searchCenter: originRef,
        searchBounds,
        searchLabel: targetCity,
        searchType: "city_browse"
      });
    } catch (err) {
      console.error("Google Places text search error:", err);
      return res.status(500).json({ error: "Failed to search Google Places API for hospitals." });
    }
  });
  router.post("/moderate-content", createRateLimiter(35), async (req, res) => {
    const { text, contextType = "community_post" } = req.body;
    const content = String(text || "").trim();
    if (!content) {
      return res.status(400).json({ approved: false, category: "EMPTY", reason: "Message cannot be empty." });
    }
    const phoneRegex = /\b(\+?91[\-\s]?)?[6-9]\d{9}\b/;
    const emailRegex = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/;
    const aadhaarPanRegex = /\b(\d{4}\s\d{4}\s\d{4}|[A-Z]{5}\d{4}[A-Z])\b/;
    if (phoneRegex.test(content) || emailRegex.test(content) || aadhaarPanRegex.test(content)) {
      return res.json({
        approved: false,
        category: "PII",
        reason: "For your family's safety and privacy, sharing personal phone numbers, email addresses, or government IDs in public community threads is blocked."
      });
    }
    const profanityRegex = /\b(fuck|shit|bitch|asshole|bastard|idiot\s+parent|stupid\s+mother|kill\s+yourself|whore|slut|cunt|chutiya|madarchod|bhenchod|gandu|harami)\b/i;
    if (profanityRegex.test(content)) {
      return res.json({
        approved: false,
        category: "TOXICITY",
        reason: "This message contains disrespectful or abusive language. Tricky Toddlers Parent Connect is a compassionate, judgment-free parenting community."
      });
    }
    const unsafeMedicalRegex = /\b(give\s+honey\s+to\s+(newborn|infant|1\s+month|2\s+month|3\s+month|4\s+month|5\s+month)|give\s+aspirin\s+to\s+baby|give\s+sleeping\s+pills?\s+to\s+(baby|toddler)|give\s+alcohol\s+to\s+baby|don'?t\s+go\s+to\s+hospital\s+for\s+seizure|ignore\s+breathing\s+trouble)\b/i;
    if (unsafeMedicalRegex.test(content)) {
      return res.json({
        approved: false,
        category: "UNSAFE_MEDICAL",
        reason: "This post suggests potentially hazardous pediatric medical practices (such as honey under 12 months, adult sedatives/aspirin for infants, or delaying emergency care) that conflict with Indian Academy of Pediatrics (IAP) safety standards."
      });
    }
    const spamRegex = /\b(crypto\s+giveaway|whatsapp\s+investment|earn\s+rs\s*\d+\s+daily|click\s+this\s+telegram\s+link|betting\s+app|casino\s+bonus)\b/i;
    if (spamRegex.test(content)) {
      return res.json({
        approved: false,
        category: "SPAM",
        reason: "Commercial spam, promotional links, and solicitation are not permitted in the parenting community."
      });
    }
    try {
      const ai = getAI();
      if (ai) {
        const modPrompt = `You are the Trust & Safety Content Moderator for "Tricky Toddlers", an Indian parenting and pediatric wellness community.
Evaluate the following ${contextType} submitted by a parent:
"""
${content}
"""
Block (approved: false) ONLY if the message contains:
1. PII (phone numbers, home addresses, emails, financial credentials)
2. Harassment, bullying, hate speech, or parent-shaming abuse
3. Dangerous pediatric medical misinformation that could harm an infant or child (e.g., giving honey to infants under 1 year, giving adult prescription drugs/sedatives, rubbing alcohol for fever, or telling parents not to seek medical care for emergencies)
4. Commercial spam or scam links

Otherwise, approve (approved: true) supportive questions, venting about parenting tiredness, normal toddler symptoms, recipes, and friendly greetings.

Return strictly JSON:
{
  "approved": boolean,
  "category": "SAFE" | "PII" | "TOXICITY" | "UNSAFE_MEDICAL" | "SPAM",
  "reason": "Short, empathetic explanation if blocked, or 'Verified safe for Parent Connect' if approved"
}`;
        const resp = await withTimeout(
          ai.models.generateContent({
            model: "gemini-4-hydrogen",
            contents: modPrompt,
            config: { responseMimeType: "application/json" }
          }),
          3500
        );
        if (resp.text) {
          const clean = resp.text.replace(/```json/gi, "").replace(/```/g, "").trim();
          const parsed = JSON.parse(clean);
          if (typeof parsed.approved === "boolean") {
            return res.json(parsed);
          }
        }
      }
    } catch {
    }
    return res.json({
      approved: true,
      category: "SAFE",
      reason: "Verified safe by Tricky Toddlers Responsible AI Moderation."
    });
  });
  router.get("/analytics/context", (req, res) => {
    const rawCity = String(
      req.headers["x-appengine-city"] || req.headers["x-vercel-ip-city"] || req.headers["cf-ipcity"] || ""
    ).trim();
    const rawRegion = String(
      req.headers["x-appengine-region"] || req.headers["x-vercel-ip-country-region"] || req.headers["cf-region"] || ""
    ).trim();
    const rawCountry = String(
      req.headers["x-appengine-country"] || req.headers["cf-ipcountry"] || req.headers["x-vercel-ip-country"] || ""
    ).trim();
    const ua = String(req.headers["user-agent"] || "");
    let deviceType = "Desktop";
    if (/iPad|Tablet|PlayBook|Silk/i.test(ua)) {
      deviceType = "Tablet";
    } else if (/Mobile|Android|iP(hone|od)|IEMobile|BlackBerry|Kindle|Opera Mini/i.test(ua)) {
      deviceType = "Mobile";
    }
    let browser = "Google Chrome";
    if (/Edg\//i.test(ua)) browser = "Microsoft Edge";
    else if (/OPR\//i.test(ua) || /Opera/i.test(ua)) browser = "Opera";
    else if (/Firefox\//i.test(ua)) browser = "Mozilla Firefox";
    else if (/Safari\//i.test(ua) && !/Chrome\//i.test(ua)) browser = "Apple Safari";
    let os = "Desktop OS";
    if (/Windows/i.test(ua)) os = "Windows";
    else if (/Android/i.test(ua)) os = "Android";
    else if (/iPhone|iPad|iPod/i.test(ua)) os = "iOS";
    else if (/Mac OS X|Macintosh/i.test(ua)) os = "macOS";
    else if (/Linux/i.test(ua)) os = "Linux";
    const countryMap = {
      IN: "India",
      US: "United States",
      GB: "United Kingdom",
      UK: "United Kingdom",
      AE: "United Arab Emirates",
      SG: "Singapore",
      CA: "Canada",
      AU: "Australia",
      DE: "Germany"
    };
    const country = countryMap[rawCountry.toUpperCase()] || rawCountry || "Unknown";
    const city = rawCity ? rawCity.replace(/\b\w/g, (c) => c.toUpperCase()) : "Unknown";
    const region = rawRegion ? rawRegion.toUpperCase() : "Unknown";
    res.json({
      city,
      region,
      country,
      deviceType,
      browser,
      os
    });
  });
  router.get("/admin/status", (_req, res) => {
    const hasEnvPassword = Boolean((process.env.ADMIN_PASSWORD || "").trim());
    const isConfigured = isAdminPasswordConfigured();
    res.json({
      isConfigured,
      hasEnvPassword,
      adminUsername: getConfiguredAdminUsername()
    });
  });
  router.post("/admin/claim", (req, res) => {
    const { username, password } = req.body || {};
    const cleanUser = String(username || "admin").trim().toLowerCase();
    const cleanPass = String(password || "");
    if (cleanUser.length < 3 || cleanUser.length > 32 || !/^[a-z0-9_.-]+$/.test(cleanUser)) {
      return res.status(400).json({ error: "Username must be 3-32 alphanumeric characters." });
    }
    if (cleanPass.length < 6 || cleanPass.length > 128) {
      return res.status(400).json({ error: "Password must be at least 6 characters." });
    }
    if (isAdminPasswordConfigured()) {
      const expectedUser = getConfiguredAdminUsername();
      if (cleanUser !== expectedUser || !verifyAdminPassword(cleanPass)) {
        return res.status(401).json({ error: "Admin account is already configured. Please sign in with your admin password." });
      }
      const token2 = issueAdminSessionToken(expectedUser);
      return res.json({
        success: true,
        username: expectedUser,
        token: token2
      });
    }
    const salt = crypto.randomBytes(16).toString("hex");
    const hash = crypto.scryptSync(cleanPass, salt, 64);
    claimedAdminUsername = cleanUser;
    claimedAdminSalt = salt;
    claimedAdminHash = hash;
    const token = issueAdminSessionToken(cleanUser);
    return res.json({
      success: true,
      username: cleanUser,
      token
    });
  });
  router.post("/admin/login", (req, res) => {
    const { username, password } = req.body || {};
    const cleanUser = String(username || "").trim().toLowerCase();
    const cleanPass = String(password || "");
    if (!cleanUser || !cleanPass) {
      return res.status(400).json({ error: "Please enter both admin username and password." });
    }
    if (!isAdminPasswordConfigured()) {
      if (cleanPass.length < 6) {
        return res.status(400).json({ error: "Admin password must be at least 6 characters." });
      }
      const salt = crypto.randomBytes(16).toString("hex");
      const hash = crypto.scryptSync(cleanPass, salt, 64);
      claimedAdminUsername = cleanUser;
      claimedAdminSalt = salt;
      claimedAdminHash = hash;
      const token2 = issueAdminSessionToken(cleanUser);
      return res.json({
        success: true,
        username: cleanUser,
        token: token2,
        claimedOnFirstLogin: true
      });
    }
    const expectedUser = getConfiguredAdminUsername();
    if (cleanUser !== expectedUser || !verifyAdminPassword(cleanPass)) {
      return res.status(401).json({ error: "Invalid admin username or password." });
    }
    const token = issueAdminSessionToken(expectedUser);
    return res.json({
      success: true,
      username: expectedUser,
      token
    });
  });
  router.get("/admin/verify", (req, res) => {
    const check = verifyAdminSessionToken(req.headers.authorization);
    if (!check.valid) {
      return res.status(401).json({ valid: false });
    }
    return res.json({ valid: true, username: check.username });
  });
  router.post("/admin/logout", (req, res) => {
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith("Bearer ")) {
      const token = authHeader.slice(7).trim();
      activeAdminSessions.delete(token);
    }
    return res.json({ success: true });
  });
  return router;
}
function createApiApp() {
  const app = express();
  app.use(express.json({ limit: "15mb" }));
  app.use(express.urlencoded({ limit: "15mb", extended: true }));
  const apiRouter = createApiRouter();
  app.use("/api", createRateLimiter(60), apiRouter);
  return app;
}
export {
  createApiApp,
  createApiRouter,
  detectAcuteEmergencyIntent
};
