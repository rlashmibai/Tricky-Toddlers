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
          title: 'IAP: Guidelines for First Aid (PDF)',
          url: 'https://iapindia.org/pdf/Guidelines-for-First-Aid.pdf',
          authority: 'Indian Academy of Pediatrics (IAP)',
          note: 'Official Indian pediatric emergency stabilization steps.',
        },
        {
          title: 'IAP: Prevention of Accidents and Injuries (PDF)',
          url: 'https://iapindia.org/pdf/Guidelines-for-Parents-Prevention-of-Accidents-and-Injuries-updated.pdf',
          authority: 'Indian Academy of Pediatrics (IAP)',
          note: 'Indian pediatric home and choking hazard safety guidelines.',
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
          title: 'IAP: Thumb-sucking, Temper Tantrums and PICA (PDF)',
          url: 'https://iapindia.org/pdf/IAP-Parental-Guideline-Thumb-sucking-Temper-Tantrums-and-PICA.pdf',
          authority: 'Indian Academy of Pediatrics (IAP)',
          note: 'Official Indian pediatric guide for toddler tantrums and calm care.',
        },
        {
          title: 'WHO Positive Parenting & Safe Discipline Overview',
          url: 'https://www.who.int/news-room/fact-sheets/detail/child-maltreatment',
          authority: 'World Health Organization (WHO)',
          note: 'WHO recommendations on calm, non-violent parenting routines.',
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
          title: 'IAP: Guidelines for Fever (PDF)',
          url: 'https://iapindia.org/pdf/IAP-Guidelines-for-Fever.pdf',
          authority: 'Indian Academy of Pediatrics (IAP)',
          note: 'Safe Indian fever comfort, fluids, and doctor warning signs.',
        },
        {
          title: 'IAP: Child having Fever with Cough (PDF)',
          url: 'https://iapindia.org/pdf/Ch-080-Fever-and-cough-IAP-Parental-Guidelines-28112021.pdf',
          authority: 'Indian Academy of Pediatrics (IAP)',
          note: 'Official Indian pediatric guidance for cough, cold, and fever.',
        },
      ],
    };
  }

  if (/\b(potty|toilet\w*|diaper\w*|pee\w*|poop\w*|stool|bedwet\w*|enuresis)\b/i.test(q)) {
    return {
      topicKey: 'potty_hygiene',
      summary:
        'Children learn potty habits smoothly once their body feels ready and feet sit flat without rushing. Calm praise after meals helps their body relax and learn faster than pressure.',
      standards: [
        {
          title: 'IAP: Guideline for Enuresis and Encopresis (PDF)',
          url: 'https://iapindia.org/pdf/200921-Guideline-for-Enuresis-and-Encopresis.pdf',
          authority: 'Indian Academy of Pediatrics (IAP)',
          note: 'Official Indian pediatric guide on bladder and bowel control.',
        },
        {
          title: 'WHO Nurturing Care for Early Childhood Development Framework',
          url: 'https://www.who.int/publications/i/item/9789241514064',
          authority: 'World Health Organization (WHO)',
          note: 'WHO guidance on toddler developmental readiness and care.',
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
          title: 'IAP: Identifying a Sick Newborn (PDF)',
          url: 'https://iapindia.org/pdf/1409-Ch-052-Identifying-sick-newborn-IAP-parental-Guideline.pdf',
          authority: 'Indian Academy of Pediatrics (IAP)',
          note: 'Official Indian guide on newborn cues, crying, and red flags.',
        },
        {
          title: 'IAP: Physiological Variations in a Newborn (PDF)',
          url: 'https://iapindia.org/pdf/Ch-050-Variations-in-Newborn-IAP-Parental-Guidelines.pdf',
          authority: 'Indian Academy of Pediatrics (IAP)',
          note: 'Normal infant digestion, soothing, and early care guidance.',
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
          title: 'IAP: Guidelines for Normal Sleep & Physical Activity (PDF)',
          url: 'https://iapindia.org/pdf/Guidelines-for-Normal-Sleep-and-Physical-Activity.pdf',
          authority: 'Indian Academy of Pediatrics (IAP)',
          note: 'Official Indian age-wise sleep hours and bedtime habits.',
        },
        {
          title: 'WHO Guidelines on Physical Activity, Sedentary Behaviour & Sleep Under 5',
          url: 'https://www.who.int/publications/i/item/9789241550536',
          authority: 'World Health Organization (WHO)',
          note: 'WHO 24-hour rest and active play targets under 5 years.',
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
          title: 'IAP: Early Childhood Development (PDF)',
          url: 'https://iapindia.org/pdf/Ch-008ECD-Early-Childhood-Development.pdf',
          authority: 'Indian Academy of Pediatrics (IAP)',
          note: 'Indian pediatric milestones for play, speech, and talking.',
        },
        {
          title: 'IAP: Normal Development Guideline (PDF)',
          url: 'https://iapindia.org/pdf/Ch-023-IAP-Parental-Guideline-Normal-Development.pdf',
          authority: 'Indian Academy of Pediatrics (IAP)',
          note: 'Motor, speech, and social development milestones.',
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
          title: 'ICMR-NIN Dietary Guidelines for Indians (PDF)',
          url: 'https://www.nin.res.in/downloads/DietaryGuidelinesforNINwebsite.pdf',
          authority: 'ICMR-National Institute of Nutrition (India)',
          note: 'Official Indian nutrition standards, meal portions, and safe foods.',
        },
        {
          title: 'IAP: Guidelines for Healthy Eating and Junk Food (PDF)',
          url: 'https://iapindia.org/pdf/IAP-Parental-Guideline-Ch-01-JUNK-food.pdf',
          authority: 'Indian Academy of Pediatrics (IAP)',
          note: 'Indian pediatric guidance for balanced meals and picky eaters.',
        },
      ],
    };
  }

  return {
    topicKey: 'general_parenting',
    summary: `${agePhrase} simple daily routines, clear words, and safe play match how your child's brain and body grow best right now.`,
    standards: [
      {
        title: 'IAP: Normal Development Guideline (PDF)',
        url: 'https://iapindia.org/pdf/Ch-023-IAP-Parental-Guideline-Normal-Development.pdf',
        authority: 'Indian Academy of Pediatrics (IAP)',
        note: 'Indian pediatric age milestones and daily routines.',
      },
      {
        title: 'WHO Nurturing Care for Early Childhood Development Framework',
        url: 'https://www.who.int/publications/i/item/9789241514064',
        authority: 'World Health Organization (WHO)',
        note: 'WHO guidance on early childhood care and health.',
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
      setIsLoadingRefs(false);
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

  const isWaitingForLiveExplainability = isLoadingRefs && !fetchedRefs?.explainability;

  return (
    <div className={compact ? 'mt-3 pt-2.5 border-t border-white/10 space-y-2.5 text-left' : 'mt-4 pt-3.5 border-t border-white/12 space-y-3 text-left'}>
      {/* 1. TOP REFERENCES SECTION (COMPACT & ELEGANT, ABOVE EXPLAINABILITY) */}
      <section className="rounded-none bg-transparent border-0 border-t border-white/10 px-0 pt-4 pb-1 sm:rounded-xl sm:bg-[#0c1428]/85 sm:border sm:border-cyan-500/20 sm:px-3.5 sm:py-3 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <h4 className="text-xs sm:text-[13px] font-bold text-cyan-300 flex items-center gap-1.5 tracking-tight">
            <BookOpen className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
            <span>Top References</span>
          </h4>
        </div>

        {isLoadingRefs && googleLinks.length === 0 && youtubeVideos.length === 0 ? (
          <p className="text-[11px] text-slate-400">Matching Indian parenting blogs and English videos...</p>
        ) : (
          <div className="space-y-2.5">
            {/* Read More */}
            {googleLinks.length > 0 && (
              <div className="space-y-1.5">
                <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1">
                  <Globe className="w-3 h-3 text-cyan-400 shrink-0" />
                  <span>Read More</span>
                </div>
                <div className="space-y-1">
                  {googleLinks.map((item, idx) => (
                    <a
                      key={`g-${idx}-${item.url}`}
                      href={item.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-center justify-between gap-2.5 px-2.5 py-1.5 rounded-lg bg-white/[0.03] hover:bg-cyan-500/10 border border-white/[0.07] hover:border-cyan-400/35 transition-colors group no-underline"
                    >
                      <p className="min-w-0 flex-1 text-xs font-medium text-slate-100 group-hover:text-cyan-200 truncate">
                        <span className="text-cyan-400/80 font-semibold mr-1">{idx + 1}.</span>
                        {item.title}
                      </p>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {item.source && (
                          <span className="text-[10px] text-cyan-300/80 font-medium hidden sm:inline">
                            {item.source}
                          </span>
                        )}
                        <ExternalLink className="w-3.5 h-3.5 text-slate-400 group-hover:text-cyan-300 shrink-0" />
                      </div>
                    </a>
                  ))}
                </div>
              </div>
            )}

            {/* Watch Videos */}
            {youtubeVideos.length > 0 && (
              <div className="space-y-1.5">
                <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1">
                  <PlayCircle className="w-3 h-3 text-rose-400 shrink-0" />
                  <span>Watch Videos</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {youtubeVideos.map((vid, idx) => (
                    <a
                      key={`yt-${idx}-${vid.url}`}
                      href={vid.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-center gap-2.5 p-2 rounded-lg bg-white/[0.03] hover:bg-rose-500/10 border border-white/[0.07] hover:border-rose-400/35 transition-colors group no-underline"
                    >
                      {vid.videoId ? (
                        <div className="relative w-16 h-10 rounded-md overflow-hidden bg-slate-900 shrink-0 border border-white/10">
                          <img
                            src={`https://i.ytimg.com/vi/${vid.videoId}/mqdefault.jpg`}
                            alt={vid.title}
                            loading="lazy"
                            className="w-full h-full object-cover opacity-90 group-hover:opacity-100 transition-opacity"
                          />
                          <div className="absolute inset-0 flex items-center justify-center bg-black/30">
                            <PlayCircle className="w-4 h-4 text-white drop-shadow" />
                          </div>
                        </div>
                      ) : (
                        <div className="w-9 h-9 rounded-md bg-rose-500/20 flex items-center justify-center shrink-0">
                          <PlayCircle className="w-4 h-4 text-rose-400" />
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-semibold text-slate-100 group-hover:text-rose-200 leading-snug line-clamp-1">
                          {vid.title}
                        </p>
                        <span className="text-[10px] text-rose-300/80 font-semibold mt-0.5 inline-flex items-center gap-1">
                          YouTube
                          <ExternalLink className="w-2.5 h-2.5" />
                        </span>
                      </div>
                    </a>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </section>

      {/* 2. EXPLAINABILITY SECTION (SEPARATE, COMPACT, BELOW TOP REFERENCES) */}
      <section className="rounded-none bg-transparent border-0 border-t border-white/10 px-0 pt-4 pb-1 sm:rounded-xl sm:bg-[#0c1622]/85 sm:border sm:border-emerald-500/20 sm:px-3.5 sm:py-3 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <h4 className="text-xs sm:text-[13px] font-bold text-emerald-300 flex items-center gap-1.5 tracking-tight">
            <BrainCircuit className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            <span>Explainability</span>
          </h4>
        </div>

        {isWaitingForLiveExplainability ? (
          <p className="text-[11px] text-slate-400">Matching Indian pediatric standards (IAP / ICMR-NIN) & WHO guidance...</p>
        ) : (
          <>
            <p className="text-xs text-slate-200 leading-relaxed">
              {explainability.summary}
            </p>

            <div className="space-y-1.5">
              {explainability.standards.map((std, sIdx) => (
                <a
                  key={`${sIdx}-${std.url}`}
                  href={std.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center justify-between gap-2.5 px-2.5 py-2 rounded-lg bg-emerald-500/[0.05] hover:bg-emerald-500/12 border border-emerald-500/20 hover:border-emerald-400/35 transition-colors group no-underline"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-200 group-hover:text-white">
                      <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                      <span className="truncate">{std.title}</span>
                      {std.authority && (
                        <span className="text-[10px] text-emerald-300/75 font-medium shrink-0 hidden sm:inline">
                          · {std.authority}
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-300/90 pl-5 truncate">{std.note}</p>
                  </div>
                  <ExternalLink className="w-3.5 h-3.5 text-emerald-400/70 group-hover:text-emerald-200 shrink-0" />
                </a>
              ))}
            </div>
          </>
        )}
      </section>
    </div>
  );
};
