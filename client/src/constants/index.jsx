import {
    BarChart3,
    Bell,
    FileText,
    Home,
    Key,
    Settings,
    UserCheck,
    UserPlus,
    Users,
} from "lucide-react";

const ALL_ROLES = ["arena_owner", "arena_manager", "arena_staff", "superadmin"];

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
