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

export interface QuestionReferencesPayload {
  googleLinks: QuestionReferenceGoogleLink[];
  youtubeVideos: QuestionReferenceYouTubeVideo[];
}

interface ConversationReferencesAndExplainabilityProps {
  query: string;
  responseText?: string;
  childName?: string;
  prefetchedReferences?: QuestionReferencesPayload | null;
  extraWebSources?: Array<{ title: string; uri: string }>;
  compact?: boolean;
}

function getExplainabilityDetails(contextText: string): {
  summary: string;
  standards: Array<{ title: string; url: string; note: string }>;
} {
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
    return {
      summary:
        'Follows Indian Academy of Pediatrics (IAP) emergency protocols—five firm back blows plus chest or abdominal thrusts clear airway blocks quickly, while early hospital triage protects breathing.',
      standards: [
        {
          title: 'IAP Parental Guidelines on Choking & Pediatric First Aid',
          url: 'https://iapindia.org/parental-guidelines/',
          note: 'Official Indian emergency relief and triage protocol.',
        },
        {
          title: 'FSSAI & ICMR-NIN Safe Feeding & Airway Standards',
          url: 'https://www.nin.res.in/',
          note: 'Safe texture preparation to prevent infant and toddler choking.',
        },
      ],
    };
  }

  if (lq.includes('potty') || lq.includes('toilet') || lq.includes('diaper') || lq.includes('pee') || lq.includes('poop')) {
    return {
      summary:
        'Bladder and bowel control relies on nerve readiness and relaxed pelvic muscles (feet flat on a stool). Calm, pressure-free routines build control faster than forcing.',
      standards: [
        {
          title: 'IAP Parental Guidelines on Toilet Training Readiness',
          url: 'https://iapindia.org/parental-guidelines/',
          note: 'Explains readiness signs, footstool posture, and gentle accident care.',
        },
        {
          title: 'ICMR-NIN Child Hygiene & Hydration Standards',
          url: 'https://www.nin.res.in/',
          note: 'Post-meal bathroom timing, fluids, and fiber guidance.',
        },
      ],
    };
  }

  if (lq.includes('colic') || lq.includes('gas') || (lq.includes('cry') && !lq.includes('public'))) {
    return {
      summary:
        'Young babies have developing tummies and tired evening nervous systems. Rhythmic holding, upright burping, and gentle bicycle leg movements ease trapped gas and calm crying.',
      standards: [
        {
          title: 'IAP Guideline on Excessive Crying & Infantile Colic',
          url: 'https://iapindia.org/parental-guidelines/',
          note: 'Why evening fussiness happens and safe soothing methods.',
        },
        {
          title: 'ICMR-NIN Infant Digestive & Feeding Guidelines',
          url: 'https://www.nin.res.in/',
          note: 'Burping positions and when to check with your doctor.',
        },
      ],
    };
  }

  if (lq.includes('sleep') || lq.includes('nap') || lq.includes('wake') || lq.includes('bedtime') || lq.includes('night') || lq.includes('regression')) {
    return {
      summary:
        'Steady wake windows and a calm, screen-free bedtime routine cue natural sleep hormones so children settle faster without overtired meltdowns.',
      standards: [
        {
          title: 'IAP Parental Guidelines on Infant & Child Sleep Hygiene',
          url: 'https://iapindia.org/parental-guidelines/',
          note: 'Age-matched wake windows and safe bedtime habits.',
        },
        {
          title: 'WHO Child Sleep & Daily Rest Recommendations',
          url: 'https://www.who.int/health-topics/child-health',
          note: 'Recommended 24-hour sleep ranges by age.',
        },
      ],
    };
  }

  if (
    lq.includes('feed') ||
    lq.includes('milk') ||
    lq.includes('eat') ||
    lq.includes('food') ||
    lq.includes('picky') ||
    lq.includes('ragi') ||
    lq.includes('khichdi') ||
    lq.includes('wean') ||
    lq.includes('solid') ||
    lq.includes('nutrition') ||
    lq.includes('sugar') ||
    lq.includes('allergen') ||
    lq.includes('nova')
  ) {
    return {
      summary:
        'Pairing tiny portions of new foods alongside one familiar favorite reduces mealtime pressure while building iron, protein, and safe allergen awareness aligned with child nutrition standards.',
      standards: [
        {
          title: 'ICMR-National Institute of Nutrition (NIN) Dietary Guidelines',
          url: 'https://www.nin.res.in/',
          note: 'Indian child nutrition, iron-rich foods, and balanced meal portions.',
        },
        {
          title: 'FSSAI Eat Right India & IAP Feeding Standards',
          url: 'https://www.fssai.gov.in/',
          note: 'Responsive feeding, label safety, and choking-safe textures.',
        },
      ],
    };
  }

  if (lq.includes('tantrum') || lq.includes('meltdown') || lq.includes('hit') || lq.includes('bite') || lq.includes('kick') || lq.includes('script') || lq.includes('aggress') || lq.includes('sibling') || lq.includes('share')) {
    return {
      summary:
        'Toddlers feel big emotions faster than their speech and self-control areas develop. Staying calm and using short, clear words settles emotional storms faster than long lectures.',
      standards: [
        {
          title: 'IAP Positive Parenting & Managing Toddler Tantrums Guide',
          url: 'https://iapindia.org/parental-guidelines/',
          note: 'Why calm co-regulation and short scripts work at this stage.',
        },
        {
          title: 'AAP HealthyChildren Behavior & Emotional Guidance',
          url: 'https://www.healthychildren.org/English/ages-stages/toddler/Pages/Temper-Tantrums.aspx',
          note: 'Practical emotion-naming and safe boundary steps.',
        },
      ],
    };
  }

  return {
    summary:
      'Guidance is matched to your child’s current age and safety profile under Indian Academy of Pediatrics (IAP) and ICMR-NIN standards using steady daily habits and plain everyday words.',
    standards: [
      {
        title: 'Indian Academy of Pediatrics (IAP) Growth & Milestone Standards',
        url: 'https://iapindia.org/parental-guidelines/',
        note: 'Clinical benchmarks for motor, language, and social growth.',
      },
      {
        title: 'ICMR-NIN & FSSAI Child Nutrition and Development Standards',
        url: 'https://www.nin.res.in/',
        note: 'Balanced nutrition and healthy everyday routines.',
      },
    ],
  };
}

const isSafeHttpUrl = (url?: string): url is string =>
  Boolean(url && /^https?:\/\//i.test(url.trim()));

export const ConversationReferencesAndExplainability: React.FC<ConversationReferencesAndExplainabilityProps> = ({
  query,
  responseText = '',
  childName,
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
    if (prefetchedReferences || !query.trim()) return;
    let cancelled = false;
    setIsLoadingRefs(true);

    fetch('/api/question-references', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: query.trim(), childName }),
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!cancelled && data && (Array.isArray(data.googleLinks) || Array.isArray(data.youtubeVideos))) {
          setFetchedRefs({
            googleLinks: Array.isArray(data.googleLinks) ? data.googleLinks.slice(0, 3) : [],
            youtubeVideos: Array.isArray(data.youtubeVideos) ? data.youtubeVideos.slice(0, 2) : [],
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
  }, [query, childName, prefetchedReferences]);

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

  const explainability = useMemo(() => {
    return getExplainabilityDetails(`${query} ${responseText}`);
  }, [query, responseText]);

  return (
    <div className={compact ? 'mt-3 pt-3 border-t border-white/10 space-y-3 text-left' : 'mt-6 pt-5 border-t border-white/15 space-y-5 text-left'}>
      {/* 1. TOP REFERENCES SECTION (ABOVE EXPLAINABILITY) */}
      <section className="rounded-2xl bg-[#0c1428]/90 border border-cyan-500/25 p-4 sm:p-5 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h4 className="text-sm sm:text-base font-extrabold text-cyan-300 flex items-center gap-2 tracking-tight">
            <BookOpen className="w-4 h-4 text-cyan-400 shrink-0" />
            <span>Top References</span>
          </h4>
          <span className="text-[11px] font-bold text-slate-400">
            3 Google Links · 2 YouTube Videos
          </span>
        </div>

        {isLoadingRefs && googleLinks.length === 0 && youtubeVideos.length === 0 ? (
          <p className="text-xs text-slate-400">Finding top links and videos for this question...</p>
        ) : (
          <div className="space-y-4">
            {/* Top 3 Links from Google */}
            <div className="space-y-2">
              <div className="text-[11px] font-bold uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
                <Globe className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                <span>Top 3 Links from Google</span>
              </div>
              <div className="space-y-2">
                {googleLinks.map((item, idx) => (
                  <a
                    key={`g-${idx}-${item.url}`}
                    href={item.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-start justify-between gap-3 p-2.5 sm:p-3 rounded-xl bg-white/[0.04] hover:bg-cyan-500/10 border border-white/10 hover:border-cyan-400/40 transition-all group no-underline"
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
                    <ExternalLink className="w-3.5 h-3.5 text-slate-400 group-hover:text-cyan-300 shrink-0 mt-1" />
                  </a>
                ))}
              </div>
            </div>

            {/* 2 Videos from YouTube */}
            <div className="space-y-2">
              <div className="text-[11px] font-bold uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
                <PlayCircle className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                <span>2 Videos from YouTube</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {youtubeVideos.map((vid, idx) => (
                  <a
                    key={`yt-${idx}-${vid.url}`}
                    href={vid.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center gap-3 p-2.5 rounded-xl bg-white/[0.04] hover:bg-rose-500/10 border border-white/10 hover:border-rose-400/40 transition-all group no-underline"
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
        <h4 className="text-sm sm:text-base font-extrabold text-emerald-300 flex items-center gap-2 tracking-tight">
          <BrainCircuit className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>Explainability</span>
        </h4>

        <p className="text-xs sm:text-sm text-slate-200 leading-relaxed">
          {explainability.summary}
        </p>

        <div className="space-y-1.5 pt-1">
          {explainability.standards.map((std, sIdx) => (
            <a
              key={sIdx}
              href={std.url}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-start justify-between gap-2 p-2.5 rounded-xl bg-emerald-500/[0.06] hover:bg-emerald-500/15 border border-emerald-500/20 transition-all group no-underline"
            >
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 text-xs font-bold text-emerald-200 group-hover:text-white">
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  <span className="truncate">{std.title}</span>
                </div>
                <p className="text-[11px] text-slate-300 mt-0.5 pl-5">{std.note}</p>
              </div>
              <ExternalLink className="w-3.5 h-3.5 text-emerald-400/70 group-hover:text-emerald-200 shrink-0 mt-0.5" />
            </a>
          ))}
        </div>
      </section>
    </div>
  );
};
