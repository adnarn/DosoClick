import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Bell, PanelLeft, Settings, User, Wallet } from "lucide-react";

import { useAuth } from "@/contexts/AuthContext";
import { useApi } from "@/contexts/ApiContext";
import { getHeaderAccess } from "@/utils/access";
import { getServiceById } from "@/config/services";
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
    const { get, post } = useApi();
    const [isDropdownOpen, setIsDropdownOpen] = useState(false);
    const [isNotificationsOpen, setIsNotificationsOpen] = useState(false);
    const [notifications, setNotifications] = useState([]);
    const [unreadCount, setUnreadCount] = useState(0);
    const [notificationError, setNotificationError] = useState(null);
    const { canAccessSettings, canAccessWallet } = getHeaderAccess(currentUser);

    const loadNotifications = useCallback(async () => {
        if (!currentUser?.id) return;
        try {
            const data = await get("/notifications?page=1&limit=10");
            setNotifications(Array.isArray(data?.notifications) ? data.notifications : []);
            setUnreadCount(Number(data?.unreadCount) || 0);
            setNotificationError(null);
        } catch (error) {
            setNotificationError(error?.message || "Failed to load notifications.");
        }
    }, [currentUser?.id, get]);

    useEffect(() => {
        if (!currentUser?.id) {
            setNotifications([]);
            setUnreadCount(0);
            setNotificationError(null);
            return undefined;
        }

        let intervalId;
        const stopPolling = () => {
            if (intervalId) {
                window.clearInterval(intervalId);
                intervalId = undefined;
            }
        };
        const poll = () => {
            if (document.visibilityState === "visible") {
                void loadNotifications();
            }
        };
        const syncVisibility = () => {
            stopPolling();
            if (document.visibilityState === "visible") {
                poll();
                intervalId = window.setInterval(poll, 60_000);
            }
        };

        syncVisibility();
        window.addEventListener("focus", poll);
        document.addEventListener("visibilitychange", syncVisibility);
        return () => {
            stopPolling();
            window.removeEventListener("focus", poll);
            document.removeEventListener("visibilitychange", syncVisibility);
        };
    }, [currentUser?.id, loadNotifications]);

    const markAsRead = async (notification) => {
        if (notification.readAt) return;
        try {
            const result = await post(`/notifications/${notification.id}/read`, {});
            const readAt = result?.notification?.readAt || new Date().toISOString();
            setNotifications((items) =>
                items.map((item) =>
                    item.id === notification.id ? { ...item, readAt } : item,
                ),
            );
            setUnreadCount((count) => Math.max(0, count - 1));
            setNotificationError(null);
        } catch (error) {
            setNotificationError(error?.message || "Failed to mark notification as read.");
        }
    };

    const markAllAsRead = async () => {
        try {
            await post("/notifications/read-all", {});
            const readAt = new Date().toISOString();
            setNotifications((items) =>
                items.map((item) => item.readAt ? item : { ...item, readAt }),
            );
            setUnreadCount(0);
            setNotificationError(null);
        } catch (error) {
            setNotificationError(error?.message || "Failed to mark notifications as read.");
        }
    };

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

                {canAccessWallet && <WalletBalance />}
                <ThemeToggle />

                <div className="relative">
                    <button
                        type="button"
                        aria-label="Notifications"
                        aria-expanded={isNotificationsOpen}
                        className="icon-btn relative"
                        onClick={() => setIsNotificationsOpen((open) => !open)}
                    >
                        <Bell size={19} />
                        {unreadCount > 0 && (
                            <span
                                aria-label={`${unreadCount} unread notifications`}
                                className="absolute -right-1 -top-1 grid min-h-4 min-w-4 place-items-center rounded-full bg-rose-500 px-1 text-[10px] font-bold text-white"
                            >
                                {unreadCount > 99 ? "99+" : unreadCount}
                            </span>
                        )}
                    </button>

                    {isNotificationsOpen && (
                        <div className="absolute right-0 z-50 mt-2 w-80 max-w-[calc(100vw-2rem)] rounded-2xl border border-line bg-surface p-3 shadow-card">
                            <div className="mb-2 flex items-center justify-between gap-3">
                                <h2 className="text-sm font-semibold text-ink">Notifications</h2>
                                <button
                                    type="button"
                                    onClick={markAllAsRead}
                                    disabled={unreadCount === 0}
                                    className="text-xs font-medium text-accent hover:underline disabled:opacity-50"
                                >
                                    Mark all read
                                </button>
                            </div>
                            {notificationError && (
                                <p role="alert" className="mb-2 text-xs text-rose-400">
                                    {notificationError}
                                </p>
                            )}
                            {notifications.length === 0 ? (
                                <p className="py-5 text-center text-sm text-muted">
                                    No notifications yet.
                                </p>
                            ) : (
                                <div className="max-h-96 space-y-1 overflow-y-auto">
                                    {notifications.map((notification) => {
                                        const service = getServiceById(notification.serviceId);
                                        return (
                                            <Link
                                                key={notification.id}
                                                to={service?.route || "/history"}
                                                onClick={() => {
                                                    void markAsRead(notification);
                                                    setIsNotificationsOpen(false);
                                                }}
                                                className={cn(
                                                    "block rounded-xl px-3 py-2 transition-colors hover:bg-surface-2",
                                                    !notification.readAt && "bg-accent/5",
                                                )}
                                            >
                                                <span className="block text-sm font-medium text-ink">
                                                    {notification.title}
                                                </span>
                                                <span className="mt-1 block text-xs text-muted">
                                                    {notification.body}
                                                </span>
                                                <span className="mt-1 block text-[10px] text-muted">
                                                    {new Date(notification.createdAt).toLocaleString()}
                                                </span>
                                            </Link>
                                        );
                                    })}
                                </div>
                            )}
                        </div>
                    )}
                </div>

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

                            {canAccessWallet && (
                                <Link
                                    to="/wallet"
                                    className="flex items-center rounded-xl px-3 py-2 text-sm text-muted transition-colors hover:bg-surface-2 hover:text-ink"
                                    onClick={() => setIsDropdownOpen(false)}
                                >
                                    <Wallet className="mr-3 h-4 w-4" />
                                    Wallet
                                </Link>
                            )}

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
