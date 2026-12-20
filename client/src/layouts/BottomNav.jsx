import { useState, useEffect, useRef } from "react";
import { NavLink, useLocation, useNavigate } from "react-router-dom";
import { motion, AnimatePresence } from "framer-motion";
import {
  LayoutDashboard,
  MoreHorizontal,
  BarChart3,
  Users,
  FileText,
  Settings,
  Bell,
  User,
  LogOut,
  Sun,
  Moon,
  X,
  UserPlus,
  Key,
  ChevronRight,
  ShieldCheck,
} from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { useTheme } from "@/hooks/use-theme";
import { cn } from "@/utils/cn";
import profileFallback from "@/assets/accImage.jpg";

export const BottomNav = () => {
  const { currentUser, logout } = useAuth();
  const { theme, setTheme } = useTheme();
  const location = useLocation();
  const navigate = useNavigate();

  const [isMoreOpen, setIsMoreOpen] = useState(false);
  const sheetRef = useRef(null);

  useEffect(() => {
    setIsMoreOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === "Escape") setIsMoreOpen(false);
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  const role = currentUser?.role || "arena_staff";

  let primaryLinks = [];
  let moreLinks = [];

  if (role === "superadmin") {
    primaryLinks = [
      { to: "/", label: "Home", icon: LayoutDashboard, exact: true },
      { to: "/reports", label: "Reports", icon: BarChart3 },
      { to: "/managers-list", label: "Managers", icon: Users },
      { to: "/transactions", label: "Transactions", icon: FileText },
    ];

    moreLinks = [
      {
        to: "/notifications",
        label: "Notifications",
        icon: Bell,
        description: "View sample notifications",
        color: "text-blue-500 bg-blue-50 dark:bg-blue-950/50",
      },
      {
        to: "/create-manager-arena",
        label: "Create Manager",
        icon: UserPlus,
        description: "Add a manager account",
        color: "text-emerald-500 bg-emerald-50 dark:bg-emerald-950/50",
      },
      {
        to: "/saved-passwords",
        label: "Saved Passwords",
        icon: Key,
        description: "View demo credentials",
        color: "text-indigo-500 bg-indigo-50 dark:bg-indigo-950/50",
      },
      {
        to: "/settings",
        label: "Settings",
        icon: Settings,
        description: "Dashboard preferences",
        color: "text-slate-500 bg-slate-100 dark:bg-slate-800",
      },
      {
        to: "/profile",
        label: "My Profile",
        icon: User,
        description: "Account details",
        color: "text-purple-500 bg-purple-50 dark:bg-purple-950/50",
      },
    ];
  } else if (role === "arena_owner" || role === "arena_manager") {
    primaryLinks = [
      { to: "/", label: "Home", icon: LayoutDashboard, exact: true },
      { to: "/reports", label: "Reports", icon: BarChart3 },
      { to: "/profile", label: "Profile", icon: User },
      ...(role === "arena_manager"
        ? [{ to: "/users", label: "Staff", icon: Users }]
        : []),
    ];

    moreLinks = [
      {
        to: "/notifications",
        label: "Notifications",
        icon: Bell,
        description: "View sample notifications",
        color: "text-blue-500 bg-blue-50 dark:bg-blue-950/50",
      },
      ...(role === "arena_manager"
        ? [
            {
              to: "/settings",
              label: "Settings",
              icon: Settings,
              description: "Dashboard preferences",
              color: "text-slate-500 bg-slate-100 dark:bg-slate-800",
            },
          ]
        : []),
      {
        to: "/profile",
        label: "My Profile",
        icon: User,
        description: "Account details",
        color: "text-purple-500 bg-purple-50 dark:bg-purple-950/50",
      },
    ];
  } else {
    primaryLinks = [
      { to: "/", label: "Home", icon: LayoutDashboard, exact: true },
      { to: "/profile", label: "Profile", icon: User },
    ];

    moreLinks = [
      {
        to: "/notifications",
        label: "Notifications",
        icon: Bell,
        description: "View sample notifications",
        color: "text-blue-500 bg-blue-50 dark:bg-blue-950/50",
      },
    ];
  }

  const isMoreActive =
    isMoreOpen ||
    moreLinks.some((item) =>
      item.to === "/"
        ? location.pathname === "/"
        : location.pathname.startsWith(item.to),
    );

  const handleSignOut = () => {
    setIsMoreOpen(false);
    logout();
    navigate("/login");
  };

  return (
    <>
      <nav
        aria-label="Mobile Bottom Navigation"
        className="fixed bottom-4 left-1/2 -translate-x-1/2 z-40 w-[calc(100%-2rem)] max-w-md md:hidden select-none"
      >
        <div className="relative flex items-center justify-between px-2 py-1.5 rounded-full bg-white/90 dark:bg-slate-900/90 backdrop-blur-2xl border border-slate-200/80 dark:border-slate-800/80 shadow-[0_12px_40px_-10px_rgba(15,23,42,0.16),0_0_20px_rgba(37,99,235,0.08)] dark:shadow-[0_12px_40px_-10px_rgba(0,0,0,0.7),0_0_20px_rgba(37,99,235,0.15)]">
          {primaryLinks.map((item) => {
            const Icon = item.icon;
            const isActive = item.exact
              ? location.pathname === item.to
              : location.pathname.startsWith(item.to);

            return (
              <NavLink
                key={item.to}
                to={item.to}
                className="relative flex flex-1 flex-col items-center justify-center py-1.5 px-2 rounded-2xl group transition-colors focus:outline-none"
              >
                {isActive && !isMoreOpen && (
                  <motion.div
                    layoutId="activeBottomTab"
                    transition={{ type: "spring", stiffness: 450, damping: 32 }}
                    className="absolute inset-0 rounded-2xl bg-blue-500/10 dark:bg-blue-500/20"
                  />
                )}

                <motion.div
                  whileTap={{ scale: 0.88 }}
                  className="relative flex items-center justify-center"
                >
                  <Icon
                    className={cn(
                      "w-5 h-5 transition-transform duration-200",
                      isActive && !isMoreOpen
                        ? "text-blue-600 dark:text-blue-400 scale-105"
                        : "text-slate-500 dark:text-slate-400 group-hover:text-slate-800 dark:group-hover:text-slate-200",
                    )}
                    strokeWidth={isActive && !isMoreOpen ? 2.3 : 1.9}
                  />
                </motion.div>

                <span
                  className={cn(
                    "text-[10px] tracking-tight font-medium mt-0.5 leading-none transition-colors",
                    isActive && !isMoreOpen
                      ? "text-blue-600 dark:text-blue-400 font-semibold"
                      : "text-slate-500 dark:text-slate-400 group-hover:text-slate-700 dark:group-hover:text-slate-300",
                  )}
                >
                  {item.label}
                </span>

                {isActive && !isMoreOpen && (
                  <span className="absolute -bottom-0.5 h-1 w-1 rounded-full bg-blue-600 dark:bg-blue-400" />
                )}
              </NavLink>
            );
          })}

          <button
            type="button"
            onClick={() => setIsMoreOpen(!isMoreOpen)}
            aria-label="More navigation options"
            aria-expanded={isMoreOpen}
            className="relative flex flex-1 flex-col items-center justify-center py-1.5 px-2 rounded-2xl group transition-colors focus:outline-none"
          >
            {isMoreActive && (
              <motion.div
                layoutId="activeBottomTab"
                transition={{ type: "spring", stiffness: 450, damping: 32 }}
                className="absolute inset-0 rounded-2xl bg-blue-500/10 dark:bg-blue-500/20"
              />
            )}

            <motion.div
              whileTap={{ scale: 0.88 }}
              className="relative flex items-center justify-center"
            >
              <MoreHorizontal
                className={cn(
                  "w-5 h-5 transition-transform duration-200",
                  isMoreActive
                    ? "text-blue-600 dark:text-blue-400 scale-105"
                    : "text-slate-500 dark:text-slate-400 group-hover:text-slate-800 dark:group-hover:text-slate-200",
                )}
                strokeWidth={isMoreActive ? 2.3 : 1.9}
              />
            </motion.div>

            <span
              className={cn(
                "text-[10px] tracking-tight font-medium mt-0.5 leading-none transition-colors",
                isMoreActive
                  ? "text-blue-600 dark:text-blue-400 font-semibold"
                  : "text-slate-500 dark:text-slate-400 group-hover:text-slate-700 dark:group-hover:text-slate-300",
              )}
            >
              More
            </span>

            {isMoreActive && (
              <span className="absolute -bottom-0.5 h-1 w-1 rounded-full bg-blue-600 dark:bg-blue-400" />
            )}
          </button>
        </div>
      </nav>

      <AnimatePresence>
        {isMoreOpen && (
          <div className="fixed inset-0 z-50 md:hidden flex flex-col justify-end">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2 }}
              onClick={() => setIsMoreOpen(false)}
              className="absolute inset-0 bg-slate-900/60 backdrop-blur-sm"
            />

            <motion.div
              ref={sheetRef}
              initial={{ y: "100%" }}
              animate={{ y: 0 }}
              exit={{ y: "100%" }}
              transition={{ type: "spring", damping: 28, stiffness: 300 }}
              className="relative z-10 max-h-[85vh] overflow-y-auto rounded-t-3xl bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 shadow-2xl p-5 pb-8 [scrollbar-width:_none]"
            >
              <div className="w-12 h-1.5 bg-slate-300 dark:bg-slate-700 rounded-full mx-auto mb-4" />

              <div className="flex items-center justify-between pb-4 mb-4 border-b border-slate-100 dark:border-slate-800">
                <div className="flex items-center gap-3">
                  <div className="relative size-11 rounded-full overflow-hidden border-2 border-blue-500/30">
                    <img
                      src={currentUser?.profilePicture || profileFallback}
                      alt="Profile"
                      className="h-full w-full object-cover"
                      onError={(e) => {
                        e.target.onerror = null;
                        e.target.src = profileFallback;
                      }}
                    />
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                        {currentUser?.name || currentUser?.username || "Demo User"}
                      </h3>
                      <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-medium bg-blue-100 text-blue-800 dark:bg-blue-900/40 dark:text-blue-300">
                        <ShieldCheck className="w-3 h-3 mr-0.5" />
                        {{
                          superadmin: "Super Admin",
                          arena_owner: "Owner",
                          arena_manager: "Manager",
                          arena_staff: "Staff",
                        }[role] || "User"}
                      </span>
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400 truncate max-w-[200px]">
                      {currentUser?.email || "demo@dosaclick.local"}
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setIsMoreOpen(false)}
                  className="p-2 rounded-full text-slate-400 hover:text-slate-600 hover:bg-slate-100 dark:hover:bg-slate-800 dark:hover:text-slate-200 transition-colors"
                  aria-label="Close menu"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="space-y-2">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500 px-1">
                  Navigation
                </p>

                <div className="grid grid-cols-1 gap-2">
                  {moreLinks.map((link) => {
                    const LinkIcon = link.icon;
                    const isLinkActive = location.pathname.startsWith(link.to);

                    return (
                      <NavLink
                        key={link.to}
                        to={link.to}
                        onClick={() => setIsMoreOpen(false)}
                        className={cn(
                          "flex items-center justify-between p-3 rounded-2xl transition-all",
                          isLinkActive
                            ? "bg-blue-50 dark:bg-blue-950/60 border border-blue-200/60 dark:border-blue-800/60"
                            : "hover:bg-slate-50 dark:hover:bg-slate-800/60 border border-transparent",
                        )}
                      >
                        <div className="flex items-center gap-3">
                          <div
                            className={cn(
                              "p-2.5 rounded-xl flex items-center justify-center transition-colors",
                              link.color || "text-blue-600 bg-blue-50 dark:bg-blue-950",
                            )}
                          >
                            <LinkIcon className="w-5 h-5" />
                          </div>
                          <div className="text-left">
                            <p
                              className={cn(
                                "text-sm font-semibold leading-snug",
                                isLinkActive
                                  ? "text-blue-600 dark:text-blue-400"
                                  : "text-slate-900 dark:text-slate-100",
                              )}
                            >
                              {link.label}
                            </p>
                            {link.description && (
                              <p className="text-xs text-slate-500 dark:text-slate-400">
                                {link.description}
                              </p>
                            )}
                          </div>
                        </div>

                        <ChevronRight className="w-4 h-4 text-slate-400" />
                      </NavLink>
                    );
                  })}
                </div>
              </div>

              <div className="mt-6 pt-4 border-t border-slate-100 dark:border-slate-800 space-y-3">
                <button
                  type="button"
                  onClick={() => setTheme(theme === "light" ? "dark" : "light")}
                  className="w-full flex items-center justify-between p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/50 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-200 transition-colors"
                >
                  <div className="flex items-center gap-3">
                    <div className="p-2 rounded-xl bg-amber-100 dark:bg-slate-700 text-amber-600 dark:text-amber-400">
                      {theme === "light" ? (
                        <Sun className="w-4 h-4" />
                      ) : (
                        <Moon className="w-4 h-4" />
                      )}
                    </div>
                    <span className="text-sm font-medium">
                      Theme Mode:{" "}
                      <span className="capitalize font-semibold text-blue-600 dark:text-blue-400">
                        {theme}
                      </span>
                    </span>
                  </div>
                  <span className="text-xs font-semibold px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700">
                    Switch to {theme === "light" ? "Dark" : "Light"}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={handleSignOut}
                  className="w-full flex items-center justify-center gap-2 p-3 rounded-2xl bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/30 dark:hover:bg-rose-950/50 text-rose-600 dark:text-rose-400 font-semibold text-sm transition-colors"
                >
                  <LogOut className="w-4 h-4" />
                  Sign Out
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </>
  );
};

export default BottomNav;
