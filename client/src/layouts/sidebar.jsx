import { forwardRef, useContext, useEffect, useMemo, useState } from "react";
import { NavLink, useLocation } from "react-router-dom";
import {
  ChevronDown,
  FileText,
  KeyRound,
  LayoutDashboard,
  List,
  LogOut,
  Search,
  Settings,
  User,
  Users,
  Wallet,
  X,
} from "lucide-react";

import {
  canAccessService,
  categories,
  getDisabledReason,
  getServiceByRoute,
  isServiceAvailable,
  services,
} from "@/config/services";
import { cn } from "@/utils/cn";
import { useServiceAvailability } from "@/config/serviceAvailability";

import logoLight from "@/assets/logo-light.svg";
import logoDark from "@/assets/logo-dark.svg";

import PropTypes from "prop-types";
import ApiContext from "@/contexts/ApiContext";
import { useAuth } from "@/contexts/AuthContext";

export const SIDEBAR_OPEN_KEY = "dosaclick.sidebar.openCategories";
export const SIDEBAR_OPEN_SUBGROUPS_KEY = "dosaclick.sidebar.openSubgroups";

const SIDEBAR_GROUP_ORDER = ["Buy PIN", "We do it"];

const slugify = (value) =>
  String(value || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

export const getSubgroupKey = (categoryId, subgroupLabel) =>
  `${categoryId}:${slugify(subgroupLabel)}`;

const toSubgroupDomId = (subgroupKey) =>
  `sidebar-subgroup-${String(subgroupKey).replace(/:/g, "--")}`;

const ALL_SUBGROUP_KEYS = new Set(
  services
    .filter((service) => service.subgroup)
    .map((service) => getSubgroupKey(service.category, service.subgroup)),
);

const buildSubgroupsForCategory = (category, list = []) => {
  const buckets = new Map();
  const ungrouped = [];
  const declared = Array.isArray(category?.subgroups) ? category.subgroups : [];
  const declaredMeta = new Map(declared.map((entry) => [entry.label, entry]));

  list.forEach((service) => {
    const label = service.subgroup;
    if (!label) {
      ungrouped.push(service);
      return;
    }
    if (!buckets.has(label)) {
      const meta = declaredMeta.get(label);
      buckets.set(label, {
        key: getSubgroupKey(category.id, label),
        label,
        icon: meta?.icon || service.icon,
        services: [],
      });
    }
    buckets.get(label).services.push(service);
  });

  const orderIndex = new Map(
    declared.map((entry, index) => [entry.label, index]),
  );
  const subgroups = [...buckets.values()].sort((left, right) => {
    const leftIndex = orderIndex.has(left.label)
      ? orderIndex.get(left.label)
      : declared.length;
    const rightIndex = orderIndex.has(right.label)
      ? orderIndex.get(right.label)
      : declared.length;
    return leftIndex - rightIndex;
  });

  return { subgroups, ungrouped };
};

const groupServicesForSidebar = (list = []) => {
  const groups = new Map();
  list.forEach((service) => {
    const label = service.sidebarGroup || "Other";
    if (!groups.has(label)) groups.set(label, []);
    groups.get(label).push(service);
  });
  return [...groups.entries()]
    .map(([label, groupServices]) => ({ label, services: groupServices }))
    .sort((left, right) => {
      const leftIndex = SIDEBAR_GROUP_ORDER.indexOf(left.label);
      const rightIndex = SIDEBAR_GROUP_ORDER.indexOf(right.label);
      return (
        (leftIndex === -1 ? SIDEBAR_GROUP_ORDER.length : leftIndex) -
        (rightIndex === -1 ? SIDEBAR_GROUP_ORDER.length : rightIndex)
      );
    });
};

const readOpenCategories = () => {
  try {
    if (typeof localStorage === "undefined") return [];
    const raw = localStorage.getItem(SIDEBAR_OPEN_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((id) => categories.some((category) => category.id === id));
  } catch {
    return [];
  }
};

const writeOpenCategories = (ids) => {
  try {
    if (typeof localStorage === "undefined") return;
    localStorage.setItem(SIDEBAR_OPEN_KEY, JSON.stringify(ids));
  } catch {
    // Ignore storage errors (private mode, quota, etc.).
  }
};

const readOpenSubgroups = () => {
  try {
    if (typeof localStorage === "undefined") return [];
    const raw = localStorage.getItem(SIDEBAR_OPEN_SUBGROUPS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((key) => ALL_SUBGROUP_KEYS.has(key));
  } catch {
    return [];
  }
};

const writeOpenSubgroups = (keys) => {
  try {
    if (typeof localStorage === "undefined") return;
    localStorage.setItem(SIDEBAR_OPEN_SUBGROUPS_KEY, JSON.stringify(keys));
  } catch {
    // Ignore storage errors (private mode, quota, etc.).
  }
};

export const Sidebar = forwardRef(({ collapsed, onNavigate }, ref) => {
  const { currentUser, logout } = useAuth();
  const api = useContext(ApiContext);
  const availability = useServiceAvailability();
  const location = useLocation();
  const role = currentUser?.role || "user";
  const isTeamRole = role === "admin" || role === "staff";
  const teamLinks =
    role === "admin"
      ? [
          { to: "/admin", label: "Overview", icon: LayoutDashboard, end: true },
          { to: "/admin/requests", label: "Requests", icon: List },
          { to: "/admin/bulk-jobs", label: "Bulk Jobs", icon: List },
          { to: "/admin/pin-stock", label: "PIN Stock", icon: KeyRound },
          { to: "/admin/forms", label: "Forms", icon: FileText },
          { to: "/admin/users", label: "Users", icon: Users },
          { to: "/admin/staff", label: "Staff", icon: User },
          { to: "/admin/wallet", label: "Wallet & Refunds", icon: Wallet },
          { to: "/admin/services", label: "Services & Prices", icon: Settings },
          { to: "/admin/audit", label: "Audit Log", icon: FileText },
          { to: "/account", label: "Account", icon: User },
        ]
      : role === "staff"
        ? [
            { to: "/staff", label: "Queue", icon: LayoutDashboard, end: true },
            { to: "/account", label: "Account", icon: User },
          ]
        : [];

  const activeService = getServiceByRoute(location.pathname);
  const activeCategoryId = activeService?.category || null;
  const activeSubgroupKey =
    activeService?.category && activeService?.subgroup
      ? getSubgroupKey(activeService.category, activeService.subgroup)
      : null;

  const [query, setQuery] = useState("");
  const [programmeForms, setProgrammeForms] = useState([]);
  const [openCategories, setOpenCategories] = useState(() => {
    const stored = readOpenCategories();
    if (activeCategoryId && !stored.includes(activeCategoryId)) {
      return [...stored, activeCategoryId];
    }
    return stored;
  });
  const [openSubgroups, setOpenSubgroups] = useState(() => {
    const stored = readOpenSubgroups();
    if (activeSubgroupKey && !stored.includes(activeSubgroupKey)) {
      return [...stored, activeSubgroupKey];
    }
    return stored;
  });

  const get = api?.get;

  useEffect(() => {
    let active = true;
    if (isTeamRole || !get) {
      setProgrammeForms((previous) => (previous.length ? [] : previous));
      return undefined;
    }
    Promise.resolve(get("/forms"))
      .then((response) => {
        if (!active) return;
        const openForms = (Array.isArray(response?.forms) ? response.forms : [])
          .filter((form) => form?.status === "open" && form?.slug)
          .map((form) => ({
            id: form.id || form.slug,
            slug: form.slug,
            title: form.title || form.slug,
          }));
        setProgrammeForms(openForms);
      })
      .catch(() => {
        if (active) {
          setProgrammeForms((previous) => (previous.length ? [] : previous));
        }
      });
    return () => {
      active = false;
    };
  }, [get, isTeamRole, location.pathname]);

  // Auto-expand (and remember) the category and subgroup for the active route.
  useEffect(() => {
    if (!activeCategoryId) return;
    setOpenCategories((previous) => {
      const next = previous.includes(activeCategoryId)
        ? previous
        : [...previous, activeCategoryId];
      const stored = readOpenCategories();
      if (!stored.includes(activeCategoryId)) {
        writeOpenCategories([...stored, activeCategoryId]);
      }
      return next;
    });
  }, [activeCategoryId]);

  useEffect(() => {
    if (!activeSubgroupKey) return;
    setOpenSubgroups((previous) => {
      const next = previous.includes(activeSubgroupKey)
        ? previous
        : [...previous, activeSubgroupKey];
      const stored = readOpenSubgroups();
      if (!stored.includes(activeSubgroupKey)) {
        writeOpenSubgroups([...stored, activeSubgroupKey]);
      }
      return next;
    });
  }, [activeSubgroupKey]);

  const toggleCategory = (categoryId) => {
    setOpenCategories((previous) => {
      const next = previous.includes(categoryId)
        ? previous.filter((id) => id !== categoryId)
        : [...previous, categoryId];
      writeOpenCategories(next);
      return next;
    });
  };

  const toggleSubgroup = (subgroupKey) => {
    setOpenSubgroups((previous) => {
      const next = previous.includes(subgroupKey)
        ? previous.filter((key) => key !== subgroupKey)
        : [...previous, subgroupKey];
      writeOpenSubgroups(next);
      return next;
    });
  };

  // Role gating still decides which services each user sees.
  const roleCategories = useMemo(
    () =>
      categories
        .map((category) => ({
          ...category,
          services: services.filter(
            (service) =>
              service.category === category.id &&
              canAccessService(service, currentUser),
          ),
        }))
        .filter((category) => category.services.length > 0),
    [currentUser],
  );

  const normalizedQuery = query.trim().toLowerCase();

  const visibleCategories = useMemo(() => {
    if (!normalizedQuery) return roleCategories;

    return roleCategories
      .map((category) => ({
        ...category,
        services: category.services.filter((service) =>
          [
            service.name,
            service.description,
            service.subgroup,
            category.label,
          ].some((text) =>
            String(text || "")
              .toLowerCase()
              .includes(normalizedQuery),
          ),
        ),
      }))
      .filter((category) => category.services.length > 0);
  }, [normalizedQuery, roleCategories]);

  const visibleProgrammeForms = useMemo(() => {
    if (!normalizedQuery) return programmeForms;
    return programmeForms.filter((form) =>
      [form.title, form.slug].some((text) =>
        String(text || "")
          .toLowerCase()
          .includes(normalizedQuery),
      ),
    );
  }, [normalizedQuery, programmeForms]);

  const renderCollapsedService = (service) => {
    const Icon = service.icon;
    const available = isServiceAvailable(service, availability);
    const reason = getDisabledReason(service, availability);

    if (!available) {
      return (
        <button
          key={service.id}
          type="button"
          disabled
          aria-disabled="true"
          aria-label={service.name}
          title={`${service.name} — ${reason}`}
          className="grid size-10 place-items-center rounded-xl text-muted/60 md:mx-auto"
        >
          <Icon size={18} />
        </button>
      );
    }

    return (
      <NavLink
        key={service.id}
        to={service.route}
        onClick={onNavigate}
        aria-label={service.name}
        title={service.name}
        className={({ isActive }) =>
          cn(
            "grid size-10 place-items-center rounded-xl transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-surface md:mx-auto",
            isActive
              ? "bg-accent text-white shadow-lg shadow-accent/20"
              : "text-muted hover:bg-surface-2 hover:text-ink",
          )
        }
      >
        <Icon size={18} />
      </NavLink>
    );
  };

  const renderServiceItem = (service, { nested = false } = {}) => {
    const Icon = service.icon;
    const available = isServiceAvailable(service, availability);
    const reason = getDisabledReason(service, availability);

    if (!available) {
      return (
        <button
          key={service.id}
          type="button"
          disabled
          aria-disabled="true"
          title={`${service.name} — ${reason}`}
          className={cn(
            "flex w-full cursor-not-allowed items-start rounded-xl text-left font-medium text-muted/65",
            nested
              ? "gap-2 px-2.5 py-1.5 text-[13px]"
              : "gap-2.5 px-3 py-2 text-sm",
          )}
        >
          <Icon
            size={nested ? 15 : 18}
            className="mt-0.5 flex-shrink-0 opacity-60"
          />
          <span className="min-w-0 flex-1">
            <span className={cn("block", nested ? "leading-snug" : "truncate")}>
              {service.name}
            </span>
            <span className="mt-1 inline-flex rounded-full border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-semibold leading-none text-amber-400">
              {reason}
            </span>
          </span>
        </button>
      );
    }

    return (
      <NavLink
        key={service.id}
        to={service.route}
        onClick={onNavigate}
        aria-label={service.name}
        className={({ isActive }) =>
          cn(
            "group flex w-full items-center rounded-xl font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-surface",
            nested
              ? "gap-2 px-2.5 py-1.5 text-[13px]"
              : "gap-2.5 px-3 py-2 text-sm",
            isActive
              ? "bg-accent text-white shadow-lg shadow-accent/20"
              : "text-muted hover:bg-surface-2 hover:text-ink",
          )
        }
      >
        <Icon
          size={nested ? 15 : 18}
          className="flex-shrink-0"
        />
        <span
          className={cn("min-w-0 flex-1", nested ? "leading-snug" : "truncate")}
        >
          {service.name}
        </span>
        {service.badge && (
          <span className="flex-shrink-0 rounded-full border border-accent/30 bg-accent/10 px-1.5 py-0.5 text-[10px] font-semibold leading-none text-accent">
            {service.badge}
          </span>
        )}
      </NavLink>
    );
  };

  const renderTeamItem = (item) => {
    const Icon = item.icon;
    return (
      <NavLink
        key={item.to}
        to={item.to}
        end={item.end}
        onClick={onNavigate}
        aria-label={item.label}
        title={collapsed ? item.label : undefined}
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
        <Icon size={20} className="flex-shrink-0" />
        {!collapsed && <span className="truncate">{item.label}</span>}
      </NavLink>
    );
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
          <p className="sidebar-group-title">
            {role === "admin" ? "Administration" : role === "staff" ? "Staff" : "Workspace"}
          </p>
        )}
      </div>

      {!collapsed && !isTeamRole && (
        <div className="w-full px-3 pt-2">
          <div className="relative">
            <Search
              size={15}
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted"
            />
            <input
              type="search"
              aria-label="Search services"
              placeholder="Search services..."
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              className="h-10 w-full rounded-xl border border-line bg-app pl-9 pr-9 text-sm text-ink placeholder:text-muted focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/40"
            />
            {query && (
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => setQuery("")}
                className="absolute right-2 top-1/2 grid size-6 -translate-y-1/2 place-items-center rounded-lg text-muted hover:bg-surface-2 hover:text-ink"
              >
                <X size={14} />
              </button>
            )}
          </div>
        </div>
      )}

      <nav
        aria-label="Workspace navigation"
        className={cn(
          "flex w-full flex-1 flex-col gap-1 overflow-y-auto overflow-x-hidden px-2 py-3 [scrollbar-width:_thin]",
          collapsed && "md:items-center",
        )}
      >
        {isTeamRole && teamLinks.map(renderTeamItem)}
        {!isTeamRole && (
          <>
        <NavLink
          to="/"
          end
          onClick={onNavigate}
          aria-label="Dashboard"
          title={collapsed ? "Dashboard" : undefined}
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
          <LayoutDashboard
            size={20}
            className="flex-shrink-0"
          />
          {!collapsed && <span className="truncate">Dashboard</span>}
        </NavLink>

        {!collapsed && visibleProgrammeForms.length > 0 && (
          <div className="mt-2 w-full" aria-label="Programmes">
            <p className="px-3 py-2 text-[11px] font-semibold uppercase tracking-[0.16em] text-muted">
              Programmes
            </p>
            <div className="ml-3 space-y-0.5 border-l border-line/70 pl-2">
              {visibleProgrammeForms.map((form) => (
                <NavLink
                  key={form.id}
                  to={`/forms/${encodeURIComponent(form.slug)}`}
                  onClick={onNavigate}
                  aria-label={form.title}
                  className={({ isActive }) =>
                    cn(
                      "group flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-surface",
                      isActive
                        ? "bg-accent text-white shadow-lg shadow-accent/20"
                        : "text-muted hover:bg-surface-2 hover:text-ink",
                    )
                  }
                >
                  <FileText size={16} className="flex-shrink-0" />
                  <span className="min-w-0 flex-1 truncate">{form.title}</span>
                </NavLink>
              ))}
            </div>
          </div>
        )}

        {collapsed
          ? roleCategories.map((category) => {
              const CategoryIcon = category.icon;
              return (
                <div
                  key={category.id}
                  className="flex w-full flex-col items-center gap-1 pt-2"
                >
                  <span
                    title={category.label}
                    aria-label={category.label}
                    className="grid size-7 place-items-center rounded-lg text-muted/70"
                  >
                    <CategoryIcon size={15} />
                  </span>
                  <div className="flex w-full flex-col items-center gap-1">
                    {category.services.map(renderCollapsedService)}
                  </div>
                </div>
              );
            })
          : visibleCategories.map((category) => {
              const CategoryIcon = category.icon;
              const isOpen =
                Boolean(normalizedQuery) ||
                openCategories.includes(category.id);

              return (
                <div
                  key={category.id}
                  className="w-full"
                >
                  <button
                    type="button"
                    onClick={() => toggleCategory(category.id)}
                    aria-expanded={isOpen}
                    aria-controls={`sidebar-category-${category.id}`}
                    aria-label={category.label}
                    className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-[11px] font-semibold uppercase tracking-[0.16em] text-muted transition-colors hover:bg-surface-2/60 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
                  >
                    <CategoryIcon
                      size={15}
                      className="flex-shrink-0"
                    />
                    <span className="min-w-0 flex-1 truncate text-left">
                      {category.label.toUpperCase()}
                    </span>
                    <ChevronDown
                      size={14}
                      className={cn(
                        "flex-shrink-0 transition-transform",
                        isOpen && "rotate-180",
                      )}
                    />
                  </button>

                  {isOpen && (
                    <div
                      id={`sidebar-category-${category.id}`}
                      className="ml-3 mt-0.5 space-y-1 border-l border-line/70 pl-2"
                    >
                      {(() => {
                        const { subgroups, ungrouped } =
                          buildSubgroupsForCategory(
                            category,
                            category.services,
                          );
                        return (
                          <>
                            {subgroups.map((subgroup) => {
                              const SubgroupIcon = subgroup.icon;
                              const isSubgroupOpen =
                                Boolean(normalizedQuery) ||
                                openSubgroups.includes(subgroup.key);
                              const hasActiveChild =
                                activeSubgroupKey === subgroup.key;
                              const domId = toSubgroupDomId(subgroup.key);

                              return (
                                <div key={subgroup.key} className="w-full">
                                  <button
                                    type="button"
                                    onClick={() => toggleSubgroup(subgroup.key)}
                                    aria-expanded={isSubgroupOpen}
                                    aria-controls={domId}
                                    aria-label={subgroup.label}
                                    className={cn(
                                      "flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left text-[13px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-surface",
                                      hasActiveChild || isSubgroupOpen
                                        ? "text-ink hover:bg-surface-2/70"
                                        : "text-muted hover:bg-surface-2/60 hover:text-ink",
                                    )}
                                  >
                                    <SubgroupIcon
                                      size={16}
                                      className={cn(
                                        "flex-shrink-0",
                                        hasActiveChild
                                          ? "text-accent"
                                          : "opacity-80",
                                      )}
                                    />
                                    <span className="min-w-0 flex-1 truncate">
                                      {subgroup.label}
                                    </span>
                                    <ChevronDown
                                      size={14}
                                      className={cn(
                                        "flex-shrink-0 text-muted transition-transform",
                                        isSubgroupOpen && "rotate-180",
                                      )}
                                    />
                                  </button>

                                  {isSubgroupOpen && (
                                    <div
                                      id={domId}
                                      className="ml-3.5 mt-0.5 space-y-0.5 border-l border-line/70 pl-2"
                                    >
                                      {subgroup.services.map((service) =>
                                        renderServiceItem(service, {
                                          nested: true,
                                        }),
                                      )}
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                            {ungrouped.length > 0 &&
                              groupServicesForSidebar(ungrouped).map(
                                (group) => (
                                  <div
                                    key={group.label}
                                    className="space-y-0.5"
                                  >
                                    <p className="px-3 pb-0.5 pt-1 text-[10px] font-semibold uppercase tracking-[0.14em] text-muted/80">
                                      {group.label}
                                    </p>
                                    {group.services.map((service) =>
                                      renderServiceItem(service),
                                    )}
                                  </div>
                                ),
                              )}
                          </>
                        );
                      })()}
                    </div>
                  )}
                </div>
              );
            })}

        {!collapsed &&
          normalizedQuery &&
          visibleCategories.length === 0 &&
          visibleProgrammeForms.length === 0 && (
            <p className="px-3 py-4 text-sm text-muted">No services found.</p>
          )}
          </>
        )}
      </nav>

      <div className="w-full border-t border-line p-3">
        <button
          type="button"
          onClick={logout}
          aria-label="Sign out"
          title={collapsed ? "Sign out" : undefined}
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
