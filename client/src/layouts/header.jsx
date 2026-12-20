import { useTheme } from "@/hooks/use-theme";
import { useAuth } from "@/contexts/AuthContext";
import { useNavigate, Link } from "react-router-dom";
import { ChevronsLeft, Moon, Search, Sun, User, LogOut, Settings } from "lucide-react";
import NotificationBell from "@/components/Notifications/NotificationBell";
import { getHeaderAccess } from "@/utils/access";
import profileImg from "@/assets/accImage.jpg";
import PropTypes from "prop-types";
import { useState } from "react";

export const Header = ({ collapsed, setCollapsed }) => {
    const { theme, setTheme } = useTheme();
    const { currentUser, logout, mockMode } = useAuth();
    const navigate = useNavigate();
    const [isDropdownOpen, setIsDropdownOpen] = useState(false);
    const { canAccessSettings } = getHeaderAccess(currentUser);

    const displayName =
        currentUser?.name || currentUser?.username || "Demo User";
    const displayEmail = currentUser?.email || "demo@dosaclick.local";

    return (
        <header className="relative z-10 flex h-[60px] items-center justify-between bg-white px-4 shadow-md transition-colors dark:bg-slate-900">
            <div className="flex items-center gap-x-3">
                <button
                    type="button"
                    aria-label="Toggle sidebar"
                    className="btn-ghost size-10"
                    onClick={() => setCollapsed(!collapsed)}
                >
                    <ChevronsLeft className={collapsed ? "rotate-180" : ""} />
                </button>
                <div className="input">
                    <Search
                        size={20}
                        className="text-slate-300"
                    />
                    <input
                        type="text"
                        name="search"
                        id="search"
                        placeholder="Search..."
                        className="w-full bg-transparent text-slate-900 outline-0 placeholder:text-slate-300 dark:text-slate-50"
                    />
                </div>
            </div>

            <div className="flex items-center gap-x-3">
                {mockMode && (
                    <span className="hidden rounded-full bg-amber-100 px-3 py-1 text-xs font-semibold text-amber-800 dark:bg-amber-900/40 dark:text-amber-300 sm:inline-flex">
                        Mock mode
                    </span>
                )}
                <button
                    type="button"
                    aria-label="Toggle color theme"
                    className="btn-ghost size-10"
                    onClick={() => setTheme(theme === "light" ? "dark" : "light")}
                >
                    <Sun
                        size={20}
                        className="dark:hidden"
                    />
                    <Moon
                        size={20}
                        className="hidden dark:block"
                    />
                </button>
                <NotificationBell />
                <div className="relative">
                    <button
                        type="button"
                        aria-label="Open account menu"
                        className="flex items-center gap-2 focus:outline-none"
                        onClick={() => setIsDropdownOpen(!isDropdownOpen)}
                    >
                        <div className="size-10 overflow-hidden rounded-full border-2 border-slate-200 dark:border-slate-700">
                            <img
                                src={currentUser?.profilePicture || profileImg}
                                alt="Profile"
                                className="h-full w-full object-cover"
                                onError={(e) => {
                                    e.target.onerror = null;
                                    e.target.src = profileImg;
                                }}
                            />
                        </div>
                    </button>

                    {isDropdownOpen && (
                        <div
                            className="absolute right-0 mt-2 w-56 origin-top-right rounded-md bg-white shadow-lg ring-1 ring-black ring-opacity-5 focus:outline-none dark:bg-slate-800 dark:ring-slate-600 z-50"
                            onClick={(e) => e.stopPropagation()}
                        >
                            <div className="py-1">
                                <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-700">
                                    <p className="text-sm font-medium text-slate-800 dark:text-white">
                                        {displayName}
                                    </p>
                                    <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                                        {displayEmail}
                                    </p>
                                </div>

                                <Link
                                    to="/profile"
                                    className="flex items-center px-4 py-2 text-sm text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-700"
                                    onClick={() => setIsDropdownOpen(false)}
                                >
                                    <User className="mr-3 h-4 w-4" />
                                    Profile
                                </Link>

                                {canAccessSettings && (
                                    <Link
                                        to="/settings"
                                        className="flex items-center px-4 py-2 text-sm text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-700"
                                        onClick={() => setIsDropdownOpen(false)}
                                    >
                                        <Settings className="mr-3 h-4 w-4" />
                                        Settings
                                    </Link>
                                )}

                                <div className="border-t border-slate-100 dark:border-slate-700 my-1"></div>

                                <button
                                    type="button"
                                    onClick={() => {
                                        logout();
                                        setIsDropdownOpen(false);
                                        navigate("/login");
                                    }}
                                    className="flex w-full items-center px-4 py-2 text-left text-sm text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-900/20"
                                >
                                    <LogOut className="mr-3 h-4 w-4" />
                                    Sign out
                                </button>
                            </div>
                        </div>
                    )}
                </div>
            </div>
        </header>
    );
};

Header.propTypes = {
    collapsed: PropTypes.bool,
    setCollapsed: PropTypes.func,
};
