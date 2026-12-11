import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { 
  Clock, Check, Star, Trophy, Loader2
} from 'lucide-react';
import { useAuth, parseLocalBirthDate } from '../lib/AuthContext';
import { useLanguage } from '../lib/LanguageContext';
import { db, handleFirestoreError } from '../lib/firebase';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import { withRetry } from '../lib/firebaseUtils';
import { playSound } from '../lib/sounds';

import { AGE_GROUPS, RoutineItem, AgeGroupData } from '../data/routinesData';
import { ChildProfileSelector } from './ChildProfileSelector';
import { trackFeatureAction } from '../lib/analyticsTracker';

const getAgeBracketForChild = (child?: { age?: string; birthDate?: string }): string => {
  if (!child) return '0_6m';
  if (child.birthDate) {
    const dob = parseLocalBirthDate(child.birthDate);
    if (dob && !isNaN(dob.getTime())) {
      const now = new Date();
      let totalMonths = (now.getFullYear() - dob.getFullYear()) * 12 + (now.getMonth() - dob.getMonth());
      if (now.getDate() < dob.getDate()) totalMonths--;
      if (totalMonths < 6) return '0_6m';
      if (totalMonths < 12) return '6_12m';
      if (totalMonths < 24) return '1_2y';
      if (totalMonths < 36) return '2_3y';
      if (totalMonths < 48) return '3_4y';
      return '4_5y';
    }
  }
  const ageStr = (child.age || '').toLowerCase();
  if (ageStr.includes('4') || ageStr.includes('5')) return '4_5y';
  if (ageStr.includes('3')) return '3_4y';
  if (ageStr.includes('2')) return '2_3y';
  if (ageStr.includes('1')) return '1_2y';
  if (ageStr.includes('6') && (ageStr.includes('m') || ageStr.includes('mo'))) return '6_12m';
  if (ageStr.includes('m') || ageStr.includes('mo') || ageStr.includes('newborn')) return '0_6m';
  return '2_3y';
};

export const RoutineTracker: React.FC = () => {
  const { user, profile, childProfiles, activeChildIndex, isAccountUser } = useAuth();
  const { t } = useLanguage();
  const [pageChildId, setPageChildId] = useState<1 | 2>(() => (activeChildIndex === 2 ? 2 : 1));
  useEffect(() => {
    if (activeChildIndex === 1 || activeChildIndex === 2) {
      setPageChildId(activeChildIndex);
    }
  }, [activeChildIndex]);
  const currentChild = childProfiles.find(cp => cp.id === pageChildId) || childProfiles[0];
  const childName = currentChild?.name || profile?.babyName || profile?.childName || (isAccountUser ? 'Child' : (pageChildId === 2 ? 'Ananya' : 'Ashwath'));

  const [selectedAgeGroup, setSelectedAgeGroup] = useState<string>(() => getAgeBracketForChild(currentChild));
  const [selectedTimeType, setSelectedTimeType] = useState<'all' | 'morning' | 'evening' | 'bedtime'>('all');
  const [checkedRoutines, setCheckedRoutines] = useState<string[]>([]);
  const [showCelebration, setShowCelebration] = useState(false);
  const [dbLoading, setDbLoading] = useState(false);

  // Automatically update age group when selected child profile changes
  useEffect(() => {
    if (currentChild) {
      setSelectedAgeGroup(getAgeBracketForChild(currentChild));
    }
  }, [pageChildId, currentChild]);


  const currentAgeGroupData = AGE_GROUPS.find(g => g.id === selectedAgeGroup) || AGE_GROUPS[0];
  const currentRoutinesList = selectedTimeType === 'all'
    ? [...currentAgeGroupData.morning, ...currentAgeGroupData.evening, ...currentAgeGroupData.bedtime]
    : selectedTimeType === 'morning' 
      ? currentAgeGroupData.morning 
      : selectedTimeType === 'evening' 
        ? currentAgeGroupData.evening 
        : currentAgeGroupData.bedtime;

  const scopeKey = isAccountUser && user?.uid ? user.uid : 'guest';
  const activeChildKey = `child_${pageChildId}`;
  const routineStorageKey = `checked_routines_v2_${scopeKey}_${activeChildKey}`;
  const canUseFirestore = Boolean(user && db && user.uid !== 'guest_instant_user');

  // Load checked routines from Firestore or local storage scoped to active child
  useEffect(() => {
    const fetchCheckedState = async () => {
      if (canUseFirestore && user) {
        setDbLoading(true);
        try {
          const docRef = doc(db, 'user_routines', user.uid);
          const docSnap = await withRetry(() => getDoc(docRef), 'get', docRef.path);
          if (docSnap.exists()) {
            const data = docSnap.data();
            const perChildIds = data?.completedIdsByChild?.[activeChildKey];
            if (Array.isArray(perChildIds)) {
              setCheckedRoutines(perChildIds);
              setDbLoading(false);
              return;
            }
            if (pageChildId === 1 && Array.isArray(data?.completedIds)) {
              setCheckedRoutines(data.completedIds);
              setDbLoading(false);
              return;
            }
          }
          setCheckedRoutines([]);
          setDbLoading(false);
          return;
        } catch (error: any) {
          if (error?.code === 'permission-denied') {
            handleFirestoreError(error, 'get', `user_routines/${user.uid}`);
          }
          console.warn("Could not sync user routines from Firestore, using local fallback:", error);
        } finally {
          setDbLoading(false);
        }
      }
      
      // Fallback to scoped localStorage
      try {
        const saved =
          localStorage.getItem(routineStorageKey) ||
          (!isAccountUser && pageChildId === 1 ? localStorage.getItem('checked_routines_v2') : null);
        if (saved) {
          setCheckedRoutines(JSON.parse(saved));
        } else {
          setCheckedRoutines([]);
        }
      } catch {
        setCheckedRoutines([]);
      }
    };

    fetchCheckedState();
  }, [user, canUseFirestore, isAccountUser, pageChildId, scopeKey, activeChildKey, routineStorageKey]);

  const persistRoutineIds = async (updated: string[]) => {
    try {
      localStorage.setItem(routineStorageKey, JSON.stringify(updated));
    } catch (error) {
      console.error("Local storage fail:", error);
    }

    if (canUseFirestore && user) {
      try {
        const docRef = doc(db, 'user_routines', user.uid);
        await setDoc(docRef, {
          completedIdsByChild: {
            [activeChildKey]: updated
          },
          ...(pageChildId === 1 ? { completedIds: updated } : {}),
          updatedAt: new Date().toISOString()
        }, { merge: true });
      } catch (error: any) {
        if (error?.code === 'permission-denied') {
          handleFirestoreError(error, 'write', `user_routines/${user.uid}`);
        }
        console.error("Error syncing checked routine to Firestore:", error);
      }
    }
  };

  // Handle checking/unchecking routines
  const handleToggleCheck = async (id: string) => {
    playSound('pop');
    let updated: string[];
    if (checkedRoutines.includes(id)) {
      updated = checkedRoutines.filter(x => x !== id);
    } else {
      updated = [...checkedRoutines, id];
      void trackFeatureAction('Routine Checker', 'Routine Completed', 'routine');
    }
    setCheckedRoutines(updated);
    await persistRoutineIds(updated);

    // Check if all items in current sub-list are checked off
    const currentIds = currentRoutinesList.map(r => r.id);
    const allChecked = currentIds.every(cid => updated.includes(cid));
    if (allChecked) {
      playSound('glass');
      setShowCelebration(true);
    }
  };

  const handleSelectAllSection = async () => {
    playSound('glass');
    const currentIds = currentRoutinesList.map(r => r.id);
    const updated = Array.from(new Set([...checkedRoutines, ...currentIds]));
    setCheckedRoutines(updated);
    void trackFeatureAction('Routine Checker', 'Routine Completed', 'routine');
    await persistRoutineIds(updated);
    setShowCelebration(true);
  };

  const handleResetSection = async () => {
    playSound('glass');
    const currentIds = currentRoutinesList.map(r => r.id);
    const updated = checkedRoutines.filter(x => !currentIds.includes(x));
    setCheckedRoutines(updated);
    await persistRoutineIds(updated);
    setShowCelebration(false);
  };

  const completedCount = currentRoutinesList.filter(r => checkedRoutines.includes(r.id)).length;
  const totalCount = currentRoutinesList.length;


  return (
    <div id="routine-checker-section" className="w-full text-white font-sans max-w-5xl mx-auto pb-12">
      {/* Hero Banner Header - Compact & Sleek */}
      <div className="relative mb-5 text-center bg-gradient-to-br from-slate-900/90 to-indigo-950/50 py-4 px-5 sm:px-8 rounded-2xl md:rounded-3xl border border-white/10 shadow-xl overflow-hidden">
        <div className="absolute top-0 right-0 w-48 h-48 bg-cheerful-blue/10 blur-[70px] rounded-full pointer-events-none" />
        <div className="absolute bottom-0 left-0 w-36 h-36 bg-purple-500/5 blur-[60px] rounded-full pointer-events-none" />

        <div className="relative z-10 flex flex-col items-center">
          <div className="flex items-center gap-2 mb-2">
            <div className="p-1.5 bg-cheerful-blue/10 rounded-lg border border-cheerful-blue/25">
              <Clock className="w-4 h-4 text-cheerful-blue shrink-0" />
            </div>
            <span className="text-[10px] sm:text-xs font-black uppercase tracking-[0.2em] text-cheerful-blue bg-cheerful-blue/10 px-3 py-1 rounded-full border border-cheerful-blue/20">
              Pediatric Routine Coach · Personalized for {childName}
            </span>
          </div>
          <h1 className="text-xl sm:text-2xl lg:text-3xl font-black text-white mb-1.5 tracking-tight uppercase">
            Routine Coach
          </h1>
          <p className="text-white/75 text-[11px] sm:text-xs lg:text-[14px] w-full max-w-none lg:max-w-4xl mx-auto leading-snug lg:leading-relaxed px-2">
            Configure optimal day-to-day schedules optimized for infant age-brackets. Built to follow IAP, FSSAI & ICMR benchmarks for active wake windows, safe sleep, and early supplementary sensory inputs.
          </p>
        </div>
      </div>

      {/* Child Profile Selector (Scoped to Routine Coach) */}
      <div className="flex justify-center mb-4 max-w-2xl mx-auto">
        <ChildProfileSelector
          selectedChildId={pageChildId}
          onSelectChild={(id) => {
            setPageChildId(id);
            const targetChild = childProfiles.find(cp => cp.id === id);
            setSelectedAgeGroup(getAgeBracketForChild(targetChild));
          }}
          sectionContextName="Routine Coach"
        />
      </div>

      {/* Main Checklist Card */}
      <div className="bg-slate-900/60 border border-white/10 rounded-3xl md:rounded-[2rem] p-4 sm:p-6 shadow-2xl relative overflow-hidden mb-8">
        
        {/* Compact One-Line Two-Filter Control Bar (All Layouts: Mobile, Tablet, Desktop) */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-4 border-b border-white/10 mb-5">
          
          {/* Two Compact Filters Side-by-Side in One Line */}
          <div className="grid grid-cols-2 gap-2.5 w-full lg:w-auto lg:flex lg:items-center lg:gap-3">
            <div className="min-w-0 lg:w-52">
              <select
                aria-label="Select Child Age Bracket"
                value={selectedAgeGroup}
                onChange={(e) => {
                  playSound('click');
                  setSelectedAgeGroup(e.target.value);
                  setShowCelebration(false);
                }}
                className="w-full h-10 bg-[#0b1329] border border-white/15 hover:border-cheerful-blue/50 rounded-xl px-3 text-xs sm:text-sm font-bold text-white focus:outline-none focus:border-cheerful-blue cursor-pointer truncate transition-colors"
              >
                {AGE_GROUPS.map((g) => (
                  <option key={g.id} value={g.id} className="bg-slate-900 text-white">
                    {g.emoji} {g.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="min-w-0 lg:w-44">
              <select
                aria-label="Select Routine Time of Day"
                value={selectedTimeType}
                onChange={(e) => {
                  playSound('click');
                  setSelectedTimeType(e.target.value as 'morning' | 'evening' | 'bedtime' | 'all');
                  setShowCelebration(false);
                }}
                className="w-full h-10 bg-[#0b1329] border border-white/15 hover:border-cheerful-blue/50 rounded-xl px-3 text-xs sm:text-sm font-bold text-white focus:outline-none focus:border-cheerful-blue cursor-pointer truncate transition-colors"
              >
                <option value="all" className="bg-slate-900 text-white">🌟 All Routines</option>
                <option value="morning" className="bg-slate-900 text-white">☀️ Morning</option>
                <option value="evening" className="bg-slate-900 text-white">🌤️ Afternoon</option>
                <option value="bedtime" className="bg-slate-900 text-white">🌙 Bedtime</option>
              </select>
            </div>
          </div>

          {/* Compact Scoreboard with All Done & Reset */}
          <div className="flex items-center justify-between lg:justify-end gap-3 bg-black/25 px-3.5 py-2 rounded-xl border border-white/10 w-full lg:w-auto shrink-0 select-none">
            <div className="flex items-center gap-2">
              <span className="text-[10px] font-bold uppercase tracking-wider text-white/50">Progress</span>
              <div className="flex items-center gap-1">
                <span className="text-sm sm:text-base font-black text-white tabular-nums">
                  {completedCount} / {totalCount}
                </span>
                <Star className="w-3.5 h-3.5 text-cheerful-yellow fill-cheerful-yellow shrink-0" />
              </div>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={handleSelectAllSection}
                className="px-2.5 py-1.5 bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 hover:text-emerald-200 rounded-lg text-[10px] font-black uppercase tracking-wider border border-emerald-500/30 transition-all cursor-pointer flex items-center gap-1 whitespace-nowrap"
                title="Mark all items in this section completed"
              >
                <Check className="w-3 h-3 stroke-[3]" />
                <span>All Done</span>
              </button>
              <button
                type="button"
                onClick={handleResetSection}
                className="px-2.5 py-1.5 bg-white/5 hover:bg-white/10 text-white/60 hover:text-white rounded-lg text-[10px] font-black uppercase tracking-wider border border-white/10 transition-all cursor-pointer whitespace-nowrap"
              >
                Reset
              </button>
            </div>
          </div>
        </div>

        {/* List Grid */}
        <div className="relative min-h-[220px]">
          {/* Section celebration overlay */}
          <AnimatePresence>
            {showCelebration && (
              <motion.div
                initial={{ opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.95 }}
                className="absolute inset-0 z-20 backdrop-blur-md bg-slate-950/90 rounded-3xl flex flex-col items-center justify-center p-8 text-center border-2 border-white/10"
              >
                <motion.div
                  animate={{ rotate: [0, 10, -10, 10, 0], scale: [1, 1.15, 1] }}
                  transition={{ duration: 1.2, repeat: Infinity }}
                  className="p-5 bg-cheerful-yellow/10 border-2 border-cheerful-yellow/20 rounded-full text-cheerful-yellow mb-4 shrink-0"
                >
                  <Trophy className="w-16 h-16 fill-cheerful-yellow" />
                </motion.div>

                <h3 className="text-2xl md:text-3xl font-black text-white uppercase tracking-tight mb-2">
                  Daily stars achieved! 🌟
                </h3>
                <p className="text-white/60 text-sm max-w-md font-bold uppercase tracking-wider mb-6">
                  You checked off every activity for the {selectedTimeType} routine! Continuous, structured day plans protect baby brain growth.
                </p>

                <button
                  onClick={() => setShowCelebration(false)}
                  className="px-8 py-3.5 bg-cheerful-blue text-slate-950 rounded-2xl font-black uppercase text-xs tracking-widest hover:scale-105 active:scale-95 transition-all shadow-xl shadow-cheerful-blue/20 cursor-pointer"
                >
                  Return to Checklist 💖
                </button>
              </motion.div>
            )}
          </AnimatePresence>

          {dbLoading ? (
            <div className="flex flex-col items-center justify-center py-12 gap-3">
              <Loader2 className="w-8 h-8 animate-spin text-cheerful-blue" />
              <p className="text-xs font-black uppercase tracking-wider text-white/40">Syncing with database...</p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {currentRoutinesList.map((item, idx) => {
                const isChecked = checkedRoutines.includes(item.id);
                return (
                  <motion.div
                    key={item.id}
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: Math.min(idx * 0.02, 0.3) }}
                    className={`p-3.5 sm:p-4 rounded-2xl border transition-all duration-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-left relative overflow-hidden ${
                      isChecked
                        ? 'bg-[#0b1728]/85 border-emerald-500/35 shadow-md shadow-emerald-950/20'
                        : 'bg-[#0d1629]/90 border-white/10 hover:border-white/20 hover:bg-[#111e38]/90'
                    }`}
                  >
                    <div className="flex items-start sm:items-center gap-3.5 flex-1 min-w-0">
                      {/* Immediate Checkbox Button */}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleToggleCheck(item.id);
                        }}
                        className={`w-7 h-7 rounded-xl border flex items-center justify-center transition-all shrink-0 mt-0.5 sm:mt-0 cursor-pointer ${
                          isChecked
                            ? 'bg-emerald-500 border-emerald-400 text-slate-950 shadow-md shadow-emerald-500/30'
                            : 'bg-white/5 border-white/20 text-transparent hover:border-cyan-400'
                        }`}
                        title={isChecked ? "Mark as Incomplete" : "Mark as Completed"}
                      >
                        <Check className={`w-4 h-4 stroke-[3] ${isChecked ? 'opacity-100 text-slate-950' : 'opacity-0'}`} />
                      </button>

                      {/* Emoji Avatar */}
                      <span className="text-2xl p-2 rounded-xl bg-white/5 border border-white/10 shrink-0 select-none">
                        {item.emoji}
                      </span>

                      {/* Details */}
                      <div className="space-y-1 min-w-0 flex-1">
                        {isChecked && (
                          <div className="flex items-center gap-2 mb-0.5">
                            <span className="px-2 py-0.5 rounded-md bg-emerald-500/20 text-emerald-300 font-bold text-[10px] uppercase border border-emerald-400/30 flex items-center gap-1">
                              <Check className="w-3 h-3" /> Done
                            </span>
                          </div>
                        )}

                        <h3 className={`text-base font-black tracking-tight ${isChecked ? 'text-emerald-200 line-through decoration-emerald-400/60' : 'text-white'}`}>
                          {item.name}
                        </h3>

                        <p className="text-xs text-slate-300 font-medium line-clamp-2">
                          {item.desc}
                        </p>
                      </div>
                    </div>

                    {/* Quick action button */}
                    <div className="flex items-center justify-between sm:justify-end gap-3 pl-11 sm:pl-0 pt-2 sm:pt-0 border-t sm:border-t-0 border-white/5 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleToggleCheck(item.id)}
                        className={`px-3.5 py-1.5 rounded-xl font-bold text-xs transition-all flex items-center gap-1.5 cursor-pointer ${
                          isChecked
                            ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/30 hover:bg-emerald-500/30'
                            : 'bg-white/5 text-white/80 border border-white/10 hover:bg-white/10 hover:text-white'
                        }`}
                      >
                        {isChecked ? (
                          <>
                            <Check className="w-3.5 h-3.5 text-emerald-400" />
                            <span>Completed</span>
                          </>
                        ) : (
                          <span>Mark Done</span>
                        )}
                      </button>
                    </div>
                  </motion.div>
                );
              })}
            </div>
          )}
        </div>
      </div>


    </div>
  );
};
