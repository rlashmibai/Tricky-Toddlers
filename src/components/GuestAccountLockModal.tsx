import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { Lock, UserPlus, LogIn, X, Sparkles } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { playSound } from '../lib/sounds';

export const GUEST_LOCK_MODAL_EVENT = 'tt-open-guest-lock-modal';

export function triggerGuestAccountLockModal(attemptedField?: string): void {
  if (typeof window === 'undefined') return;
  playSound('glass');
  window.dispatchEvent(
    new CustomEvent(GUEST_LOCK_MODAL_EVENT, {
      detail: { attemptedField: attemptedField || 'Guest Account Details' },
    })
  );
}

export const GuestAccountLockModal: React.FC = () => {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [attemptedField, setAttemptedField] = useState<string>('Guest Account Details');

  useEffect(() => {
    const handler = (e: Event) => {
      const detail = (e as CustomEvent<{ attemptedField?: string }>).detail;
      setAttemptedField(detail?.attemptedField || 'Guest Account Details');
      setOpen(true);
    };
    window.addEventListener(GUEST_LOCK_MODAL_EVENT, handler);
    return () => window.removeEventListener(GUEST_LOCK_MODAL_EVENT, handler);
  }, []);

  if (typeof document === 'undefined') return null;

  const handleClose = () => {
    playSound('click');
    setOpen(false);
  };

  const handleCreateAccount = () => {
    playSound('glass');
    setOpen(false);
    navigate('/register');
  };

  const handleSignIn = () => {
    playSound('click');
    setOpen(false);
    navigate('/login');
  };

  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={handleClose}
          className="fixed inset-0 z-[200] flex items-center justify-center p-3 sm:p-5 bg-black/80 backdrop-blur-md"
          role="dialog"
          aria-modal="true"
          aria-labelledby="guest-lock-modal-title"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.94, y: 16 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.94, y: 16 }}
            transition={{ duration: 0.18, ease: 'easeOut' }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-3xl bg-gradient-to-br from-[#0e172d] via-[#0a1224] to-[#070b18] border-2 border-indigo-400/40 shadow-[0_24px_80px_rgba(0,0,0,0.85)] overflow-hidden text-left"
          >
            {/* Header */}
            <div className="px-5 py-4 border-b border-white/10 flex items-start justify-between gap-3 bg-indigo-500/10">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-2xl bg-indigo-500/20 border border-indigo-400/40 flex items-center justify-center shrink-0">
                  <Lock className="w-5 h-5 text-indigo-300" />
                </div>
                <div className="min-w-0">
                  <span className="text-[10px] font-black uppercase tracking-widest text-amber-300 block">
                    Read-Only Guest Demo
                  </span>
                  <h2
                    id="guest-lock-modal-title"
                    className="text-base sm:text-lg font-black text-white leading-tight"
                  >
                    Create a New Account to Edit
                  </h2>
                </div>
              </div>
              <button
                type="button"
                onClick={handleClose}
                aria-label="Close popup"
                className="w-9 h-9 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-slate-300 hover:text-white flex items-center justify-center shrink-0 cursor-pointer transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Body */}
            <div className="p-5 space-y-4">
              <p className="text-xs sm:text-sm text-slate-200 leading-relaxed">
                Changes to <strong className="text-white">{attemptedField}</strong> are disabled in the{' '}
                <strong className="text-emerald-300">Free Guest Account</strong> so everyone experiences a consistent demo profile.
              </p>

              <div className="p-3.5 rounded-2xl bg-white/[0.04] border border-white/10 space-y-1.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-400 font-semibold">Guest Username / Parent:</span>
                  <span className="text-white font-black">Lashmi</span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-400 font-semibold">Guest Mail ID:</span>
                  <span className="text-indigo-200 font-mono font-bold">lashmi****@gmail.com</span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-400 font-semibold">Child Profiles:</span>
                  <span className="text-emerald-300 font-bold">Ashwath &amp; Ananya</span>
                </div>
              </div>

              <p className="text-xs text-slate-300 leading-relaxed flex items-start gap-2">
                <Sparkles className="w-4 h-4 text-indigo-300 shrink-0 mt-0.5" />
                <span>
                  Create your own free personal account to customize parent details, email, child names, ages, and save private family records.
                </span>
              </p>

              {/* Action Buttons */}
              <div className="space-y-2.5 pt-1">
                <button
                  type="button"
                  onClick={handleCreateAccount}
                  className="w-full py-3 px-4 rounded-2xl bg-gradient-to-r from-indigo-500 via-purple-500 to-indigo-600 hover:from-indigo-400 hover:to-purple-500 text-white font-black text-sm flex items-center justify-center gap-2 shadow-lg shadow-indigo-500/30 active:scale-[0.98] transition-all cursor-pointer"
                >
                  <UserPlus className="w-4 h-4 shrink-0" />
                  <span>Create New Account</span>
                </button>

                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={handleSignIn}
                    className="py-2.5 px-3 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-white font-bold text-xs flex items-center justify-center gap-1.5 transition-all cursor-pointer"
                  >
                    <LogIn className="w-3.5 h-3.5 text-indigo-300 shrink-0" />
                    <span>Sign In</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleClose}
                    className="py-2.5 px-3 rounded-xl bg-white/[0.04] hover:bg-white/10 border border-white/10 text-slate-300 hover:text-white font-bold text-xs transition-all cursor-pointer"
                  >
                    Continue as Guest
                  </button>
                </div>
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body
  );
};
