import React from 'react';
import { motion } from 'motion/react';
import { useLanguage, SUPPORTED_LANGUAGES } from '../lib/LanguageContext';
import { useAuth } from '../lib/AuthContext';
import { playSound } from '../lib/sounds';
import { useNavigate } from 'react-router-dom';
import { Baby, Sparkles, ArrowRight, Languages } from 'lucide-react';

interface OnboardingScreenProps {
  onComplete: () => void;
}

export const OnboardingScreen: React.FC<OnboardingScreenProps> = ({ onComplete }) => {
  const { setLanguage } = useLanguage();
  const { refreshProfile } = useAuth();
  const navigate = useNavigate();

  const handleSelectLanguage = async (code: string) => {
    playSound('glass');
    
    // Save to local storage and update app language state
    await setLanguage(code);
    localStorage.setItem('onboarding_completed', 'true');
    
    onComplete();

    // Navigate directly to Baby Profile & Health Settings (not plans)
    navigate('/profile?tab=baby');
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-[#030612]/90 backdrop-blur-xl p-4 overflow-y-auto">
      {/* Background glowing blobs */}
      <div className="absolute top-[20%] left-[20%] w-[300px] h-[300px] bg-indigo-500/10 blur-[80px] rounded-full animate-pulse" />
      <div className="absolute bottom-[20%] right-[20%] w-[400px] h-[400px] bg-cheerful-pink/5 blur-[100px] rounded-full animate-pulse" style={{ animationDuration: '6s' }} />

      <motion.div
        initial={{ opacity: 0, scale: 0.95, y: 20 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ type: 'spring', duration: 0.5 }}
        className="relative w-full max-w-2xl max-h-[92dvh] overflow-y-auto bg-[#0a1022]/95 border border-white/15 rounded-3xl sm:rounded-[2.5rem] p-5 sm:p-8 md:p-10 shadow-2xl backdrop-blur-2xl"
      >
        <div className="text-center mb-6 sm:mb-8">
          <motion.div 
            initial={{ scale: 0.5 }}
            animate={{ scale: 1 }}
            transition={{ type: 'spring', damping: 10, stiffness: 100 }}
            className="w-14 h-14 sm:w-16 sm:h-16 bg-gradient-to-tr from-indigo-500 to-indigo-600 rounded-2xl sm:rounded-3xl flex items-center justify-center mx-auto mb-4 sm:mb-5 shadow-xl shadow-indigo-500/20 border border-white/15"
          >
            <Baby className="text-white w-7 h-7 sm:w-8 sm:h-8" />
          </motion.div>
          <h1 className="text-2xl sm:text-4xl md:text-5xl font-sans font-black tracking-tight text-white mb-2 sm:mb-3 text-balance">
            Welcome to <span className="text-transparent bg-clip-text bg-gradient-to-r from-indigo-400 via-purple-400 to-cheerful-pink">Tricky Toddlers</span>
          </h1>
          <p className="text-white/70 text-sm sm:text-base md:text-lg max-w-md mx-auto leading-relaxed">
            Your personalized guide to navigating the toddler years. Select your preferred language to begin.
          </p>
        </div>

        <div className="grid grid-cols-2 landscape-grid-3 gap-2.5 sm:gap-3.5 mb-6">
          {SUPPORTED_LANGUAGES.map((lang, index) => (
            <motion.button
              key={lang.code}
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.03 * (index + 1) }}
              whileHover={{ scale: 1.02, backgroundColor: 'rgba(255, 255, 255, 0.05)' }}
              whileTap={{ scale: 0.98 }}
              onClick={() => handleSelectLanguage(lang.code)}
              className="group p-3.5 sm:p-4 min-h-[56px] bg-white/[0.03] border border-white/10 rounded-2xl text-left hover:border-indigo-500/40 transition-all flex items-center justify-between gap-2 cursor-pointer"
            >
              <div className="min-w-0">
                <div className="font-bold text-sm sm:text-base text-white group-hover:text-indigo-300 transition-colors truncate">
                  {lang.localName}
                </div>
                <div className="text-xs text-white/50 uppercase tracking-wider font-mono font-semibold mt-0.5 truncate">
                  {lang.name}
                </div>
              </div>
              <div className="w-8 h-8 sm:w-9 sm:h-9 bg-white/5 rounded-xl flex items-center justify-center text-indigo-400 group-hover:bg-indigo-500 group-hover:text-white transition-all shrink-0">
                <ArrowRight className="w-4 h-4" />
              </div>
            </motion.button>
          ))}
        </div>

        <div className="flex items-center justify-center gap-2 text-xs text-white/20 uppercase tracking-widest font-mono font-black border-t border-white/5 pt-6">
          <Languages className="w-4 h-4 text-white/30" />
          <span>Multilingual Indian Languages Support Included</span>
          <Sparkles className="w-3.5 h-3.5 text-cheerful-yellow animate-spin" style={{ animationDuration: '4s' }} />
        </div>
      </motion.div>
    </div>
  );
};
