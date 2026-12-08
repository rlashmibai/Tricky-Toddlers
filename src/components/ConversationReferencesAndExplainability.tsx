import React, { useEffect, useMemo, useState } from 'react';
import { ExternalLink, Globe, PlayCircle, BrainCircuit, BookOpen, ShieldCheck } from 'lucide-react';

export interface QuestionReferenceGoogleLink {
  title: string;
  url: string;
  source?: string;
}

export interface QuestionReferenceYouTubeVideo {
  title: string;
  url: string;
  videoId?: string;
}

export interface QuestionExplainabilityStandard {
  title: string;
  url: string;
  authority?: string;
  note: string;
}

export interface QuestionExplainability {
  topicKey: string;
  summary: string;
  standards: QuestionExplainabilityStandard[];
}

export interface QuestionReferencesPayload {
  googleLinks: QuestionReferenceGoogleLink[];
  youtubeVideos: QuestionReferenceYouTubeVideo[];
  explainability?: QuestionExplainability;
}

interface ConversationReferencesAndExplainabilityProps {
  query: string;
  responseText?: string;
  childName?: string;
  childAge?: string;
  prefetchedReferences?: QuestionReferencesPayload | null;
  extraWebSources?: Array<{ title: string; uri: string }>;
  compact?: boolean;
}

const isSafeDeepOfficialUrl = (rawUrl?: string): rawUrl is string => {
  if (!rawUrl) return false;
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    const path = parsed.pathname.toLowerCase().replace(/\/+$/, '');
    if (
      !path ||
      path === '/index.html' ||
      path === '/parental-guidelines' ||
      path === '/guidelines-for-parents' ||
      path === '/parenting' ||
      path === '/health-topics' ||
      path === '/health-topics/child-health' ||
      path === '/dietaryguidelines'
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
};

function sanitizeUserQuestionOnly(rawQuery: string, childName?: string): string {
  let cleaned = String(rawQuery || '').trim();
  if (childName && childName.trim().length > 1) {
    const escaped = childName.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    cleaned = cleaned.replace(new RegExp(`\\b${escaped}(?:'s)?\\b`, 'gi'), 'child');
  }
  return cleaned.toLowerCase();
}

function getStrictQuestionExplainabilityFallback(
  userQuery: string,
  childName?: string,
  childAge?: string
): QuestionExplainability {
  const q = sanitizeUserQuestionOnly(userQuery, childName);
  const ageLower = (childAge || '').toLowerCase();
  const isInfant = /\b([0-9]|1[01])\s*month/i.test(ageLower) && !/\byear|\byr/i.test(ageLower);
  const agePhrase = isInfant ? 'In the first year,' : 'Around age 1 to 3,';

  if (
    /\b(chok\w*|gag\w*|airway|heimlich|first\s+aid|poison\w*|seizure\w*|convulsion\w*|breath\w*|wheez\w*|stridor|emergency)\b/i.test(
      q
    )
  ) {
    return {
      topicKey: 'choking_emergency',
      summary:
        "Fast, calm steps keep the airway open and protect your child's breathing. Following tested back blows and getting a doctor check right away stops small emergencies from turning serious.",
      standards: [
        {
          title: 'How to stop a child from choking — NHS',
          url: 'https://www.nhs.uk/baby/first-aid-and-safety/first-aid/how-to-stop-a-child-from-choking/',
          authority: 'NHS (UK National Health Service)',
          note: 'Step-by-step back blows, chest thrusts, and emergency calls.',
        },
        {
          title: 'Choking & First Aid — MedlinePlus',
          url: 'https://medlineplus.gov/choking.html',
          authority: 'U.S. National Library of Medicine (NIH)',
          note: 'Government medical guide for airway blockages and rescue steps.',
        },
      ],
    };
  }

  if (
    /\b(tantrum\w*|meltdown\w*|de-?escalat\w*|calm\w*|script\w*|emotional\w*|emotion\w*|big\s+feeling\w*|feeling\w*|scream\w*|yell\w*|hit\w*|biting|bite\w*|kick\w*|throw\w*|aggress\w*|discipline\w*|boundar\w*|sibling\w*|share|sharing|stubborn|defian\w*|angry|anger|frustrat\w*|behavio[u]?r\w*)\b/i.test(
      q
    )
  ) {
    return {
      topicKey: 'tantrum_behavior',
      summary: `${agePhrase} a child's big feelings grow faster than their talking and calm-down skills. Short, kind words keep everyone safe and help their body settle faster than long talks or shouting.`,
      standards: [
        {
          title: 'Temper tantrums — NHS',
          url: 'https://www.nhs.uk/baby/babys-development/behaviour/temper-tantrums/',
          authority: 'NHS (UK National Health Service)',
          note: 'Official guide on why tantrums happen and calm de-escalation steps.',
        },
        {
          title: 'Temper tantrums — MedlinePlus Medical Encyclopedia',
          url: 'https://medlineplus.gov/ency/article/001922.htm',
          authority: 'U.S. National Library of Medicine (NIH)',
          note: 'Government medical overview of toddler emotions and safe boundaries.',
        },
      ],
    };
  }

  if (/\b(fever\w*|temperature|cough\w*|cold|flu|vomit\w*|diarrh\w*|dehydrat\w*|constipat\w*|rash\w*|earache|asthma|allerg\w*)\b/i.test(q)) {
    return {
      topicKey: 'fever_illness',
      summary:
        'A mild fever means the body is fighting germs, while comfort and sips of fluids stop dehydration. Checking warning signs early lets you know right when a doctor needs to look.',
      standards: [
        {
          title: 'Fever in children — NHS',
          url: 'https://www.nhs.uk/symptoms/fever-in-children/',
          authority: 'NHS (UK National Health Service)',
          note: 'Home comfort care and warning signs for when to see a doctor.',
        },
        {
          title: 'IAP Guidelines for Fever (PDF)',
          url: 'https://iapindia.org/pdf/IAP-Guidelines-for-Fever.pdf',
          authority: 'Indian Academy of Pediatrics (IAP)',
          note: 'Safe temperature care, fluids, and pediatric red flags.',
        },
      ],
    };
  }

  if (/\b(potty|toilet\w*|diaper\w*|pee\w*|poop\w*|stool|bedwet\w*|enuresis)\b/i.test(q)) {
    return {
      topicKey: 'potty_hygiene',
      summary:
        'Children learn toilet habits smoothly once their body feels ready and feet sit flat without rushing. Gentle praise after meals works much better than pressure or scolding.',
      standards: [
        {
          title: 'Toddler Development & Readiness — MedlinePlus',
          url: 'https://medlineplus.gov/toddlerdevelopment.html',
          authority: 'U.S. National Library of Medicine (NIH)',
          note: 'Official signs that a toddler is body-ready for toilet routines.',
        },
        {
          title: 'IAP Guideline for Dental Care, Diapers and Hygiene (PDF)',
          url: 'https://iapindia.org/pdf/200921-Guideline-for-Dental-Care-Diapers-and-Clothing.pdf',
          authority: 'Indian Academy of Pediatrics (IAP)',
          note: 'Gentle diaper transitions and child hygiene guidance.',
        },
      ],
    };
  }

  if (/\b(colic\w*|gas|witching\s+hour|fuss\w*|cry\w*|sooth\w*)\b/i.test(q)) {
    return {
      topicKey: 'colic_crying',
      summary:
        'Young babies cry when their tummies have trapped air or their brains get tired in the evening. Soft rhythmic holding, upright burping, and gentle bicycle legs ease discomfort fast.',
      standards: [
        {
          title: 'Colic & Infant Soothing — NHS',
          url: 'https://www.nhs.uk/conditions/colic/',
          authority: 'NHS (UK National Health Service)',
          note: 'Gentle holding, burping, and soothing steps when babies cry.',
        },
        {
          title: 'Why babies cry and how to calm them — UNICEF',
          url: 'https://www.unicef.org/parenting/child-care/why-babies-cry',
          authority: 'UNICEF Parenting',
          note: 'Safe ways to read early baby cues and settle evening fussiness.',
        },
      ],
    };
  }

  if (/\b(sleep\w*|nap\w*|bedtime|wake\s*window\w*|night\s+wak\w*|waking|regression|snor\w*|insomnia)\b/i.test(q)) {
    return {
      topicKey: 'sleep',
      summary:
        "A calm bedtime routine without screens tells your child's brain it is time to rest. Going to bed at a steady hour stops overtired meltdowns and helps them sleep deeper.",
      standards: [
        {
          title: 'IAP Guidelines for Normal Sleep & Physical Activity (PDF)',
          url: 'https://iapindia.org/pdf/Guidelines-for-Normal-Sleep-and-Physical-Activity.pdf',
          authority: 'Indian Academy of Pediatrics (IAP)',
          note: 'Age-wise sleep hours, bedtime calm, and daytime activity targets.',
        },
        {
          title: 'Healthy Sleep — MedlinePlus',
          url: 'https://medlineplus.gov/healthysleep.html',
          authority: 'U.S. National Library of Medicine (NIH)',
          note: 'How steady bedtime routines help children rest deeply.',
        },
      ],
    };
  }

  if (/\b(speech|talk\w*|speak\w*|word\w*|sentence\w*|babbl\w*|stammer\w*|stutter\w*|milestone\w*|walk\w*|crawl\w*|roll\w*|tummy\s+time|screen\s*time|play\w*|toy\w*)\b/i.test(q)) {
    return {
      topicKey: 'speech_milestones',
      summary:
        'Children pick up words and skills by watching your face and hearing short, clear sentences during play. Copying their sounds and naming everyday things builds strong talking habits.',
      standards: [
        {
          title: 'Speech and Language Problems in Children — MedlinePlus',
          url: 'https://medlineplus.gov/speechandlanguageproblemsinchildren.html',
          authority: 'U.S. National Library of Medicine (NIH)',
          note: 'Early talking milestones and when to check speech progress.',
        },
        {
          title: 'IAP Early Childhood Development Guideline (PDF)',
          url: 'https://iapindia.org/pdf/Ch-008ECD-Early-Childhood-Development.pdf',
          authority: 'Indian Academy of Pediatrics (IAP)',
          note: 'Play, responsive talking, and milestone building blocks.',
        },
      ],
    };
  }

  if (/\b(feed\w*|breast\w*|formula|bottle|milk|eat\w*|food\w*|picky|fussy\s+eat\w*|ragi|khichdi|dal|wean\w*|solid\w*|puree\w*|nutrition\w*|iron|protein|calcium|sugar|snack\w*|breakfast|lunch|dinner|meal\w*|appetite|diet\w*|junk)\b/i.test(q)) {
    return {
      topicKey: 'feeding_nutrition',
      summary:
        'Putting a tiny bite of a new food next to a favorite dish takes away mealtime stress. Simple home meals with iron and safe soft textures give kids steady energy to grow.',
      standards: [
        {
          title: 'What to feed young children — NHS',
          url: 'https://www.nhs.uk/baby/weaning-and-feeding/what-to-feed-young-children/',
          authority: 'NHS (UK National Health Service)',
          note: 'Balanced everyday meals, dairy, iron, and portion balance.',
        },
        {
          title: 'Infant and young child feeding Fact Sheet — WHO',
          url: 'https://www.who.int/news-room/fact-sheets/detail/infant-and-young-child-feeding',
          authority: 'World Health Organization (WHO)',
          note: 'Global child feeding and safe growth standards.',
        },
      ],
    };
  }

  return {
    topicKey: 'general_parenting',
    summary: `${agePhrase} simple daily routines, clear words, and safe play match how your child's brain and body grow best right now.`,
    standards: [
      {
        title: 'IAP Normal Development Guideline (PDF)',
        url: 'https://iapindia.org/pdf/Ch-023-IAP-Parental-Guideline-Normal-Development.pdf',
        authority: 'Indian Academy of Pediatrics (IAP)',
        note: 'Age milestones, emotional security, and everyday routines.',
      },
      {
        title: 'Toddler Development — MedlinePlus',
        url: 'https://medlineplus.gov/toddlerdevelopment.html',
        authority: 'U.S. National Library of Medicine (NIH)',
        note: 'Trusted government overview of language, motor, and social growth.',
      },
    ],
  };
}

const isSafeHttpUrl = (url?: string): url is string =>
  Boolean(url && /^https?:\/\//i.test(url.trim()));

const formatShortDisplayUrl = (rawUrl: string): string => {
  try {
    const parsed = new URL(rawUrl);
    const host = parsed.hostname.replace(/^www\./, '');
    const path = parsed.pathname === '/' ? '' : parsed.pathname;
    return `${host}${path}`.slice(0, 62);
  } catch {
    return '';
  }
};

export const ConversationReferencesAndExplainability: React.FC<ConversationReferencesAndExplainabilityProps> = ({
  query,
  childName,
  childAge,
  prefetchedReferences,
  extraWebSources = [],
  compact = false,
}) => {
  const [fetchedRefs, setFetchedRefs] = useState<QuestionReferencesPayload | null>(
    prefetchedReferences || null
  );
  const [isLoadingRefs, setIsLoadingRefs] = useState(false);

  useEffect(() => {
    if (prefetchedReferences) {
      setFetchedRefs(prefetchedReferences);
    }
  }, [prefetchedReferences]);

  useEffect(() => {
    if (!query.trim()) return;
    if (prefetchedReferences && prefetchedReferences.explainability) return;

    let cancelled = false;
    setIsLoadingRefs(true);

    fetch('/api/question-references', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: query.trim(), childName, childAge }),
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!cancelled && data && (Array.isArray(data.googleLinks) || Array.isArray(data.youtubeVideos) || data.explainability)) {
          setFetchedRefs({
            googleLinks: Array.isArray(data.googleLinks) ? data.googleLinks.slice(0, 3) : [],
            youtubeVideos: Array.isArray(data.youtubeVideos) ? data.youtubeVideos.slice(0, 2) : [],
            explainability: data.explainability || undefined,
          });
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setIsLoadingRefs(false);
      });

    return () => {
      cancelled = true;
    };
  }, [query, childName, childAge, prefetchedReferences]);

  const googleLinks = useMemo(() => {
    const merged: QuestionReferenceGoogleLink[] = [];
    for (const s of extraWebSources) {
      if (isSafeHttpUrl(s.uri) && merged.length < 3 && !merged.some((m) => m.url === s.uri)) {
        merged.push({ title: s.title, url: s.uri, source: 'Google Search' });
      }
    }
    for (const g of fetchedRefs?.googleLinks || []) {
      if (isSafeHttpUrl(g.url) && merged.length < 3 && !merged.some((m) => m.url === g.url)) {
        merged.push(g);
      }
    }
    return merged.slice(0, 3);
  }, [fetchedRefs, extraWebSources]);

  const youtubeVideos = useMemo(() => {
    return (fetchedRefs?.youtubeVideos || [])
      .filter((v) => isSafeHttpUrl(v.url))
      .slice(0, 2);
  }, [fetchedRefs]);

  // Strictly derive fallback explainability from user question ONLY—never scan AI responseText
  const explainability = useMemo(() => {
    const live = fetchedRefs?.explainability;
    if (live && live.summary && Array.isArray(live.standards) && live.standards.length > 0) {
      const validStandards = live.standards.filter((s) => isSafeDeepOfficialUrl(s.url)).slice(0, 2);
      if (validStandards.length > 0) {
        return {
          topicKey: live.topicKey,
          summary: live.summary,
          standards: validStandards,
        };
      }
    }
    return getStrictQuestionExplainabilityFallback(query, childName, childAge);
  }, [fetchedRefs, query, childName, childAge]);

  return (
    <div className={compact ? 'mt-3 pt-3 border-t border-white/10 space-y-3 text-left' : 'mt-6 pt-5 border-t border-white/15 space-y-5 text-left'}>
      {/* 1. TOP REFERENCES SECTION (ABOVE EXPLAINABILITY) */}
      <section className="rounded-2xl bg-[#0c1428]/90 border border-cyan-500/25 p-4 sm:p-5 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h4 className="text-sm sm:text-base font-extrabold text-cyan-300 flex items-center gap-2 tracking-tight">
            <BookOpen className="w-4 h-4 text-cyan-400 shrink-0" />
            <span>Top References</span>
          </h4>
        </div>

        {isLoadingRefs && googleLinks.length === 0 && youtubeVideos.length === 0 ? (
          <p className="text-xs text-slate-400">Finding top links and videos for this question...</p>
        ) : (
          <div className="space-y-4">
            {/* Read More */}
            <div className="space-y-2">
              <div className="text-[11px] font-bold uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
                <Globe className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                <span>Read More</span>
              </div>
              <div className="space-y-2">
                {googleLinks.map((item, idx) => (
                  <a
                    key={`g-${idx}-${item.url}`}
                    href={item.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-h-[44px] flex items-start justify-between gap-3 p-3 rounded-xl bg-white/[0.04] hover:bg-cyan-500/10 border border-white/10 hover:border-cyan-400/40 transition-colors group no-underline"
                  >
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <p className="text-xs sm:text-sm font-semibold text-slate-100 group-hover:text-cyan-200 leading-snug line-clamp-2">
                        {idx + 1}. {item.title}
                      </p>
                      {item.source && (
                        <span className="text-[11px] text-cyan-300/80 font-medium block">
                          {item.source}
                        </span>
                      )}
                    </div>
                    <ExternalLink className="w-4 h-4 text-slate-400 group-hover:text-cyan-300 shrink-0 mt-0.5" />
                  </a>
                ))}
              </div>
            </div>

            {/* Watch Videos */}
            <div className="space-y-2">
              <div className="text-[11px] font-bold uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
                <PlayCircle className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                <span>Watch Videos</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {youtubeVideos.map((vid, idx) => (
                  <a
                    key={`yt-${idx}-${vid.url}`}
                    href={vid.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-h-[48px] flex items-center gap-3 p-2.5 rounded-xl bg-white/[0.04] hover:bg-rose-500/10 border border-white/10 hover:border-rose-400/40 transition-colors group no-underline"
                  >
                    {vid.videoId ? (
                      <div className="relative w-20 h-12 rounded-lg overflow-hidden bg-slate-900 shrink-0 border border-white/10">
                        <img
                          src={`https://i.ytimg.com/vi/${vid.videoId}/mqdefault.jpg`}
                          alt={vid.title}
                          loading="lazy"
                          className="w-full h-full object-cover opacity-90 group-hover:opacity-100 transition-opacity"
                        />
                        <div className="absolute inset-0 flex items-center justify-center bg-black/30">
                          <PlayCircle className="w-5 h-5 text-white drop-shadow" />
                        </div>
                      </div>
                    ) : (
                      <div className="w-10 h-10 rounded-lg bg-rose-500/20 flex items-center justify-center shrink-0">
                        <PlayCircle className="w-5 h-5 text-rose-400" />
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="text-xs sm:text-[13px] font-semibold text-slate-100 group-hover:text-rose-200 leading-snug line-clamp-2">
                        {vid.title}
                      </p>
                      <span className="text-[10px] text-rose-300/80 font-bold uppercase tracking-wide mt-0.5 inline-flex items-center gap-1">
                        Watch on YouTube
                        <ExternalLink className="w-2.5 h-2.5" />
                      </span>
                    </div>
                  </a>
                ))}
              </div>
            </div>
          </div>
        )}
      </section>

      {/* 2. EXPLAINABILITY SECTION (SEPARATE, BELOW TOP REFERENCES) */}
      <section className="rounded-2xl bg-[#0c1622]/90 border border-emerald-500/25 p-4 sm:p-5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h4 className="text-sm sm:text-base font-extrabold text-emerald-300 flex items-center gap-2 tracking-tight">
            <BrainCircuit className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>Explainability</span>
          </h4>
          {isLoadingRefs && !fetchedRefs?.explainability && (
            <span className="text-[11px] text-emerald-300/70">Matching official standards...</span>
          )}
        </div>

        <p className="text-xs sm:text-sm text-slate-100 leading-relaxed">
          {explainability.summary}
        </p>

        <div className="space-y-2 pt-1">
          {explainability.standards.map((std, sIdx) => (
            <a
              key={`${sIdx}-${std.url}`}
              href={std.url}
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-[48px] flex items-start justify-between gap-3 p-3 rounded-xl bg-emerald-500/[0.06] hover:bg-emerald-500/15 border border-emerald-500/20 hover:border-emerald-400/40 transition-colors group no-underline"
            >
              <div className="min-w-0 flex-1 space-y-0.5">
                <div className="flex items-center gap-1.5 text-xs sm:text-[13px] font-bold text-emerald-200 group-hover:text-white">
                  <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
                  <span className="line-clamp-1">{std.title}</span>
                </div>
                {std.authority && (
                  <p className="text-[11px] text-emerald-300/80 font-medium pl-5.5 truncate">
                    {std.authority} · {formatShortDisplayUrl(std.url)}
                  </p>
                )}
                <p className="text-[11px] text-slate-300 pl-5.5">{std.note}</p>
              </div>
              <ExternalLink className="w-4 h-4 text-emerald-400/70 group-hover:text-emerald-200 shrink-0 mt-0.5" />
            </a>
          ))}
        </div>
      </section>
    </div>
  );
};
