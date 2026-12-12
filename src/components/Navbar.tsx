import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../lib/AuthContext';
import { useLanguage, SUPPORTED_LANGUAGES } from '../lib/LanguageContext';
import { signOut } from 'firebase/auth';
import { auth } from '../lib/firebase';
import { 
  LogOut, 
  User, 
  Baby, 
  Languages,
  Heart,
  Compass,
  ChevronDown,
  MessageSquareHeart,
  Crown,
  Home,
  BookOpen,
  Sparkles,
  Camera,
  Utensils,
  Activity,
  Award,
  Clock,
  Syringe,
  Stethoscope,
  Palette,
  ShoppingBag,
  Users,
  MessageCircle,
  Tv,
  AlertCircle,
  HelpCircle,
  Menu,
  UserPlus,
  LogIn,
  Lock,
  X,
  ArrowRight,
  BarChart3,
  MessageSquare,
  FileText
} from 'lucide-react';
import { playSound } from '../lib/sounds';
import { triggerToast } from '../lib/ToastContext';
import { shouldLockPremiumFeature } from '../lib/premiumUtils';
import { trackSiteAnalyticsEvent } from '../lib/analyticsTracker';
import { motion, AnimatePresence } from 'motion/react';

interface MenuItem {
  id: string;
  tab?: string;
  subTab?: string;
  path?: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  iconColor: string;
  badge?: string;
  badgeClass?: string;
}

export const Navbar: React.FC = () => {
  const {
    user,
    profile,
    loginAsGuest,
    needsProfileSetup,
    isSessionActive,
    setSessionActive,
    isGuestDemo,
    isAccountUser,
    childProfiles,
    activeChildIndex,
    switchActiveChild,
  } = useAuth();
  const isPremiumLocked = shouldLockPremiumFeature(user, profile, isSessionActive);
  const { language, setLanguage, t } = useLanguage();
  const navigate = useNavigate();
  const location = useLocation();
  const [langDropdownOpen, setLangDropdownOpen] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [mobileAccountOpen, setMobileAccountOpen] = useState(false);
  const [mobileLangOpen, setMobileLangOpen] = useState(false);
  const [aboutDropdownOpen, setAboutDropdownOpen] = useState(false);
  const [tabletNavOpen, setTabletNavOpen] = useState(false);
  const [tabletMoreOpen, setTabletMoreOpen] = useState(false);
  const [tabletLangOpen, setTabletLangOpen] = useState(false);
  const [tabletAccountOpen, setTabletAccountOpen] = useState(false);
  const [setupNotice, setSetupNotice] = useState(false);
  const [modePromptModal, setModePromptModal] = useState<{
    open: boolean;
    targetTab?: string;
    targetSubTab?: string;
    targetPath?: string;
    featureLabel?: string;
  }>({ open: false });

  const aboutDropdownRef = useRef<HTMLDivElement>(null);
  const langDropdownRef = useRef<HTMLDivElement>(null);
  const tabletMenuBtnRef = useRef<HTMLButtonElement>(null);
  const tabletMenuPanelRef = useRef<HTMLDivElement>(null);
  const tabletMoreRef = useRef<HTMLDivElement>(null);
  const tabletLangRef = useRef<HTMLDivElement>(null);
  const tabletAccountRef = useRef<HTMLDivElement>(null);

  // Close dropdowns on route changes
  useEffect(() => {
    setAboutDropdownOpen(false);
    setLangDropdownOpen(false);
    setTabletNavOpen(false);
    setTabletMoreOpen(false);
    setTabletLangOpen(false);
    setTabletAccountOpen(false);
    setMobileNavOpen(false);
    setMobileAccountOpen(false);
    setMobileLangOpen(false);
  }, [location.pathname, location.search]);

  // Listen for Landing Page feature card clicks requesting mode selection
  useEffect(() => {
    const handleOpenModePrompt = (e: Event) => {
      const detail = (e as CustomEvent).detail || {};
      setModePromptModal({
        open: true,
        targetTab: detail.tab,
        targetSubTab: detail.subTab,
        targetPath: detail.path,
        featureLabel: detail.label || 'this feature',
      });
    };
    window.addEventListener('tt-open-mode-prompt', handleOpenModePrompt);
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setModePromptModal({ open: false });
        setTabletNavOpen(false);
        setTabletMoreOpen(false);
        setTabletLangOpen(false);
        setTabletAccountOpen(false);
        setMobileNavOpen(false);
        setMobileAccountOpen(false);
        setMobileLangOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('tt-open-mode-prompt', handleOpenModePrompt);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  // Close dropdowns when clicking anywhere outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent | TouchEvent) => {
      const target = event.target as Node;
      if (aboutDropdownRef.current && !aboutDropdownRef.current.contains(target)) {
        setAboutDropdownOpen(false);
      }
      if (langDropdownRef.current && !langDropdownRef.current.contains(target)) {
        setLangDropdownOpen(false);
      }
      if (
        !tabletMenuBtnRef.current?.contains(target) &&
        !tabletMenuPanelRef.current?.contains(target)
      ) {
        setTabletNavOpen(false);
      }
      if (tabletMoreRef.current && !tabletMoreRef.current.contains(target)) {
        setTabletMoreOpen(false);
      }
      if (tabletLangRef.current && !tabletLangRef.current.contains(target)) {
        setTabletLangOpen(false);
      }
      if (tabletAccountRef.current && !tabletAccountRef.current.contains(target)) {
        setTabletAccountOpen(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside, true);
    document.addEventListener('touchstart', handleClickOutside, true);

    return () => {
      document.removeEventListener('mousedown', handleClickOutside, true);
      document.removeEventListener('touchstart', handleClickOutside, true);
    };
  }, []);

  const currentPath = location.pathname;
  const searchParamsObj = new URLSearchParams(location.search);
  const currentTab = searchParamsObj.get('tab') || (currentPath === '/' || currentPath === '/tricky-toddlers' ? 'home' : '');
  const currentSubTab = searchParamsObj.get('sub') || '';

  const menuItems: MenuItem[] = [
    // Row 1 (Items 1-7)
    {
      id: 'ai',
      tab: 'ai',
      label: t('aiAssistant') || 'AI Assistant',
      icon: Sparkles,
      iconColor: 'text-amber-400'
    },
    {
      id: 'milestones',
      tab: 'milestones',
      label: t('milestoneTracker') || 'Milestone Tracker',
      icon: Award,
      iconColor: 'text-purple-400'
    },
    {
      id: 'routine',
      tab: 'routine',
      label: t('routineTracker') || 'Routine Checker',
      icon: Clock,
      iconColor: 'text-blue-400'
    },
    {
      id: 'vaccine',
      tab: 'vaccine',
      label: t('vaccineTracker') || 'Vaccine Tracker',
      icon: Syringe,
      iconColor: 'text-teal-400'
    },
    {
      id: 'food',
      tab: 'food',
      label: t('aiNutriChef') || 'AI NutriChef',
      icon: Utensils,
      iconColor: 'text-emerald-400'
    },
    {
      id: 'videos',
      tab: 'videos',
      label: t('toddlerTV') || 'Toddler TV',
      icon: Tv,
      iconColor: 'text-purple-400'
    },
    {
      id: 'pediatric',
      tab: 'pediatric',
      label: t('pediatricConsultation') || 'Pediatric Care',
      icon: Stethoscope,
      iconColor: 'text-sky-400'
    },
    // Row 2 (Items 8-14)
    {
      id: 'tales',
      tab: 'tales',
      label: t('toddlerTales') || 'Toddler Tales',
      icon: BookOpen,
      iconColor: 'text-amber-400'
    },
    {
      id: 'learning',
      tab: 'learning',
      label: t('toddlerAcademy') || 'Toddler Academy',
      icon: Palette,
      iconColor: 'text-pink-400'
    },
    {
      id: 'store',
      tab: 'store',
      label: t('babyStore') || 'Baby Store',
      icon: ShoppingBag,
      iconColor: 'text-emerald-400',
      badge: 'NEW',
      badgeClass: 'bg-emerald-400/20 text-emerald-300 border border-emerald-400/30'
    },
    {
      id: 'community',
      tab: 'community',
      label: t('communityHelp') || 'Community Help',
      icon: Users,
      iconColor: 'text-lime-400'
    },
    {
      id: 'chat',
      tab: 'chat',
      label: t('parentConnect') || 'Parent Connect',
      icon: MessageCircle,
      iconColor: 'text-indigo-400'
    },
    {
      id: 'foodlens',
      tab: 'foodlens',
      label: t('foodLensPro') || 'FoodLens AI',
      icon: isPremiumLocked ? Lock : Camera,
      iconColor: 'text-amber-300',
      badge: isPremiumLocked ? 'LOCKED' : 'PREMIUM',
      badgeClass: isPremiumLocked
        ? 'bg-amber-500/25 text-amber-300 border border-amber-400/50 font-black shadow-sm'
        : 'bg-gradient-to-r from-amber-400 to-yellow-400 text-black font-black shadow-sm'
    },
    {
      id: 'nutriband',
      tab: 'nutriband',
      label: t('nutriBand') || 'NutriBand',
      icon: isPremiumLocked ? Lock : Activity,
      iconColor: isPremiumLocked ? 'text-amber-300' : 'text-cyan-400',
      badge: isPremiumLocked ? 'LOCKED' : 'PREMIUM',
      badgeClass: isPremiumLocked
        ? 'bg-amber-500/25 text-amber-300 border border-amber-400/50 font-black shadow-sm'
        : 'bg-gradient-to-r from-amber-400 to-yellow-400 text-black font-black shadow-sm'
    }
  ];

  const tabletPediatricSubItems: MenuItem[] = [
    {
      id: 'pediatric-live',
      tab: 'pediatric',
      subTab: 'live',
      label: 'Live Sessions',
      icon: Tv,
      iconColor: 'text-indigo-300',
    },
    {
      id: 'pediatric-chat',
      tab: 'pediatric',
      subTab: 'chat',
      label: 'Doctor Chat',
      icon: MessageSquare,
      iconColor: 'text-blue-300',
    },
    {
      id: 'pediatric-reports',
      tab: 'pediatric',
      subTab: 'reports',
      label: 'Growth Reports',
      icon: FileText,
      iconColor: 'text-cyan-300',
    },
  ];

  const isItemActive = (item: MenuItem) => {
    if (item.path) {
      return currentPath === item.path || currentPath.startsWith(item.path);
    }
    if (item.tab) {
      if (item.tab === 'home') {
        return (currentPath === '/' || currentPath === '/tricky-toddlers') && (!currentTab || currentTab === 'home');
      }
      if (item.subTab) {
        return (currentPath === '/' || currentPath === '/tricky-toddlers') && currentTab === item.tab && currentSubTab === item.subTab;
      }
      if (item.tab === 'pediatric' && currentSubTab && ['live', 'chat', 'reports'].includes(currentSubTab)) {
        return false;
      }
      return (currentPath === '/' || currentPath === '/tricky-toddlers') && currentTab === item.tab;
    }
    return false;
  };

  const handleMenuClick = (item: MenuItem) => {
    playSound('glass');
    // If on Landing Page (not signed into Guest or Personal Account) and clicking a feature tab, prompt mode choice
    if (!isSessionActive && item.tab !== 'home') {
      setModePromptModal({
        open: true,
        targetTab: item.tab,
        targetSubTab: item.subTab,
        targetPath: item.path,
        featureLabel: item.label,
      });
      return;
    }
    if (needsProfileSetup) {
      setSetupNotice(true);
      setTimeout(() => setSetupNotice(false), 4500);
      navigate('/profile?mandatory=true');
      return;
    }
    if (item.path) {
      navigate(item.path);
    } else if (item.tab) {
      navigate(item.subTab ? `/?tab=${item.tab}&sub=${item.subTab}` : `/?tab=${item.tab}`);
      if (item.tab === 'home') {
        window.dispatchEvent(new CustomEvent('nav-reset-to-home'));
      } else {
        window.dispatchEvent(new CustomEvent('nav-tab-refresh', { detail: { tab: item.tab, subTab: item.subTab } }));
      }
    }
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
    document.documentElement.scrollTop = 0;
    document.body.scrollTop = 0;
  };

  const handleBrandClick = (e?: React.MouseEvent) => {
    e?.preventDefault();
    playSound('glass');
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
    document.documentElement.scrollTop = 0;
    document.body.scrollTop = 0;

    if (needsProfileSetup && isSessionActive) {
      setSetupNotice(true);
      setTimeout(() => setSetupNotice(false), 4500);
      navigate('/profile?mandatory=true');
      return;
    }

    navigate('/?tab=home');
    window.dispatchEvent(new CustomEvent('nav-reset-to-home'));
  };

  const handleQuickGuestClick = async (targetTabAfter?: string, targetSubTabAfter?: string, targetPathAfter?: string) => {
    playSound('glass');
    const wasFromModal = modePromptModal.open;
    const modalFeature = modePromptModal.featureLabel;
    setLanguage('en');
    localStorage.setItem('tt_auth_mode', 'guest');
    localStorage.removeItem('user_logged_out');
    localStorage.setItem('parent_name', 'Lashmi');
    localStorage.setItem('baby_name', 'Ashwath');
    localStorage.setItem('child_1_name', 'Ashwath');
    localStorage.setItem('child_2_name', 'Ananya');
    localStorage.setItem('user_contact_email', 'lashmi****@gmail.com');
    setModePromptModal({ open: false });

    const destTab = targetTabAfter || 'ai';

    // Switch page and tab synchronously in the same frame BEFORE activating session or awaiting network calls
    if (targetPathAfter) {
      navigate(targetPathAfter);
    } else {
      window.dispatchEvent(new CustomEvent('nav-tab-refresh', { detail: { tab: destTab, subTab: targetSubTabAfter } }));
      navigate(targetSubTabAfter ? `/?tab=${destTab}&sub=${targetSubTabAfter}` : `/?tab=${destTab}`);
    }
    setSessionActive(true);
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
    document.documentElement.scrollTop = 0;
    document.body.scrollTop = 0;

    triggerToast('Signed into Guest account.', 'success', 'Guest Mode', 3500);

    try {
      await loginAsGuest();
    } catch (err) {
      console.warn("Guest login via top bar:", err);
    }

    trackSiteAnalyticsEvent({
      accountType: 'Guest Account',
      entryPoint: wasFromModal
        ? `Feature Popup Modal (${modalFeature || destTab})`
        : 'Top Navbar (Free Guest Access)',
      personaName: 'Lashmi',
      childProfile: 'Ashwath (2 Years 6 Months)',
      activeTab: destTab,
    });
  };

  const handleLogout = () => {
    playSound('pop');
    const wasAccountUser = isAccountUser;
    localStorage.setItem('tt_auth_mode', 'guest');
    localStorage.setItem('user_logged_out', 'true');

    // Switch to Homepage synchronously in 0ms before any background auth cleanup
    window.dispatchEvent(new CustomEvent('nav-reset-to-home'));
    navigate('/?tab=home', { replace: true });
    setSessionActive(false);
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
    document.documentElement.scrollTop = 0;
    document.body.scrollTop = 0;
    triggerToast('Signed out safely.', 'info', 'Signed Out', 3500);

    if (wasAccountUser && auth) {
      signOut(auth).catch((error) => {
        console.error("Logout error:", error);
      });
    }
  };

  return (
    <>
      <header className="sticky top-0 z-[100] w-full">
        {/* Extreme Top Left-to-Right Single-Line Announcement Ticker (Mobile, Tablet & Laptop) */}
        <div
          role="region"
          aria-label="Pilot version notice"
          className="w-full overflow-hidden bg-gradient-to-r from-[#0e1736] via-[#1b1443] to-[#0d2438] border-b border-indigo-400/35 py-1.5 shadow-[0_2px_16px_rgba(79,70,229,0.22)] relative"
        >
          <div className="w-full overflow-hidden [mask-image:linear-gradient(to_right,transparent,black_2.5%,black_97.5%,transparent)]">
            <div className="tt-marquee-track">
              <span className="inline-flex items-center gap-2 text-[11px] sm:text-xs font-semibold tracking-wide whitespace-nowrap">
                <span className="w-1.5 h-1.5 rounded-full bg-amber-400 shadow-[0_0_8px_rgba(251,191,36,0.9)] shrink-0" />
                <span className="text-amber-300 font-black">Pilot Version</span>
                <span className="text-slate-300/80" aria-hidden="true">·</span>
                {!isSessionActive ? (
                  <button
                    type="button"
                    onClick={() => handleQuickGuestClick()}
                    className="text-emerald-300 hover:text-emerald-200 font-extrabold underline decoration-emerald-400/60 underline-offset-2 cursor-pointer transition-colors"
                  >
                    Try Free Guest Access to explore
                  </button>
                ) : (
                  <span className="text-emerald-300 font-extrabold">
                    Try Free Guest Access to explore
                  </span>
                )}
              </span>
            </div>
          </div>
        </div>

        <nav className="border-b border-white/10 bg-[#070b14]/95 backdrop-blur-xl relative shadow-2xl">
        {/* Mobile Portrait & Landscape Slim 1-Row Top Bar: Logo, Guest/Profile, Language */}
        <div className="nav-mobile-only">
          <div className="px-3.5 py-2 landscape-compact-header flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={handleBrandClick}
              className="flex items-center gap-2 group shrink-0 cursor-pointer text-left focus:outline-none min-h-[40px]"
              title="Go to Tricky Toddlers Home"
            >
              <div className="w-8 h-8 bg-gradient-to-tr from-indigo-600 to-purple-500 rounded-xl flex items-center justify-center shadow-lg shadow-indigo-500/30 shrink-0">
                <Baby className="text-white w-4 h-4" />
              </div>
              <span className="notranslate font-sans font-black text-[15px] tracking-tight text-white whitespace-nowrap shrink-0" translate="no">
                Tricky Toddlers
              </span>
            </button>

            <div className="flex items-center gap-1.5 shrink-0">
              {!isSessionActive ? (
                <button
                  type="button"
                  onClick={() => handleQuickGuestClick()}
                  className="flex items-center gap-1 px-2.5 py-1.5 min-h-[38px] rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 text-slate-950 text-xs font-black shadow-sm shadow-emerald-500/20 cursor-pointer whitespace-nowrap"
                >
                  <Sparkles className="w-3.5 h-3.5 shrink-0" />
                  <span className="notranslate" translate="no">Try Free</span>
                </button>
              ) : (
                <Link
                  to="/profile"
                  onClick={() => playSound('click')}
                  className={`flex items-center gap-1.5 px-2.5 py-1.5 min-h-[38px] rounded-xl border text-xs font-bold whitespace-nowrap ${
                    needsProfileSetup
                      ? 'bg-amber-500/20 text-amber-200 border-amber-400/50'
                      : 'bg-white/8 text-white/90 border-white/15'
                  }`}
                >
                  <User className="w-3.5 h-3.5 text-indigo-300 shrink-0" />
                  <span className="notranslate max-w-[78px] truncate" translate="no">
                    {isGuestDemo ? 'Lashmi' : (profile?.parentName || profile?.firstName || 'Profile')}
                  </span>
                </Link>
              )}

              {/* Top-bar Menu Icon Trigger (always visible immediately without scrolling) */}
              <button
                type="button"
                onClick={() => {
                  playSound('click');
                  setMobileAccountOpen(false);
                  setMobileLangOpen(false);
                  setMobileNavOpen((prev) => !prev);
                }}
                aria-label="Open Parenting Menu"
                title="Menu"
                className={`w-[38px] h-[38px] rounded-xl border flex items-center justify-center cursor-pointer shrink-0 transition-all ${
                  mobileNavOpen
                    ? 'bg-indigo-500 text-white border-indigo-300 shadow-md'
                    : 'bg-white/8 hover:bg-white/15 text-white border-white/15'
                }`}
              >
                {mobileNavOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
              </button>
            </div>
          </div>
        </div>

        {/* Tablet & Laptop Header (.nav-desktop-only) */}
        <div className="nav-desktop-only max-w-7xl mx-auto px-3 sm:px-4 lg:px-8 py-2 lg:py-2.5">
          {/* =========================================================
              TABLET-ONLY SINGLE-LINE TOP BAR (768px - 1023px)
              Menu (16 Tools) next to Home · Clubbed About & Plans · Language · Clubbed Access/Account
          ========================================================== */}
          <div className="flex lg:hidden items-center justify-between gap-2 relative">
            {/* Left: Brand */}
            <button
              type="button"
              onClick={handleBrandClick}
              className="flex items-center gap-2 group shrink-0 cursor-pointer text-left focus:outline-none"
              title="Go to Tricky Toddlers Home"
            >
              <div className="w-7 h-7 bg-gradient-to-tr from-indigo-600 to-purple-500 rounded-lg flex items-center justify-center shadow-lg shadow-indigo-500/30 shrink-0">
                <Baby className="text-white w-4 h-4" />
              </div>
              <span className="notranslate font-sans font-black text-sm tracking-tight text-white whitespace-nowrap shrink-0" translate="no">
                Tricky Toddlers
              </span>
            </button>

            {/* Right: Clean Single-Row Controls (Zero wrapping, Zero truncation) */}
            <div className="flex items-center justify-end gap-1 min-[860px]:gap-1.5 shrink-0">
              {/* 1. Home */}
              <button
                type="button"
                onClick={handleBrandClick}
                className={`flex items-center gap-1 px-2 min-[860px]:px-2.5 py-1.5 rounded-xl border transition-all text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer ${
                  (location.pathname === '/' || location.pathname === '/tricky-toddlers') && (!currentTab || currentTab === 'home')
                    ? 'bg-gradient-to-r from-indigo-500/20 to-purple-500/20 text-indigo-200 border-indigo-400/40 shadow-sm'
                    : 'bg-white/5 hover:bg-white/10 border-white/10 text-white/85 hover:text-white'
                }`}
                title={t('home') || 'Home'}
              >
                <Home className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
                <span className="notranslate whitespace-nowrap" translate="no">{t('home') || 'Home'}</span>
              </button>

              {/* 2. Menu · 16 Tools (Right next to Home) */}
              <button
                ref={tabletMenuBtnRef}
                type="button"
                onClick={() => {
                  playSound('click');
                  setTabletMoreOpen(false);
                  setTabletLangOpen(false);
                  setTabletAccountOpen(false);
                  setTabletNavOpen((prev) => !prev);
                }}
                aria-expanded={tabletNavOpen}
                className={`flex items-center gap-1 px-2 min-[860px]:px-2.5 py-1.5 rounded-xl border transition-all text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer ${
                  tabletNavOpen || menuItems.some((m) => isItemActive(m)) || tabletPediatricSubItems.some((m) => isItemActive(m))
                    ? 'bg-gradient-to-r from-indigo-500/25 to-purple-500/25 text-white border-indigo-400/50 shadow-sm'
                    : 'bg-white/5 hover:bg-white/10 border-white/10 text-white/90 hover:text-white'
                }`}
                title="Explore All 16 Parenting Tools"
              >
                <Compass className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
                <span className="notranslate whitespace-nowrap" translate="no">Explore Tools</span>
                <ChevronDown className={`w-3 h-3 text-white/60 shrink-0 transition-transform duration-200 ${tabletNavOpen ? 'rotate-180' : ''}`} />
              </button>

              {/* 3. About & Plans (Clubbed Dropdown) */}
              <div className="relative" ref={tabletMoreRef}>
                <button
                  type="button"
                  onClick={() => {
                    playSound('click');
                    setTabletNavOpen(false);
                    setTabletLangOpen(false);
                    setTabletAccountOpen(false);
                    setTabletMoreOpen((prev) => !prev);
                  }}
                  aria-expanded={tabletMoreOpen}
                  className={`flex items-center gap-1 px-2 min-[860px]:px-2.5 py-1.5 rounded-xl border transition-all text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer ${
                    tabletMoreOpen || ['/plans', '/about', '/faq', '/faqs', '/contact'].includes(location.pathname)
                      ? 'bg-amber-500/20 text-amber-200 border-amber-400/45 shadow-sm'
                      : 'bg-white/5 hover:bg-white/10 border-white/10 text-white/85 hover:text-white'
                  }`}
                  title="About Me, FAQs, Contact & Membership Plans"
                >
                  <Crown className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                  <span className="notranslate whitespace-nowrap" translate="no">About &amp; Plans</span>
                  <ChevronDown className={`w-3 h-3 text-white/60 shrink-0 transition-transform duration-200 ${tabletMoreOpen ? 'rotate-180' : ''}`} />
                </button>

                <AnimatePresence>
                  {tabletMoreOpen && (
                    <motion.div
                      initial={{ opacity: 0, y: 8, scale: 0.96 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: 8, scale: 0.96 }}
                      transition={{ duration: 0.15 }}
                      className="absolute right-0 mt-2 w-68 rounded-2xl bg-[#090d1a]/98 border border-white/15 p-2 shadow-2xl z-50 backdrop-blur-2xl space-y-1"
                    >
                      <Link
                        to="/plans"
                        onClick={() => {
                          playSound('glass');
                          setTabletMoreOpen(false);
                          window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
                        }}
                        className="w-full text-left p-2 rounded-xl text-xs transition-all flex items-start gap-2.5 hover:bg-amber-500/10 text-white/95 group"
                      >
                        <div className="p-1.5 rounded-lg bg-amber-500/15 text-amber-400 mt-0.5 shrink-0">
                          <Crown className="w-3.5 h-3.5" />
                        </div>
                        <div>
                          <div className="notranslate font-bold text-amber-200 group-hover:text-amber-100" translate="no">{t('plans') || 'Plans'} &amp; Membership</div>
                          <div className="notranslate text-[10px] text-slate-400" translate="no">Monthly, Yearly &amp; Lifetime tiers</div>
                        </div>
                      </Link>

                      <Link
                        to="/about?tab=story"
                        onClick={() => {
                          playSound('glass');
                          setTabletMoreOpen(false);
                          window.scrollTo({ top: 0, behavior: 'instant' });
                        }}
                        className="w-full text-left p-2 rounded-xl text-xs transition-all flex items-start gap-2.5 hover:bg-white/5 text-white/90 hover:text-white group border-t border-white/5 pt-2"
                      >
                        <div className="p-1.5 rounded-lg bg-pink-500/10 text-pink-400 mt-0.5 shrink-0">
                          <Heart className="w-3.5 h-3.5 fill-pink-400/30" />
                        </div>
                        <div>
                          <div className="notranslate font-bold text-white group-hover:text-pink-200" translate="no">{t('myStory') || 'My Story'}</div>
                          <div className="notranslate text-[10px] text-slate-400" translate="no">{t('howIStarted') || 'How I started Tricky Toddlers'}</div>
                        </div>
                      </Link>

                      <Link
                        to="/faq"
                        onClick={() => {
                          playSound('glass');
                          setTabletMoreOpen(false);
                          window.scrollTo({ top: 0, behavior: 'instant' });
                        }}
                        className="w-full text-left p-2 rounded-xl text-xs transition-all flex items-start gap-2.5 hover:bg-white/5 text-white/90 hover:text-white group border-t border-white/5 pt-2"
                      >
                        <div className="p-1.5 rounded-lg bg-indigo-500/10 text-indigo-400 mt-0.5 shrink-0">
                          <HelpCircle className="w-3.5 h-3.5" />
                        </div>
                        <div>
                          <div className="notranslate font-bold text-white group-hover:text-indigo-200" translate="no">FAQs</div>
                          <div className="notranslate text-[10px] text-slate-400" translate="no">AI Assistant, FoodLens, NutriBand &amp; Plans</div>
                        </div>
                      </Link>

                      <Link
                        to="/contact"
                        onClick={() => {
                          playSound('glass');
                          setTabletMoreOpen(false);
                          window.scrollTo({ top: 0, behavior: 'instant' });
                        }}
                        className="w-full text-left p-2 rounded-xl text-xs transition-all flex items-start gap-2.5 hover:bg-white/5 text-white/90 hover:text-white group border-t border-white/5 pt-2"
                      >
                        <div className="p-1.5 rounded-lg bg-emerald-500/10 text-emerald-400 mt-0.5 shrink-0">
                          <MessageSquareHeart className="w-3.5 h-3.5" />
                        </div>
                        <div>
                          <div className="notranslate font-bold text-white group-hover:text-emerald-200" translate="no">{t('contactFeedback') || 'Contact & Feedback'}</div>
                          <div className="notranslate text-[10px] text-slate-400" translate="no">{t('shareStories') || 'Help me help you • Share stories'}</div>
                        </div>
                      </Link>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>

              {/* 4. Language Selector */}
              <div className="relative" ref={tabletLangRef}>
                <button
                  type="button"
                  onClick={() => {
                    playSound('click');
                    setTabletNavOpen(false);
                    setTabletMoreOpen(false);
                    setTabletAccountOpen(false);
                    setTabletLangOpen((prev) => !prev);
                  }}
                  aria-expanded={tabletLangOpen}
                  className="flex items-center gap-1 px-2 min-[860px]:px-2.5 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 transition-colors text-xs font-bold text-white/85 hover:text-white whitespace-nowrap shrink-0 cursor-pointer"
                  title="Select Language"
                >
                  <Languages className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
                  <span className="notranslate whitespace-nowrap" translate="no">
                    {SUPPORTED_LANGUAGES.find(l => l.code === language)?.localName || 'English'}
                  </span>
                  <ChevronDown className={`w-3 h-3 text-white/50 shrink-0 transition-transform ${tabletLangOpen ? 'rotate-180' : ''}`} />
                </button>

                <AnimatePresence>
                  {tabletLangOpen && (
                    <motion.div
                      initial={{ opacity: 0, y: 8, scale: 0.96 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: 8, scale: 0.96 }}
                      transition={{ duration: 0.15 }}
                      className="absolute right-0 mt-2 w-48 rounded-2xl bg-[#090d1a] border border-white/10 p-1.5 shadow-2xl z-50 backdrop-blur-2xl max-h-80 overflow-y-auto"
                    >
                      <div className="px-2.5 py-1 text-[9px] font-bold text-white/30 uppercase tracking-widest mb-1 border-b border-white/5">
                        Indian Languages
                      </div>
                      {SUPPORTED_LANGUAGES.map((lang) => (
                        <button
                          type="button"
                          key={`tablet-lang-${lang.code}`}
                          onClick={() => {
                            playSound('glass');
                            setLanguage(lang.code);
                            setTabletLangOpen(false);
                            triggerToast(`Language switched to ${lang.name} (${lang.localName}).`, 'info', 'Language Updated');
                          }}
                          className={`w-full text-left px-2.5 py-2 rounded-xl text-xs font-semibold transition-all flex justify-between items-center cursor-pointer ${
                            language === lang.code
                              ? 'bg-indigo-500 text-white shadow-lg shadow-indigo-500/20'
                              : 'text-white/60 hover:text-white hover:bg-white/5'
                          }`}
                        >
                          <span>{lang.localName}</span>
                          <span className="text-[9px] opacity-40 font-mono">{lang.name}</span>
                        </button>
                      ))}
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>

              {/* 5. Clubbed Guest / Create / Sign In (or Signed-In Account Actions) */}
              <div className="relative" ref={tabletAccountRef}>
                {isSessionActive ? (
                  <button
                    type="button"
                    onClick={() => {
                      playSound('click');
                      setTabletNavOpen(false);
                      setTabletMoreOpen(false);
                      setTabletLangOpen(false);
                      setTabletAccountOpen((prev) => !prev);
                    }}
                    aria-expanded={tabletAccountOpen}
                    className={`flex items-center gap-1 px-2 min-[860px]:px-2.5 py-1.5 rounded-xl border transition-all text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer ${
                      needsProfileSetup
                        ? 'bg-amber-500/20 text-amber-200 border-amber-400/50 animate-pulse'
                        : tabletAccountOpen || ['/profile', '/dietary-preferences', '/admin', '/admin-analytics'].includes(location.pathname)
                        ? 'bg-indigo-500/25 text-indigo-100 border-indigo-400/50'
                        : 'bg-white/8 hover:bg-white/12 text-white border-white/15'
                    }`}
                    title="Account, Profile & Dietary Preferences"
                  >
                    <User className="w-3.5 h-3.5 text-indigo-300 shrink-0" />
                    <span className="notranslate whitespace-nowrap max-w-[90px] truncate" translate="no">
                      {isGuestDemo ? 'Lashmi' : (profile?.parentName?.split(' ')[0] || profile?.firstName || 'Account')}
                    </span>
                    <ChevronDown className={`w-3 h-3 text-white/60 shrink-0 transition-transform ${tabletAccountOpen ? 'rotate-180' : ''}`} />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      playSound('click');
                      setTabletNavOpen(false);
                      setTabletMoreOpen(false);
                      setTabletLangOpen(false);
                      setTabletAccountOpen((prev) => !prev);
                    }}
                    aria-expanded={tabletAccountOpen}
                    className="flex items-center gap-1 px-2 min-[860px]:px-2.5 py-1.5 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 text-slate-950 text-xs font-black transition-all shadow-md shadow-emerald-500/20 whitespace-nowrap shrink-0 cursor-pointer"
                    title="Free Guest Access, Create Account, or Sign In"
                  >
                    <Sparkles className="w-3.5 h-3.5 text-slate-950 shrink-0" />
                    <span className="notranslate whitespace-nowrap" translate="no">Sign In / Guest</span>
                    <ChevronDown className={`w-3 h-3 text-slate-950/75 shrink-0 transition-transform ${tabletAccountOpen ? 'rotate-180' : ''}`} />
                  </button>
                )}

                <AnimatePresence>
                  {tabletAccountOpen && (
                    <motion.div
                      initial={{ opacity: 0, y: 8, scale: 0.96 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: 8, scale: 0.96 }}
                      transition={{ duration: 0.15 }}
                      className="absolute right-0 mt-2 w-64 rounded-2xl bg-[#090d1a]/98 border border-white/15 p-2 shadow-2xl z-50 backdrop-blur-2xl space-y-1.5"
                    >
                      {isSessionActive ? (
                        <>
                          <div className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400 border-b border-white/10">
                            {isGuestDemo ? 'Guest: @Lashmi · lashmi****@gmail.com' : 'Personal Account Active'}
                          </div>

                          <Link
                            to="/profile"
                            onClick={() => {
                              playSound('click');
                              setTabletAccountOpen(false);
                              window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
                            }}
                            className="w-full text-left p-2 rounded-xl text-xs transition-all flex items-center justify-between gap-2 hover:bg-white/8 text-white font-bold"
                          >
                            <span className="flex items-center gap-2">
                              <User className="w-3.5 h-3.5 text-indigo-300 shrink-0" />
                              <span>{t('profileSettings') || 'Profile Settings'}</span>
                            </span>
                            {needsProfileSetup && (
                              <span className="px-1.5 py-0.5 rounded-full text-[9px] font-black uppercase bg-amber-400 text-slate-950">
                                Setup
                              </span>
                            )}
                          </Link>

                          <Link
                            to="/dietary-preferences"
                            onClick={() => {
                              playSound('glass');
                              setTabletAccountOpen(false);
                              window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
                            }}
                            className="w-full text-left p-2 rounded-xl text-xs transition-all flex items-center gap-2 hover:bg-orange-500/10 text-orange-200 font-bold"
                          >
                            <Utensils className="w-3.5 h-3.5 text-orange-400 shrink-0" />
                            <span>{t('dietaryPreferences') || 'Dietary Preferences'}</span>
                          </Link>

                          <Link
                            to="/admin"
                            onClick={() => {
                              playSound('glass');
                              setTabletAccountOpen(false);
                              window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
                            }}
                            className={`w-full text-left p-2 rounded-xl text-xs transition-all flex items-center gap-2 font-bold ${
                              user?.email === 'rlashmi086@gmail.com' || user?.email === 'admin@securepass.internal'
                                ? 'hover:bg-cyan-500/15 text-cyan-200'
                                : 'hover:bg-white/8 text-slate-300'
                            }`}
                          >
                            <BarChart3 className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                            <span>
                              {user?.email === 'rlashmi086@gmail.com' || user?.email === 'admin@securepass.internal'
                                ? 'Admin Analytics'
                                : 'Admin Portal'}
                            </span>
                          </Link>

                          <button
                            type="button"
                            onClick={() => {
                              setTabletAccountOpen(false);
                              handleLogout();
                            }}
                            className="w-full text-left p-2 rounded-xl text-xs transition-all flex items-center gap-2 hover:bg-red-500/15 text-red-300 font-bold border-t border-white/10 pt-2.5 cursor-pointer"
                          >
                            <LogOut className="w-3.5 h-3.5 shrink-0" />
                            <span>{t('logout') || 'Sign Out'}</span>
                          </button>
                        </>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              setTabletAccountOpen(false);
                              handleQuickGuestClick();
                            }}
                            className="w-full text-left p-2.5 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 text-slate-950 transition-all flex items-start gap-2.5 cursor-pointer shadow-md"
                          >
                            <Sparkles className="w-4 h-4 text-slate-950 mt-0.5 shrink-0" />
                            <div>
                              <div className="text-xs font-black">Free Guest Access</div>
                              <div className="text-[10px] font-semibold text-slate-900/80">Try all 16 tools free, no login</div>
                            </div>
                          </button>

                          <Link
                            to="/register"
                            onClick={() => {
                              playSound('glass');
                              setTabletAccountOpen(false);
                            }}
                            className="w-full text-left p-2.5 rounded-xl bg-indigo-600/25 hover:bg-indigo-600/40 border border-indigo-400/35 text-white transition-all flex items-start gap-2.5"
                          >
                            <UserPlus className="w-4 h-4 text-indigo-300 mt-0.5 shrink-0" />
                            <div>
                              <div className="text-xs font-black">Create Account</div>
                              <div className="text-[10px] text-slate-300">Save child profile &amp; health history</div>
                            </div>
                          </Link>

                          <Link
                            to="/login"
                            onClick={() => {
                              playSound('click');
                              setTabletAccountOpen(false);
                            }}
                            className="w-full text-left p-2.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/15 text-white transition-all flex items-start gap-2.5"
                          >
                            <LogIn className="w-4 h-4 text-indigo-300 mt-0.5 shrink-0" />
                            <div>
                              <div className="text-xs font-bold">Sign In</div>
                              <div className="text-[10px] text-slate-400">Access your existing account</div>
                            </div>
                          </Link>

                          <Link
                            to="/admin"
                            onClick={() => {
                              playSound('click');
                              setTabletAccountOpen(false);
                              window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
                            }}
                            className="w-full text-left p-2 rounded-xl bg-white/5 hover:bg-cyan-500/15 border border-white/10 text-cyan-200 transition-all flex items-center gap-2 text-xs font-bold"
                          >
                            <BarChart3 className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                            <span>Admin Portal</span>
                          </Link>
                        </>
                      )}
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            </div>

            {/* Tablet Full-Width Menu Dropdown Panel (All 16 Tools + Toddler Tales, Zero Truncation) */}
            <AnimatePresence>
              {tabletNavOpen && (
                <motion.div
                  ref={tabletMenuPanelRef}
                  initial={{ opacity: 0, y: 8, scale: 0.98 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: 8, scale: 0.98 }}
                  transition={{ duration: 0.15 }}
                  className="absolute left-0 right-0 top-full mt-2.5 rounded-2xl bg-[#091022]/98 border border-white/15 p-3.5 shadow-2xl z-50 backdrop-blur-2xl space-y-3 max-h-[78dvh] overflow-y-auto"
                >
                  <div className="flex items-center justify-between gap-2 pb-2 border-b border-white/10">
                    <div className="flex items-center gap-2">
                      <Compass className="w-4 h-4 text-indigo-400 shrink-0" />
                      <span className="text-xs font-black uppercase tracking-wider text-white">
                        Explore All 16 Parenting Tools
                      </span>
                    </div>
                    <span className="text-[11px] text-slate-400 font-semibold">
                      Tap any tool to open
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    {[...menuItems, ...tabletPediatricSubItems].map((item) => {
                      const active = isItemActive(item);
                      const Icon = item.icon;
                      return (
                        <button
                          key={`tablet-menu-${item.id}`}
                          type="button"
                          onClick={() => {
                            setTabletNavOpen(false);
                            handleMenuClick(item);
                          }}
                          className={`flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-xs font-bold transition-all cursor-pointer text-left ${
                            active
                              ? 'bg-gradient-to-r from-indigo-500 via-purple-600 to-indigo-600 text-white shadow-md border border-indigo-300/50'
                              : 'bg-white/[0.05] hover:bg-white/[0.12] text-white/90 hover:text-white border border-white/10'
                          }`}
                        >
                          <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-white' : item.iconColor}`} />
                          <span className="notranslate whitespace-nowrap" translate="no">{item.label}</span>
                          {item.badge && (
                            <span className={`ml-auto px-1.5 py-0.5 rounded-full text-[8.5px] font-black uppercase tracking-wider shrink-0 ${item.badgeClass}`}>
                              {item.badge}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {/* =========================================================
              LAPTOP / DESKTOP HEADER (>= 1024px) — UNCHANGED
          ========================================================== */}
          <div className="hidden lg:flex flex-wrap justify-between items-center gap-2">
            
            {/* Left: Brand - Takes to Home Page */}
            <div className="flex items-center gap-1.5 sm:gap-3 min-w-0 shrink-0">
              <button 
                type="button"
                onClick={handleBrandClick}
                className="flex items-center gap-1.5 sm:gap-2.5 group shrink-0 cursor-pointer text-left focus:outline-none"
                title="Go to Tricky Toddlers Home"
              >
                <div className="w-8 h-8 sm:w-9 sm:h-9 bg-gradient-to-tr from-indigo-600 to-purple-500 rounded-xl flex items-center justify-center group-hover:scale-105 transition-transform shadow-lg shadow-indigo-500/30 shrink-0">
                  <Baby className="text-white w-4 h-4 sm:w-5 sm:h-5" />
                </div>
                <span className="notranslate font-sans font-black text-sm sm:text-lg lg:text-xl tracking-tight text-white group-hover:text-indigo-200 transition-colors whitespace-nowrap shrink-0" translate="no">
                  Tricky Toddlers
                </span>
              </button>
            </div>

            {/* Right: Top Nav Items (Both Desktop & Mobile) */}
            <div className="flex flex-wrap items-center justify-end gap-1.5 sm:gap-2">
              {/* 1. Home Button (Always visible on Landing Page & Logged-In/Guest) */}
              <button
                type="button"
                id="nav-topbar-home-btn"
                onClick={handleBrandClick}
                className={`flex items-center gap-1 sm:gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-xl border transition-all text-xs font-bold cursor-pointer ${
                  (location.pathname === '/' || location.pathname === '/tricky-toddlers') && (!currentTab || currentTab === 'home')
                    ? 'bg-gradient-to-r from-indigo-500/20 to-purple-500/20 text-indigo-200 border-indigo-400/40 shadow-sm shadow-indigo-500/10'
                    : 'bg-white/5 hover:bg-white/10 border-white/10 text-white/80 hover:text-white'
                }`}
                title={t('home') || 'Home'}
              >
                <Home className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
                <span className="notranslate" translate="no">{t('home') || 'Home'}</span>
              </button>

              {/* 2. About Me Dropdown (Always visible on Landing Page & Logged-In/Guest on both Mobile & Desktop) */}
              <div className="relative" ref={aboutDropdownRef}>
                <button
                  type="button"
                  id="nav-about-btn"
                  onClick={() => {
                    playSound('click');
                    setAboutDropdownOpen(!aboutDropdownOpen);
                  }}
                  className={`flex items-center gap-1 sm:gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-xl border transition-all text-xs font-bold cursor-pointer ${
                    location.pathname === '/about' || location.pathname === '/contact' || location.pathname === '/faq' || location.pathname === '/faqs'
                      ? 'bg-gradient-to-r from-pink-500/20 to-indigo-500/20 text-pink-200 border-pink-400/40 shadow-sm shadow-pink-500/10'
                      : 'bg-white/5 hover:bg-white/10 border-white/10 text-white/80 hover:text-white'
                  }`}
                  title={t('aboutMe') || 'About Me'}
                >
                  <span className="notranslate" translate="no">{t('aboutMe') || 'About Me'}</span>
                  <ChevronDown className={`w-3 h-3 text-white/50 transition-transform ${aboutDropdownOpen ? 'rotate-180' : ''}`} />
                </button>

                <AnimatePresence>
                  {aboutDropdownOpen && (
                    <>
                      <div 
                        className="fixed inset-0 z-40" 
                        onClick={() => setAboutDropdownOpen(false)} 
                      />
                      <motion.div
                        initial={{ opacity: 0, y: 10, scale: 0.95 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        exit={{ opacity: 0, y: 10, scale: 0.95 }}
                        className="absolute right-0 mt-2 w-64 sm:w-68 rounded-2xl bg-[#090d1a]/95 border border-white/15 p-2 shadow-2xl z-50 backdrop-blur-2xl"
                      >
                        {/* My Story */}
                        <Link
                          to="/about?tab=story"
                          onClick={() => {
                            playSound('glass');
                            setAboutDropdownOpen(false);
                            window.scrollTo({ top: 0, behavior: 'instant' });
                          }}
                          className="w-full text-left p-2 rounded-xl text-xs transition-all flex items-start gap-2.5 hover:bg-white/5 text-white/90 hover:text-white group"
                        >
                          <div className="p-1.5 rounded-lg bg-pink-500/10 text-pink-400 mt-0.5 group-hover:bg-pink-500/20 shrink-0">
                            <Heart className="w-3.5 h-3.5 fill-pink-400/30" />
                          </div>
                          <div>
                            <div className="notranslate font-bold text-white group-hover:text-pink-200 transition-colors" translate="no">{t('myStory') || 'My Story'}</div>
                            <div className="notranslate text-[10px] text-slate-400" translate="no">{t('howIStarted') || 'How I started Tricky Toddlers'}</div>
                          </div>
                        </Link>

                        {/* FAQs (Categorized FAQ Page) */}
                        <Link
                          to="/faq"
                          onClick={() => {
                            playSound('glass');
                            setAboutDropdownOpen(false);
                            window.scrollTo({ top: 0, behavior: 'instant' });
                          }}
                          className="w-full text-left p-2 rounded-xl text-xs transition-all flex items-start gap-2.5 hover:bg-white/5 text-white/90 hover:text-white group border-t border-white/5 mt-1 pt-2"
                        >
                          <div className="p-1.5 rounded-lg bg-indigo-500/10 text-indigo-400 mt-0.5 group-hover:bg-indigo-500/20 shrink-0">
                            <HelpCircle className="w-3.5 h-3.5" />
                          </div>
                          <div>
                            <div className="notranslate font-bold text-white group-hover:text-indigo-200 transition-colors" translate="no">FAQs</div>
                            <div className="notranslate text-[10px] text-slate-400" translate="no">AI Assistant, FoodLens, NutriBand &amp; Plans</div>
                          </div>
                        </Link>

                        {/* Contact & Feedback */}
                        <Link
                          to="/contact"
                          onClick={() => {
                            playSound('glass');
                            setAboutDropdownOpen(false);
                            window.scrollTo({ top: 0, behavior: 'instant' });
                          }}
                          className="w-full text-left p-2 rounded-xl text-xs transition-all flex items-start gap-2.5 hover:bg-white/5 text-white/90 hover:text-white group border-t border-white/5 mt-1 pt-2"
                        >
                          <div className="p-1.5 rounded-lg bg-emerald-500/10 text-emerald-400 mt-0.5 group-hover:bg-emerald-500/20 shrink-0">
                            <MessageSquareHeart className="w-3.5 h-3.5" />
                          </div>
                          <div>
                            <div className="notranslate font-bold text-white group-hover:text-emerald-200 transition-colors" translate="no">{t('contactFeedback') || 'Contact & Feedback'}</div>
                            <div className="notranslate text-[10px] text-slate-400" translate="no">{t('shareStories') || 'Help me help you • Share stories'}</div>
                          </div>
                        </Link>
                      </motion.div>
                    </>
                  )}
                </AnimatePresence>
              </div>

              {/* 3. Plans (Always visible on Landing Page & Logged-In/Guest on both Mobile & Desktop) */}
              <Link 
                to="/plans" 
                onClick={() => {
                  playSound('glass');
                  window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
                }}
                className={`flex items-center gap-1 sm:gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-xl border transition-all text-xs font-bold ${
                  location.pathname === '/plans'
                    ? 'bg-amber-500/20 text-amber-200 border-amber-400/40 shadow-sm shadow-amber-500/10'
                    : 'bg-amber-500/10 hover:bg-amber-500/20 text-amber-300 border-amber-400/30'
                }`}
                title="Plans & Premium Membership"
              >
                <Crown className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                <span className="notranslate" translate="no">{t('plans') || 'Plans'}</span>
              </Link>

              {/* 4. Language Selector Dropdown (Always visible next to Plans on Homepage, Guest & Signed-In) */}
              <div className="relative" ref={langDropdownRef}>
                <button
                  type="button"
                  onClick={() => {
                    playSound('click');
                    setLangDropdownOpen(!langDropdownOpen);
                  }}
                  className="flex items-center gap-1 sm:gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 transition-colors text-xs font-bold text-white/80 hover:text-white cursor-pointer"
                  title="Select Language"
                >
                  <Languages className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
                  <span className="notranslate" translate="no">
                    {SUPPORTED_LANGUAGES.find(l => l.code === language)?.localName || 'English'}
                  </span>
                  <ChevronDown className={`w-3 h-3 text-white/50 transition-transform ${langDropdownOpen ? 'rotate-180' : ''}`} />
                </button>

                <AnimatePresence>
                  {langDropdownOpen && (
                    <>
                      <div 
                        className="fixed inset-0 z-40" 
                        onClick={() => setLangDropdownOpen(false)} 
                      />
                      <motion.div
                        initial={{ opacity: 0, y: 10, scale: 0.95 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        exit={{ opacity: 0, y: 10, scale: 0.95 }}
                        className="absolute right-0 mt-2 w-48 rounded-2xl bg-[#090d1a] border border-white/10 p-1.5 shadow-2xl z-50 backdrop-blur-2xl max-h-80 overflow-y-auto"
                      >
                        <div className="px-2.5 py-1 text-[9px] font-bold text-white/30 uppercase tracking-widest mb-1 border-b border-white/5">
                          Indian Languages
                        </div>
                        {SUPPORTED_LANGUAGES.map((lang) => (
                          <button
                            type="button"
                            key={lang.code}
                            onClick={() => {
                              playSound('glass');
                              setLanguage(lang.code);
                              setLangDropdownOpen(false);
                              triggerToast(`Language switched to ${lang.name} (${lang.localName}).`, 'info', 'Language Updated');
                            }}
                            className={`w-full text-left px-2.5 py-2 rounded-xl text-xs font-semibold transition-all flex justify-between items-center ${
                              language === lang.code
                                ? 'bg-indigo-500 text-white shadow-lg shadow-indigo-500/20'
                                : 'text-white/60 hover:text-white hover:bg-white/5'
                            }`}
                          >
                            <span>{lang.localName}</span>
                            <span className="text-[9px] opacity-40 font-mono">{lang.name}</span>
                          </button>
                        ))}
                      </motion.div>
                    </>
                  )}
                </AnimatePresence>
              </div>

              {isSessionActive ? (
                <>
                  {/* 5. Dietary Preferences (Visible once Guest or Create Account is clicked) */}
                  <Link 
                    to="/dietary-preferences" 
                    onClick={() => {
                      playSound('glass');
                      window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
                    }}
                    className={`flex items-center gap-1 sm:gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-xl border transition-all text-xs font-bold ${
                      location.pathname === '/dietary-preferences' || location.pathname.includes('baby-health')
                        ? 'bg-orange-500/20 text-orange-200 border-orange-400/45 shadow-sm shadow-orange-500/10'
                        : 'bg-orange-500/10 hover:bg-orange-500/20 text-orange-200 border-orange-400/35'
                    }`}
                    title="Dietary Preferences & Child Health"
                  >
                    <Utensils className="w-3.5 h-3.5 text-orange-400 shrink-0" />
                    <span className="notranslate" translate="no">{t('dietaryPreferences') || 'Dietary Preferences'}</span>
                  </Link>

                  {/* 6. Profile Settings (Visible once Guest or Create Account is clicked) */}
                  <Link 
                    to="/profile" 
                    onClick={() => {
                      playSound('click');
                      window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
                    }}
                    className={`flex items-center gap-1 sm:gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-xl transition-colors text-xs font-bold relative ${
                      location.pathname === '/profile'
                        ? 'bg-indigo-500/20 text-indigo-200 border border-indigo-400/40'
                        : needsProfileSetup
                        ? 'bg-amber-500/20 text-amber-200 border border-amber-400/50 shadow-sm animate-pulse'
                        : 'bg-white/5 hover:bg-white/10 text-white/80 hover:text-white border border-white/10'
                    }`}
                  >
                    <User className="w-3.5 h-3.5 text-indigo-300 shrink-0" />
                    <span className="notranslate" translate="no">{t('profileSettings') || 'Profile Settings'}</span>
                    {needsProfileSetup && (
                      <span className="inline-block px-1.5 py-0.5 rounded-full text-[9px] font-black uppercase tracking-wider bg-amber-400 text-slate-950">
                        Setup Required
                      </span>
                    )}
                  </Link>

                  {/* Admin Analytics Button (Strictly visible only to authenticated Admin) */}
                  {(user?.email === 'rlashmi086@gmail.com' || user?.email === 'admin@securepass.internal') && (
                    <Link
                      to="/admin"
                      onClick={() => {
                        playSound('glass');
                        window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
                      }}
                      className={`flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-xl border transition-all text-xs font-black ${
                        location.pathname === '/admin' || location.pathname === '/admin-analytics'
                          ? 'bg-cyan-500/25 text-cyan-200 border-cyan-400/50 shadow-sm shadow-cyan-500/20'
                          : 'bg-cyan-500/10 hover:bg-cyan-500/20 text-cyan-300 border-cyan-400/30'
                      }`}
                      title="Private Admin Analytics Dashboard"
                    >
                      <BarChart3 className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                      <span className="notranslate" translate="no">Admin Analytics</span>
                    </Link>
                  )}

                  {/* 7. Sign Out (Visible once Guest or Create Account is clicked) */}
                  <button
                    type="button"
                    onClick={handleLogout}
                    className="flex items-center gap-1 px-2.5 sm:px-3 py-1.5 rounded-xl hover:bg-red-500/15 text-red-400 hover:text-red-300 transition-colors text-xs font-bold border border-red-500/20 bg-red-500/5 cursor-pointer"
                    title="Sign Out"
                  >
                    <LogOut className="w-3.5 h-3.5 shrink-0" />
                    <span className="notranslate" translate="no">{t('logout') || 'Sign Out'}</span>
                  </button>
                </>
              ) : (
                <>
                  {/* Try Free (Guest Access) */}
                  <button
                    type="button"
                    onClick={() => handleQuickGuestClick()}
                    className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 text-slate-950 text-xs font-black transition-all shadow-md shadow-emerald-500/20 cursor-pointer"
                    title="Try Free (Free Guest Access)"
                  >
                    <Sparkles className="w-3.5 h-3.5 text-slate-950 shrink-0" />
                    <span className="notranslate" translate="no">Try Free</span>
                  </button>

                  {/* Create Account */}
                  <Link
                    to="/register"
                    onClick={() => playSound('glass')}
                    className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-xl bg-gradient-to-r from-indigo-500 via-purple-500 to-indigo-600 hover:from-indigo-400 hover:to-purple-500 text-white text-xs font-black transition-all shadow-md shadow-indigo-500/20"
                  >
                    <UserPlus className="w-3.5 h-3.5 text-white shrink-0" />
                    <span className="notranslate" translate="no">Create Account</span>
                  </Link>

                  {/* Sign In */}
                  <Link
                    to="/login"
                    onClick={() => playSound('click')}
                    className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/15 border border-white/20 text-white text-xs font-bold transition-all"
                  >
                    <LogIn className="w-3.5 h-3.5 text-indigo-300 shrink-0" />
                    <span className="notranslate" translate="no">Sign In</span>
                  </Link>
                </>
              )}
            </div>
          </div>
        </div>
      </nav>
      </header>

      {/* Mandatory Profile Setup Notice if user attempts to leave profile before saving */}
      {setupNotice && (
        <div className="relative z-40 bg-gradient-to-r from-amber-600 via-orange-600 to-amber-600 text-white text-xs sm:text-sm font-bold text-center py-2.5 px-4 shadow-xl border-b border-amber-300/40 flex items-center justify-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0 animate-bounce" />
          <span>One-Time Mandatory Setup: Please complete and save your Profile Settings first! All tabs and features will be unlocked immediately after saving.</span>
        </div>
      )}

    {/* =========================================================
        TOP NAVIGATION MENU: ALL 14 FEATURES VISIBLE ALL THE TIME
        (Desktop >= 768px untouched; Mobile < 768px consolidated into grouped dropdowns)
    ========================================================== */}
      <>
        {/* Laptop/Desktop Full 14-Feature Grid (>= 1024px) — Tablet uses single-row Menu next to Home above */}
        <div className="hidden lg:block relative z-30 border-b border-white/10 bg-[#060a16]/95 backdrop-blur-2xl px-2 sm:px-4 lg:px-6 py-2.5 sm:py-3 shadow-md">
          {/* Laptop/Desktop Full Grid (>= 1024px) */}
          <div className="grid w-full max-w-[1720px] mx-auto lg:grid-cols-4 xl:grid-cols-7 gap-1.5 xl:gap-2">
            {menuItems.map((item) => {
              const active = isItemActive(item);
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  id={`top-menu-${item.id}`}
                  onClick={() => handleMenuClick(item)}
                  className={`flex items-center justify-center gap-1.5 xl:gap-2 px-2 xl:px-2.5 py-2.5 sm:py-3 rounded-xl text-xs xl:text-[13px] font-bold transition-all cursor-pointer relative whitespace-nowrap min-w-0 ${
                    active
                      ? 'bg-gradient-to-r from-indigo-500 via-purple-600 to-indigo-600 text-white shadow-lg shadow-indigo-500/30 border border-indigo-300/50 scale-[1.01]'
                      : 'bg-white/5 hover:bg-white/12 text-white/80 hover:text-white border border-white/10 hover:border-white/20'
                  }`}
                >
                  <Icon className={`w-3.5 h-3.5 xl:w-4 xl:h-4 shrink-0 ${active ? 'text-white' : item.iconColor}`} />
                  <span className="notranslate whitespace-nowrap shrink-0" translate="no">{item.label}</span>
                  {item.badge && (
                    <span className={`px-1.5 py-0.5 rounded-full text-[8px] xl:text-[8.5px] font-black uppercase tracking-wider shrink-0 ${item.badgeClass}`}>
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* =========================================================
            FLOATING MOBILE BOTTOM BAR (CENTER ALIGNED): HOME · MENU · ACCOUNT (ICONS ONLY)
            Mobile Portrait & Landscape Only — Crisp App Icons Like Native Mobile Apps
        ========================================================== */}
        {typeof document !== 'undefined' &&
          createPortal(
            <div className="nav-mobile-only fixed inset-x-0 bottom-safe-dock z-[95] pointer-events-none flex justify-center px-3">
              <div className="pointer-events-auto rounded-2xl bg-[#091022]/95 backdrop-blur-2xl border border-white/15 shadow-[0_14px_40px_rgba(0,0,0,0.85)] p-1.5 inline-grid grid-cols-3 items-center gap-2">
                {/* 1. Home Icon */}
                <button
                  type="button"
                  onClick={() => {
                    setMobileNavOpen(false);
                    setMobileAccountOpen(false);
                    setMobileLangOpen(false);
                    handleBrandClick();
                  }}
                  aria-label={t('home') || 'Home'}
                  title={t('home') || 'Home'}
                  className={`flex items-center justify-center w-14 h-11 rounded-xl transition-all cursor-pointer ${
                    !mobileNavOpen && !mobileAccountOpen && (currentPath === '/' || currentPath === '/tricky-toddlers') && (!currentTab || currentTab === 'home')
                      ? 'bg-gradient-to-r from-indigo-500 to-purple-600 text-white shadow-md shadow-indigo-500/30'
                      : 'text-slate-200 hover:text-white hover:bg-white/10'
                  }`}
                >
                  <Home className="w-5 h-5" />
                </button>

                {/* 2. Menu Icon (Parenting Tabs Only) */}
                <button
                  type="button"
                  onClick={() => {
                    playSound('click');
                    setMobileAccountOpen(false);
                    setMobileLangOpen(false);
                    setMobileNavOpen((prev) => !prev);
                  }}
                  aria-label="Menu"
                  title="Parenting Menu"
                  className={`flex items-center justify-center w-14 h-11 rounded-xl transition-all cursor-pointer ${
                    mobileNavOpen || (!mobileAccountOpen && menuItems.some((m) => isItemActive(m)))
                      ? 'bg-gradient-to-r from-indigo-500 to-purple-600 text-white shadow-md shadow-indigo-500/30'
                      : 'bg-white/8 text-white hover:bg-white/15'
                  }`}
                >
                  {mobileNavOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
                </button>

                {/* 3. Account Icon (Profile, Dietary, Plans, FAQs, Story, Contact, Sign Out) */}
                <button
                  type="button"
                  onClick={() => {
                    playSound('click');
                    setMobileNavOpen(false);
                    setMobileLangOpen(false);
                    setMobileAccountOpen((prev) => !prev);
                  }}
                  aria-label="Account"
                  title="Account & More"
                  className={`flex items-center justify-center w-14 h-11 rounded-xl transition-all cursor-pointer relative ${
                    mobileAccountOpen || ['/profile', '/dietary-preferences', '/plans', '/about', '/faq', '/faqs', '/contact', '/login', '/register', '/admin'].includes(currentPath)
                      ? 'bg-gradient-to-r from-indigo-500 to-purple-600 text-white shadow-md shadow-indigo-500/30'
                      : 'bg-white/8 text-white hover:bg-white/15'
                  }`}
                >
                  {mobileAccountOpen ? <X className="w-5 h-5" /> : <User className="w-5 h-5" />}
                </button>
              </div>
            </div>,
            document.body
          )}

        {/* =========================================================
            CENTERED FLOATING MENU SHEET (ONLY 14 PARENTING TABS — NO ICONS)
            Mobile Portrait & Landscape Only
        ========================================================== */}
        {typeof document !== 'undefined' &&
          mobileNavOpen &&
          createPortal(
            <div
              onClick={() => setMobileNavOpen(false)}
              className="nav-mobile-only fixed inset-0 z-[150] flex items-center justify-center bg-black/80 backdrop-blur-sm p-3 sm:p-4"
            >
              <div
                onClick={(e) => e.stopPropagation()}
                className="w-full max-w-xl max-h-[84dvh] flex flex-col rounded-3xl bg-[#091022] border border-white/15 shadow-2xl overflow-hidden mx-auto"
              >
                    <div className="px-4 py-3.5 border-b border-white/10 flex items-center justify-between gap-3 shrink-0">
                      <div className="w-[64px] shrink-0" />
                      <div className="min-w-0 text-center flex-1">
                        <h3 className="text-base sm:text-lg font-black text-white leading-tight">Parenting Menu</h3>
                        <p className="text-xs text-slate-400">Choose any parenting tab</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setMobileNavOpen(false)}
                        className="min-h-[40px] min-w-[64px] px-3 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-bold text-white flex items-center justify-center cursor-pointer shrink-0"
                      >
                        Close
                      </button>
                    </div>

                    <div className="flex-1 overflow-y-auto overflow-x-hidden p-4 pb-safe space-y-3">
                      <button
                        type="button"
                        onClick={() => {
                          playSound('click');
                          setMobileNavOpen(false);
                          setMobileLangOpen(true);
                        }}
                        className="w-full flex items-center justify-between gap-2 px-3.5 py-3 min-h-[48px] rounded-2xl bg-indigo-500/12 hover:bg-indigo-500/20 border border-indigo-400/30 text-white transition-all cursor-pointer"
                      >
                        <span className="flex items-center gap-2 text-xs font-bold text-indigo-200">
                          <Languages className="w-4 h-4 text-indigo-400 shrink-0" />
                          <span>Language</span>
                        </span>
                        <span className="flex items-center gap-1.5 text-xs font-black text-white">
                          <span className="notranslate" translate="no">
                            {SUPPORTED_LANGUAGES.find((l) => l.code === language)?.localName || 'English'}
                          </span>
                          <ChevronDown className="w-3.5 h-3.5 text-white/60 -rotate-90 shrink-0" />
                        </span>
                      </button>

                      <div className="grid grid-cols-2 landscape-grid-3 gap-2.5">
                        {menuItems.map((item) => {
                          const active = isItemActive(item);
                          return (
                            <button
                              key={`menu-tab-${item.id}`}
                              type="button"
                              onClick={() => {
                                handleMenuClick(item);
                                setMobileNavOpen(false);
                              }}
                              className={`flex flex-col items-center justify-center gap-1 px-3 py-3.5 min-h-[54px] rounded-2xl border text-center transition-all cursor-pointer ${
                                active
                                  ? 'bg-gradient-to-br from-indigo-600/45 to-purple-600/40 border-indigo-400/75 text-white shadow-md'
                                  : 'bg-white/[0.04] hover:bg-white/[0.09] border-white/10 text-white/95'
                              }`}
                            >
                              <span className="notranslate text-[13px] font-bold leading-snug text-white" translate="no">
                                {item.label}
                              </span>
                              {active ? (
                                <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-300">
                                  Active
                                </span>
                              ) : item.badge ? (
                                <span className="text-[10px] font-bold uppercase tracking-wider text-amber-300">
                                  {item.badge}
                                </span>
                              ) : null}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                </div>,
            document.body
          )}

        {/* =========================================================
            CENTERED FLOATING ACCOUNT SHEET (ALL OTHER BUTTONS IN PRIORITY ORDER — NO ICONS)
            Mobile Portrait & Landscape Only
        ========================================================== */}
        {typeof document !== 'undefined' &&
          mobileAccountOpen &&
          createPortal(
            <div
              onClick={() => setMobileAccountOpen(false)}
              className="nav-mobile-only fixed inset-0 z-[150] flex items-center justify-center bg-black/80 backdrop-blur-sm p-3 sm:p-4"
            >
              <div
                onClick={(e) => e.stopPropagation()}
                className="w-full max-w-lg max-h-[84dvh] flex flex-col rounded-3xl bg-[#091022] border border-white/15 shadow-2xl overflow-hidden mx-auto"
              >
                    <div className="px-4 py-3.5 border-b border-white/10 flex items-center justify-between gap-3 shrink-0">
                      <div className="w-[64px] shrink-0" />
                      <div className="min-w-0 text-center flex-1">
                        <h3 className="text-base sm:text-lg font-black text-white leading-tight">Account &amp; More</h3>
                        <p className="text-xs text-slate-400">
                          {isSessionActive
                            ? isGuestDemo
                              ? 'Guest: @Lashmi · lashmi****@gmail.com'
                              : 'Personal Account Active'
                            : 'Sign in or explore site pages'}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setMobileAccountOpen(false)}
                        className="min-h-[40px] min-w-[64px] px-3 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-bold text-white flex items-center justify-center cursor-pointer shrink-0"
                      >
                        Close
                      </button>
                    </div>

                    <div className="flex-1 overflow-y-auto overflow-x-hidden p-4 pb-safe">
                      {isSessionActive ? (
                        <div className="grid grid-cols-1 landscape-grid-2 gap-2.5">
                          {/* 1. Profile Settings */}
                          <Link
                            to="/profile"
                            onClick={() => {
                              playSound('click');
                              setMobileAccountOpen(false);
                            }}
                            className={`flex flex-col items-center justify-center px-4 py-3.5 min-h-[50px] rounded-2xl border text-center transition-all ${
                              currentPath === '/profile'
                                ? 'bg-indigo-500/25 border-indigo-400/70 text-white'
                                : needsProfileSetup
                                ? 'bg-amber-500/20 border-amber-400/50 text-amber-100'
                                : 'bg-white/[0.05] hover:bg-white/[0.1] border-white/10 text-white'
                            }`}
                          >
                            <span className="text-sm font-bold">{t('profileSettings') || 'Profile Settings'}</span>
                            {needsProfileSetup && (
                              <span className="text-[10px] font-bold uppercase tracking-wider text-amber-300 mt-0.5">
                                Setup Required
                              </span>
                            )}
                          </Link>

                          {/* 2. Dietary Preferences */}
                          <Link
                            to="/dietary-preferences"
                            onClick={() => {
                              playSound('glass');
                              setMobileAccountOpen(false);
                            }}
                            className={`flex items-center justify-center px-4 py-3.5 min-h-[50px] rounded-2xl border text-sm font-bold text-center transition-all ${
                              currentPath === '/dietary-preferences'
                                ? 'bg-orange-500/25 border-orange-400/60 text-orange-100'
                                : 'bg-white/[0.05] hover:bg-white/[0.1] border-white/10 text-white'
                            }`}
                          >
                            {t('dietaryPreferences') || 'Dietary Preferences'}
                          </Link>

                          {/* 3. Plans & Membership */}
                          <Link
                            to="/plans"
                            onClick={() => {
                              playSound('glass');
                              setMobileAccountOpen(false);
                            }}
                            className={`flex items-center justify-center px-4 py-3.5 min-h-[50px] rounded-2xl border text-sm font-bold text-center transition-all ${
                              currentPath === '/plans'
                                ? 'bg-amber-500/25 border-amber-400/60 text-amber-100'
                                : 'bg-white/[0.05] hover:bg-white/[0.1] border-white/10 text-white'
                            }`}
                          >
                            {t('plans') || 'Plans'}
                          </Link>

                          {/* 4. FAQs */}
                          <Link
                            to="/faq"
                            onClick={() => {
                              playSound('glass');
                              setMobileAccountOpen(false);
                            }}
                            className={`flex items-center justify-center px-4 py-3.5 min-h-[50px] rounded-2xl border text-sm font-bold text-center transition-all ${
                              currentPath === '/faq' || currentPath === '/faqs'
                                ? 'bg-indigo-500/25 border-indigo-400/60 text-white'
                                : 'bg-white/[0.05] hover:bg-white/[0.1] border-white/10 text-white'
                            }`}
                          >
                            FAQs
                          </Link>

                          {/* 5. My Story */}
                          <Link
                            to="/about?tab=story"
                            onClick={() => {
                              playSound('glass');
                              setMobileAccountOpen(false);
                            }}
                            className={`flex items-center justify-center px-4 py-3.5 min-h-[50px] rounded-2xl border text-sm font-bold text-center transition-all ${
                              currentPath === '/about'
                                ? 'bg-pink-500/20 border-pink-400/50 text-pink-100'
                                : 'bg-white/[0.05] hover:bg-white/[0.1] border-white/10 text-white'
                            }`}
                          >
                            {t('myStory') || 'My Story'}
                          </Link>

                          {/* 6. Contact & Feedback */}
                          <Link
                            to="/contact"
                            onClick={() => {
                              playSound('glass');
                              setMobileAccountOpen(false);
                            }}
                            className={`flex items-center justify-center px-4 py-3.5 min-h-[50px] rounded-2xl border text-sm font-bold text-center transition-all ${
                              currentPath === '/contact'
                                ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-100'
                                : 'bg-white/[0.05] hover:bg-white/[0.1] border-white/10 text-white'
                            }`}
                          >
                            {t('contactFeedback') || 'Contact & Feedback'}
                          </Link>

                          {/* 7. Admin Portal / Analytics */}
                          <Link
                            to="/admin"
                            onClick={() => {
                              playSound('glass');
                              setMobileAccountOpen(false);
                            }}
                            className="flex items-center justify-center px-4 py-3.5 min-h-[50px] rounded-2xl bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-400/40 text-cyan-200 text-sm font-bold text-center transition-all"
                          >
                            {user?.email === 'rlashmi086@gmail.com' || user?.email === 'admin@securepass.internal'
                              ? 'Admin Analytics'
                              : 'Admin Portal'}
                          </Link>

                          {/* 8. Sign Out */}
                          <button
                            type="button"
                            onClick={() => {
                              setMobileAccountOpen(false);
                              handleLogout();
                            }}
                            className="flex items-center justify-center px-4 py-3.5 min-h-[50px] rounded-2xl bg-red-500/10 hover:bg-red-500/20 border border-red-500/35 text-red-300 text-sm font-bold text-center transition-all cursor-pointer"
                          >
                            {t('logout') || 'Sign Out'}
                          </button>
                        </div>
                      ) : (
                        <div className="grid grid-cols-1 landscape-grid-2 gap-2.5">
                          {/* 1. Free Guest Access */}
                          <button
                            type="button"
                            onClick={() => {
                              setMobileAccountOpen(false);
                              handleQuickGuestClick();
                            }}
                            className="flex items-center justify-center px-4 py-3.5 min-h-[50px] rounded-2xl bg-gradient-to-r from-emerald-500 to-teal-500 text-slate-950 text-sm font-black text-center shadow-md cursor-pointer"
                          >
                            <span className="notranslate" translate="no">Free Guest Access</span>
                          </button>

                          {/* 2. Sign In */}
                          <Link
                            to="/login"
                            onClick={() => {
                              playSound('click');
                              setMobileAccountOpen(false);
                            }}
                            className="flex items-center justify-center px-4 py-3.5 min-h-[50px] rounded-2xl bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-black text-center transition-all"
                          >
                            Sign In
                          </Link>

                          {/* 3. Create Account */}
                          <Link
                            to="/register"
                            onClick={() => {
                              playSound('glass');
                              setMobileAccountOpen(false);
                            }}
                            className="flex items-center justify-center px-4 py-3.5 min-h-[50px] rounded-2xl bg-white/[0.08] hover:bg-white/[0.14] border border-white/20 text-white text-sm font-bold text-center transition-all"
                          >
                            Create Account
                          </Link>

                          {/* 4. Plans */}
                          <Link
                            to="/plans"
                            onClick={() => {
                              playSound('glass');
                              setMobileAccountOpen(false);
                            }}
                            className="flex items-center justify-center px-4 py-3.5 min-h-[50px] rounded-2xl bg-white/[0.05] hover:bg-white/[0.1] border border-white/10 text-white text-sm font-bold text-center transition-all"
                          >
                            {t('plans') || 'Plans'}
                          </Link>

                          {/* 5. FAQs */}
                          <Link
                            to="/faq"
                            onClick={() => {
                              playSound('glass');
                              setMobileAccountOpen(false);
                            }}
                            className="flex items-center justify-center px-4 py-3.5 min-h-[50px] rounded-2xl bg-white/[0.05] hover:bg-white/[0.1] border border-white/10 text-white text-sm font-bold text-center transition-all"
                          >
                            FAQs
                          </Link>

                          {/* 6. My Story */}
                          <Link
                            to="/about?tab=story"
                            onClick={() => {
                              playSound('glass');
                              setMobileAccountOpen(false);
                            }}
                            className="flex items-center justify-center px-4 py-3.5 min-h-[50px] rounded-2xl bg-white/[0.05] hover:bg-white/[0.1] border border-white/10 text-white text-sm font-bold text-center transition-all"
                          >
                            {t('myStory') || 'My Story'}
                          </Link>

                          {/* 7. Contact & Feedback */}
                          <Link
                            to="/contact"
                            onClick={() => {
                              playSound('glass');
                              setMobileAccountOpen(false);
                            }}
                            className="flex items-center justify-center px-4 py-3.5 min-h-[50px] rounded-2xl bg-white/[0.05] hover:bg-white/[0.1] border border-white/10 text-white text-sm font-bold text-center transition-all"
                          >
                            {t('contactFeedback') || 'Contact & Feedback'}
                          </Link>

                          {/* 8. Admin Portal */}
                          <Link
                            to="/admin"
                            onClick={() => {
                              playSound('glass');
                              setMobileAccountOpen(false);
                            }}
                            className="flex items-center justify-center px-4 py-3.5 min-h-[50px] rounded-2xl bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-400/40 text-cyan-200 text-sm font-bold text-center transition-all"
                          >
                            Admin Portal
                          </Link>
                        </div>
                      )}
                    </div>
                  </div>
                </div>,
            document.body
          )}

        {/* =========================================================
            FLOATING LANGUAGE PICKER SHEET (Portrait & Landscape)
        ========================================================== */}
        {typeof document !== 'undefined' &&
          mobileLangOpen &&
          createPortal(
            <div
              onClick={() => setMobileLangOpen(false)}
              className="nav-mobile-only fixed inset-0 z-[150] flex items-end sm:items-center justify-center bg-black/80 backdrop-blur-sm p-0 sm:p-4"
            >
              <div
                onClick={(e) => e.stopPropagation()}
                className="w-full max-w-xl max-h-[84dvh] flex flex-col rounded-t-3xl sm:rounded-3xl bg-[#091022] border-t sm:border border-white/15 shadow-2xl overflow-hidden"
              >
                    <div className="pt-2.5 pb-1 flex justify-center sm:hidden shrink-0">
                      <div className="w-10 h-1 rounded-full bg-white/25" />
                    </div>

                    <div className="px-4 py-3 border-b border-white/10 flex items-center justify-between gap-3 shrink-0">
                      <div>
                        <h3 className="text-base sm:text-lg font-black text-white leading-tight">Select Language</h3>
                        <p className="text-xs text-slate-400">12 Indian regional languages supported</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setMobileLangOpen(false)}
                        className="min-h-[42px] min-w-[42px] px-3 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-bold text-white flex items-center gap-1.5 cursor-pointer shrink-0"
                      >
                        <X className="w-4 h-4" />
                        <span>Close</span>
                      </button>
                    </div>

                    <div className="flex-1 overflow-y-auto p-4 pb-safe">
                      <div className="grid grid-cols-2 landscape-grid-3 gap-2.5">
                        {SUPPORTED_LANGUAGES.map((lang) => (
                          <button
                            type="button"
                            key={lang.code}
                            onClick={() => {
                              playSound('glass');
                              setLanguage(lang.code);
                              setMobileLangOpen(false);
                              triggerToast(`Language switched to ${lang.name} (${lang.localName}).`, 'info', 'Language Updated');
                            }}
                            className={`text-left px-3.5 py-3 min-h-[52px] rounded-2xl border transition-all flex items-center justify-between gap-2 cursor-pointer ${
                              language === lang.code
                                ? 'bg-indigo-500 text-white border-indigo-300 shadow-md'
                                : 'bg-white/[0.04] border-white/10 text-white/85 hover:bg-white/10'
                            }`}
                          >
                            <span className="text-sm font-bold">{lang.localName}</span>
                            <span className="text-xs opacity-65 font-mono">{lang.name}</span>
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>,
            document.body
          )}

        {/* =========================================================
            LANDING PAGE FEATURE CLICK PROMPT MODAL
            Cleanly readable & scrollable in Portrait AND Landscape
        ========================================================== */}
        {typeof document !== 'undefined' &&
          modePromptModal.open &&
          createPortal(
            <div
              onClick={() => {
                playSound('click');
                setModePromptModal({ open: false });
              }}
              className="fixed inset-0 z-[200] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/85 backdrop-blur-md"
            >
              <div
                onClick={(e) => e.stopPropagation()}
                className="w-full max-w-[980px] max-h-[92dvh] flex flex-col rounded-t-3xl sm:rounded-3xl border border-white/15 bg-gradient-to-br from-[#0e172c] via-[#0b1326] to-[#080e1d] shadow-[0_30px_90px_rgba(0,0,0,0.85)] text-left relative overflow-hidden"
              >
                    {/* Subtle Ambient Glows */}
                    <div className="absolute -top-24 -left-24 w-72 h-72 bg-emerald-500/10 blur-3xl rounded-full pointer-events-none" />
                    <div className="absolute -bottom-24 -right-24 w-72 h-72 bg-indigo-500/10 blur-3xl rounded-full pointer-events-none" />

                    {/* Pinned Modal Header (Never clips or overlaps Close button) */}
                    <div className="relative z-10 px-4 py-3.5 sm:px-6 sm:py-4 border-b border-white/10 flex items-start justify-between gap-3 shrink-0">
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex items-center gap-1.5 text-xs font-bold text-indigo-300">
                          <Sparkles className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                          <span>Choose How to Explore</span>
                        </div>
                        <h3 className="text-lg sm:text-2xl font-black text-white tracking-tight leading-tight text-balance">
                          Open {modePromptModal.featureLabel || 'Feature'}
                        </h3>
                        <p className="text-xs sm:text-sm text-slate-300 leading-snug">
                          Every tool in <span className="notranslate font-bold text-white" translate="no">Tricky Toddlers</span> personalizes advice to a child&rsquo;s profile.
                        </p>
                      </div>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          playSound('click');
                          setModePromptModal({ open: false });
                        }}
                        aria-label="Close popup"
                        title="Close"
                        className="min-h-[42px] min-w-[42px] inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-white/10 hover:bg-rose-500/20 border border-white/15 hover:border-rose-400/50 text-slate-200 hover:text-white text-xs font-bold transition-all cursor-pointer shrink-0"
                      >
                        <X className="w-4 h-4" />
                        <span>Close</span>
                      </button>
                    </div>

                    {/* Scrollable Body (Stacks in Portrait, Side-by-Side in Landscape & Tablet/Desktop) */}
                    <div className="relative z-10 flex-1 overflow-y-auto p-4 sm:p-6">
                      <div className="grid grid-cols-1 md:grid-cols-2 landscape-grid-2 gap-3.5 sm:gap-4 items-stretch">
                        {/* Option 1: Free Guest Access */}
                        <div
                          onClick={() =>
                            handleQuickGuestClick(
                              modePromptModal.targetTab,
                              modePromptModal.targetSubTab,
                              modePromptModal.targetPath
                            )
                          }
                          role="button"
                          tabIndex={0}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              handleQuickGuestClick(
                                modePromptModal.targetTab,
                                modePromptModal.targetSubTab,
                                modePromptModal.targetPath
                              );
                            }
                          }}
                          className="flex flex-col justify-between p-4 sm:p-5 rounded-2xl border-2 border-emerald-400/50 bg-gradient-to-br from-emerald-950/75 via-teal-950/55 to-slate-900/90 hover:border-emerald-300 text-left transition-all cursor-pointer group shadow-xl"
                        >
                          <div className="space-y-3">
                            {/* Unboxed metadata row above title so title & subtitle always span full width */}
                            <div className="flex items-center justify-between gap-2 text-xs font-bold text-emerald-300">
                              <span>No Login Required</span>
                              <span className="text-emerald-200/75 font-semibold">Instant Demo</span>
                            </div>

                            <div className="flex items-center gap-3">
                              <div className="w-10 h-10 rounded-xl bg-emerald-500/20 border border-emerald-400/40 flex items-center justify-center shrink-0">
                                <Sparkles className="w-5 h-5 text-emerald-300" />
                              </div>
                              <div className="min-w-0 flex-1">
                                <span className="text-base sm:text-lg font-black text-emerald-100 group-hover:text-white transition-colors block leading-snug">
                                  1. Free Guest Access
                                </span>
                                <span className="text-xs sm:text-sm font-semibold text-emerald-300/90 block leading-snug">
                                  All features unlocked free
                                </span>
                              </div>
                            </div>

                            <p className="text-[13px] sm:text-sm text-slate-200 leading-relaxed">
                              Explore all features immediately with our <strong className="text-white">pre-configured parent-child profile</strong> and switch anytime between:
                            </p>

                            <div className="flex flex-wrap items-center gap-2 text-xs font-bold">
                              <span className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-emerald-500/15 border border-emerald-400/30 text-emerald-200">
                                <Baby className="w-3.5 h-3.5 text-emerald-300 shrink-0" />
                                <span>Ashwath (2y 6m · Toddler)</span>
                              </span>
                              <span className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-teal-500/15 border border-teal-400/30 text-teal-200">
                                <Baby className="w-3.5 h-3.5 text-teal-300 shrink-0" />
                                <span>Ananya (3m · Infant)</span>
                              </span>
                            </div>
                          </div>

                          <div className="pt-4 mt-1">
                            <span className="w-full min-h-[46px] py-2.5 px-4 rounded-xl bg-emerald-400 group-hover:bg-emerald-300 text-slate-950 font-black text-sm flex items-center justify-center gap-2 transition-all shadow-md">
                              <span>Continue with Free Guest Access</span>
                              <ArrowRight className="w-4 h-4 shrink-0" />
                            </span>
                          </div>
                        </div>

                        {/* Option 2: Sign In / Create Personal Account */}
                        <div className="flex flex-col justify-between p-4 sm:p-5 rounded-2xl border border-indigo-400/35 bg-gradient-to-br from-indigo-950/50 via-slate-900/80 to-[#0c1224] shadow-xl">
                          <div className="space-y-3">
                            <div className="flex items-center justify-between gap-2 text-xs font-bold text-indigo-300">
                              <span>Personal Profile</span>
                              <span className="text-indigo-200/75 font-semibold">Cloud Synced</span>
                            </div>

                            <div className="flex items-center gap-3">
                              <div className="w-10 h-10 rounded-xl bg-indigo-500/20 border border-indigo-400/40 flex items-center justify-center shrink-0">
                                <User className="w-5 h-5 text-indigo-300" />
                              </div>
                              <div className="min-w-0 flex-1">
                                <span className="text-base sm:text-lg font-black text-indigo-100 block leading-snug">
                                  2. Your Personal Account
                                </span>
                                <span className="text-xs sm:text-sm font-semibold text-indigo-300/85 block leading-snug">
                                  Saved family profile &amp; history
                                </span>
                              </div>
                            </div>

                            <p className="text-[13px] sm:text-sm text-slate-300 leading-relaxed">
                              Sign in or create an account to save your own <strong className="text-white">Parent Name</strong>, <strong className="text-white">Child Name</strong>, <strong className="text-white">Date of Birth</strong>, <strong className="text-white">State/City</strong>, and <strong className="text-white">Dietary Preferences</strong> across all tabs.
                            </p>
                          </div>

                          <div className="grid grid-cols-2 gap-2.5 pt-4 mt-1">
                            <button
                              type="button"
                              onClick={() => {
                                playSound('click');
                                setModePromptModal({ open: false });
                                navigate('/login');
                              }}
                              className="min-h-[46px] py-2.5 px-3 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-black text-sm text-center transition-all cursor-pointer shadow-md flex items-center justify-center gap-1.5 whitespace-nowrap"
                            >
                              <LogIn className="w-4 h-4 shrink-0" />
                              <span>Sign In</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                playSound('glass');
                                setModePromptModal({ open: false });
                                navigate('/register');
                              }}
                              className="min-h-[46px] py-2.5 px-3 rounded-xl bg-white/10 hover:bg-white/15 border border-white/25 text-white font-bold text-sm text-center transition-all cursor-pointer flex items-center justify-center gap-1.5 whitespace-nowrap"
                            >
                              <UserPlus className="w-4 h-4 shrink-0" />
                              <span>Create Account</span>
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Pinned Compact Footer */}
                    <div className="relative z-10 px-4 py-3 sm:px-6 border-t border-white/10 flex items-center justify-between gap-2 shrink-0 pb-safe">
                      <span className="hidden sm:inline text-xs text-slate-400">
                        Press <kbd className="px-1.5 py-0.5 rounded bg-white/10 text-slate-200 font-mono text-[10px]">Esc</kbd> or click outside to close
                      </span>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          playSound('click');
                          setModePromptModal({ open: false });
                        }}
                        className="w-full sm:w-auto min-h-[42px] relative z-30 inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-slate-200 hover:text-white text-xs font-bold transition-all cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                        <span>Close &amp; Stay on Landing Page</span>
                      </button>
                    </div>
                  </div>
                </div>,
            document.body
          )}
      </>
    </>
  );
};
