import {
    BarChart3,
    Bell,
    Database,
    FileText,
    History,
    Home,
    Key,
    LayoutDashboard,
    MessageSquare,
    Settings,
    ShieldCheck,
    Smartphone,
    UserCheck,
    UserPlus,
    Users,
    Wallet,
} from "lucide-react";

const ALL_ROLES = ["arena_owner", "arena_manager", "arena_staff", "superadmin"];
const TEAM_ROLES = ["arena_owner", "arena_manager", "superadmin"];

/**
 * Primary workspace navigation used by the restyled sidebar.
 * Each entry is filtered through the same role/staffRole access helper as the
 * legacy management links so guards continue to decide what each role sees.
 */
export const workspaceNav = [
    {
        label: "Dashboard",
        icon: LayoutDashboard,
        path: "/",
        roles: ALL_ROLES,
    },
    {
        label: "Verification",
        icon: ShieldCheck,
        path: "/verification",
        roles: ALL_ROLES,
        children: [
            { label: "NIN", path: "/verification/nin" },
            { label: "BVN", path: "/verification/bvn" },
            { label: "Phone", path: "/verification/phone" },
        ],
    },
    {
        label: "Data Bundles",
        icon: Database,
        path: "/data-bundles",
        roles: ALL_ROLES,
    },
    {
        label: "Airtime",
        icon: Smartphone,
        path: "/airtime",
        roles: ALL_ROLES,
    },
    {
        label: "Wallet",
        icon: Wallet,
        path: "/wallet",
        roles: ALL_ROLES,
    },
    {
        label: "History",
        icon: History,
        path: "/history",
        roles: ALL_ROLES,
    },
    {
        label: "Team Management",
        icon: Users,
        path: "/team",
        roles: TEAM_ROLES,
    },
    {
        label: "Feedback",
        icon: MessageSquare,
        path: "/feedback",
        roles: ALL_ROLES,
    },
];

/**
 * Home-page quick actions. Filtered by role so, for example, staff do not see
 * Team Management.
 */
export const quickActions = [
    {
        title: "Identity Verification",
        subtitle: "NIN, phone & BVN",
        icon: ShieldCheck,
        path: "/verification",
        roles: ALL_ROLES,
    },
    {
        title: "Data Bundles",
        subtitle: "Buy data for any network",
        icon: Database,
        path: "/data-bundles",
        roles: ALL_ROLES,
    },
    {
        title: "Airtime",
        subtitle: "Top up any phone number",
        icon: Smartphone,
        path: "/airtime",
        roles: ALL_ROLES,
    },
    {
        title: "Wallet",
        subtitle: "Fund & view balance",
        icon: Wallet,
        path: "/wallet",
        roles: ALL_ROLES,
    },
    {
        title: "History",
        subtitle: "Re-download past jobs",
        icon: History,
        path: "/history",
        roles: ALL_ROLES,
    },
    {
        title: "Team Management",
        subtitle: "Manage staff accounts",
        icon: Users,
        path: "/team",
        roles: TEAM_ROLES,
    },
    {
        title: "Feedback",
        subtitle: "Suggestions & complaints",
        icon: MessageSquare,
        path: "/feedback",
        roles: ALL_ROLES,
    },
];

/**
 * Legacy management navigation kept for the existing routes and access tests.
 */
export const navbarLinks = [
    {
        title: "Dashboard",
        links: [
            {
                label: "Dashboard",
                icon: Home,
                path: "/",
                roles: ALL_ROLES,
            },
            {
                label: "Reports",
                icon: BarChart3,
                path: "/reports",
                roles: ["arena_owner", "superadmin", "arena_manager"],
            },
            {
                label: "Notifications",
                icon: Bell,
                path: "/notifications",
                roles: ALL_ROLES,
            },
        ],
    },
    {
        title: "Management",
        links: [
            {
                label: "Create Manager",
                icon: UserPlus,
                path: "/create-manager-arena",
                roles: ["superadmin"],
            },
            {
                label: "Managers",
                icon: Users,
                path: "/managers-list",
                roles: ["superadmin"],
            },
            {
                label: "Saved Passwords",
                icon: Key,
                path: "/saved-passwords",
                roles: ["superadmin"],
            },
            {
                label: "Transactions",
                icon: FileText,
                path: "/transactions",
                roles: ["superadmin"],
            },
        ],
    },
    {
        title: "Operations",
        links: [
            {
                label: "Staff Management",
                icon: Users,
                path: "/users",
                roles: ["arena_manager"],
                staffRoles: ["manager"],
            },
        ],
    },
    {
        title: "Profile",
        links: [
            {
                label: "Profile",
                icon: UserCheck,
                path: "/profile",
                roles: ALL_ROLES,
            },
        ],
    },
    {
        title: "Settings",
        links: [
            {
                label: "Settings",
                icon: Settings,
                path: "/settings",
                roles: ["arena_manager", "superadmin"],
            },
        ],
    },
];
