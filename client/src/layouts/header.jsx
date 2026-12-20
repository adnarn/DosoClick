import { useState } from "react";
import { Link } from "react-router-dom";
import { PanelLeft, Settings, User, Wallet } from "lucide-react";

import { useAuth } from "@/contexts/AuthContext";
import { getHeaderAccess } from "@/utils/access";
import NotificationBell from "@/components/Notifications/NotificationBell";
import ThemeToggle from "@/components/ThemeToggle";
import WalletBalance from "@/components/WalletBalance";
import { cn } from "@/utils/cn";
import PropTypes from "prop-types";

const getInitials = (name) => {
    const parts = String(name || "Demo User")
        .trim()
        .split(/\s+/)
        .filter(Boolean);

    if (parts.length === 0) return "DU";
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();

    return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
};

export const Header = ({ collapsed, setCollapsed }) => {
    const { currentUser, mockMode } = useAuth();
    const [isDropdownOpen, setIsDropdownOpen] = useState(false);
    const { canAccessSettings } = getHeaderAccess(currentUser);

    const displayName =
        currentUser?.name || currentUser?.username || "Demo User";
    const displayEmail = currentUser?.email || "demo@dosaclick.local";
    const initials = getInitials(displayName);

    return (
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-3 border-b border-line bg-surface/80 px-4 backdrop-blur-xl sm:px-6">
            <div className="flex min-w-0 items-center gap-2">
                <button
                    type="button"
                    aria-label="Toggle sidebar"
                    className="icon-btn"
                    onClick={() => setCollapsed(!collapsed)}
                >
                    <PanelLeft size={20} />
                </button>
                <div className="hidden min-w-0 sm:block">
                    <p className="truncate text-sm font-semibold text-ink">
                        Dashboard
                    </p>
                    <p className="truncate text-xs text-muted">
                        Welcome back, {displayName}
                    </p>
                </div>
            </div>

            <div className="flex items-center gap-1.5 sm:gap-2">
                {mockMode && (
                    <span className="hidden rounded-full border border-amber-500/30 bg-amber-500/10 px-2.5 py-1 text-[11px] font-semibold text-amber-500 sm:inline-flex">
                        Demo
                    </span>
                )}

                <WalletBalance />
                <NotificationBell />
                <ThemeToggle />

                <div className="relative">
                    <button
                        type="button"
                        aria-label="Open account menu"
                        aria-expanded={isDropdownOpen}
                        className="flex items-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
                        onClick={() => setIsDropdownOpen(!isDropdownOpen)}
                    >
                        <span
                            className={cn(
                                "grid size-9 place-items-center rounded-full bg-gradient-to-br from-accent to-accent-2 text-xs font-bold text-white shadow-lg shadow-accent/25",
                            )}
                        >
                            {initials}
                        </span>
                    </button>

                    {isDropdownOpen && (
                        <div
                            className="absolute right-0 z-50 mt-2 w-56 origin-top-right rounded-2xl border border-line bg-surface p-1 shadow-card"
                            onClick={(e) => e.stopPropagation()}
                        >
                            <div className="border-b border-line px-4 py-3">
                                <p className="truncate text-sm font-medium text-ink">
                                    {displayName}
                                </p>
                                <p className="truncate text-xs text-muted">
                                    {displayEmail}
                                </p>
                            </div>

                            <Link
                                to="/profile"
                                className="mt-1 flex items-center rounded-xl px-3 py-2 text-sm text-muted transition-colors hover:bg-surface-2 hover:text-ink"
                                onClick={() => setIsDropdownOpen(false)}
                            >
                                <User className="mr-3 h-4 w-4" />
                                Profile
                            </Link>

                            <Link
                                to="/wallet"
                                className="flex items-center rounded-xl px-3 py-2 text-sm text-muted transition-colors hover:bg-surface-2 hover:text-ink"
                                onClick={() => setIsDropdownOpen(false)}
                            >
                                <Wallet className="mr-3 h-4 w-4" />
                                Wallet
                            </Link>

                            {canAccessSettings && (
                                <Link
                                    to="/settings"
                                    className="flex items-center rounded-xl px-3 py-2 text-sm text-muted transition-colors hover:bg-surface-2 hover:text-ink"
                                    onClick={() => setIsDropdownOpen(false)}
                                >
                                    <Settings className="mr-3 h-4 w-4" />
                                    Settings
                                </Link>
                            )}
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
