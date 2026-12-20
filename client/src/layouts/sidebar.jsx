import { forwardRef, useState } from "react";
import { NavLink, useLocation, useNavigate } from "react-router-dom";
import { ChevronDown, LogOut } from "lucide-react";

import { workspaceNav } from "@/constants";
import { filterLinks } from "@/utils/access";

import logoLight from "@/assets/logo-light.svg";
import logoDark from "@/assets/logo-dark.svg";

import { cn } from "@/utils/cn";

import PropTypes from "prop-types";
import { useAuth } from "@/contexts/AuthContext";

export const Sidebar = forwardRef(({ collapsed, onNavigate }, ref) => {
    const { currentUser, logout } = useAuth();
    const location = useLocation();
    const navigate = useNavigate();

    const links = filterLinks(workspaceNav, currentUser);
    const [verificationOpen, setVerificationOpen] = useState(() =>
        location.pathname.startsWith("/verification"),
    );

    const verificationActive = location.pathname.startsWith("/verification");

    const handleVerificationClick = () => {
        if (collapsed) {
            navigate("/verification");
            onNavigate?.();
            return;
        }
        setVerificationOpen((open) => !open);
    };

    return (
        <aside
            ref={ref}
            className={cn(
                "fixed left-0 z-[100] flex h-full w-[260px] flex-col border-r border-line bg-surface transition-[width,left] duration-300 ease-in-out",
                collapsed ? "md:w-[76px] md:items-center" : "md:w-[260px]",
                collapsed ? "max-md:-left-full" : "max-md:left-0",
            )}
        >
            <div
                className={cn(
                    "flex h-16 w-full flex-shrink-0 items-center gap-3 px-4",
                    collapsed && "md:justify-center md:px-0",
                )}
            >
                <img
                    src={logoLight}
                    alt="DosaClick"
                    className="size-9 flex-shrink-0 rounded-xl dark:hidden"
                />
                <img
                    src={logoDark}
                    alt="DosaClick"
                    className="hidden size-9 flex-shrink-0 rounded-xl dark:block"
                />
                {!collapsed && (
                    <span className="truncate text-lg font-semibold tracking-tight text-ink">
                        DosaClick
                    </span>
                )}
            </div>

            <div className="w-full px-4 pt-3">
                {!collapsed && (
                    <p className="sidebar-group-title">Workspace</p>
                )}
            </div>

            <nav
                aria-label="Workspace navigation"
                className={cn(
                    "flex w-full flex-1 flex-col gap-1 overflow-y-auto overflow-x-hidden px-2 py-3 [scrollbar-width:_thin]",
                    collapsed && "md:items-center",
                )}
            >
                {links.map((link) => {
                    const Icon = link.icon;

                    if (link.children) {
                        return (
                            <div
                                key={link.label}
                                className="w-full"
                            >
                                <button
                                    type="button"
                                    onClick={handleVerificationClick}
                                    aria-expanded={
                                        collapsed ? undefined : verificationOpen
                                    }
                                    aria-label={link.label}
                                    className={cn(
                                        "group flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-surface",
                                        verificationActive
                                            ? "bg-accent text-white shadow-lg shadow-accent/20"
                                            : "text-muted hover:bg-surface-2 hover:text-ink",
                                        collapsed && "md:justify-center md:px-0",
                                    )}
                                >
                                    <Icon
                                        size={20}
                                        className="flex-shrink-0"
                                    />
                                    {!collapsed && (
                                        <>
                                            <span className="flex-1 text-left">
                                                {link.label}
                                            </span>
                                            <ChevronDown
                                                size={16}
                                                className={cn(
                                                    "flex-shrink-0 transition-transform",
                                                    verificationOpen &&
                                                        "rotate-180",
                                                )}
                                            />
                                        </>
                                    )}
                                </button>

                                {!collapsed && verificationOpen && (
                                    <div className="mt-1 space-y-1 border-l border-line pl-3">
                                        {link.children.map((child) => (
                                            <NavLink
                                                key={child.path}
                                                to={child.path}
                                                onClick={onNavigate}
                                                className={({ isActive }) =>
                                                    cn(
                                                        "block rounded-lg px-3 py-1.5 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-surface",
                                                        isActive
                                                            ? "bg-accent/10 font-medium text-accent"
                                                            : "text-muted hover:bg-surface-2 hover:text-ink",
                                                    )
                                                }
                                            >
                                                {child.label}
                                            </NavLink>
                                        ))}
                                    </div>
                                )}
                            </div>
                        );
                    }

                    return (
                        <NavLink
                            key={link.path}
                            to={link.path}
                            end={link.path === "/"}
                            onClick={onNavigate}
                            aria-label={link.label}
                            className={({ isActive }) =>
                                cn(
                                    "group flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-surface",
                                    isActive
                                        ? "bg-accent text-white shadow-lg shadow-accent/20"
                                        : "text-muted hover:bg-surface-2 hover:text-ink",
                                    collapsed && "md:justify-center md:px-0",
                                )
                            }
                        >
                            <Icon
                                size={20}
                                className="flex-shrink-0"
                            />
                            {!collapsed && (
                                <span className="truncate">{link.label}</span>
                            )}
                        </NavLink>
                    );
                })}
            </nav>

            <div className="w-full border-t border-line p-3">
                <button
                    type="button"
                    onClick={logout}
                    aria-label="Sign out"
                    className={cn(
                        "flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium text-muted transition-colors hover:bg-rose-500/10 hover:text-rose-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500 focus-visible:ring-offset-2 focus-visible:ring-offset-surface",
                        collapsed && "md:justify-center md:px-0",
                    )}
                >
                    <LogOut
                        size={20}
                        className="flex-shrink-0"
                    />
                    {!collapsed && <span>Sign out</span>}
                </button>
            </div>
        </aside>
    );
});

Sidebar.displayName = "Sidebar";

Sidebar.propTypes = {
    collapsed: PropTypes.bool,
    onNavigate: PropTypes.func,
};
