import { createBrowserRouter, RouterProvider, Navigate } from "react-router-dom";
import { ToastContainer } from "react-toastify";

import { ThemeProvider } from "@/contexts/theme-context";
import { ProtectedRoute } from "@/contexts/ProtectedRoute";
import Layout from "@/routes/layout";
import DashboardPage from "@/routes/dashboard/page";
import ReportsPage from "@/routes/reports/page";
import UnauthorizedPage from "@/routes/unauthorized/page";
import NotificationsPage from "@/routes/notifications/page";
import ProfilePage from "@/routes/profile/page";
import SettingsPage from "@/routes/settings/page";
import UsersPage from "@/routes/users/page";
import ManagersListPage from "@/routes/managersList";
import CreateManagerPage from "@/routes/create-manager-arena/page";
import SavedPasswordsPage from "@/routes/saved-passwords/page";
import TransactionsPage from "@/routes/transactions/page";
import {
    serviceRoutes,
    serviceUnavailableRoute,
} from "@/routes/serviceRoutes";

const ALL_ROLES = ["arena_owner", "arena_manager", "arena_staff", "superadmin"];
const TEAM_ROLES = ["arena_owner", "arena_manager", "superadmin"];

function App() {
    const router = createBrowserRouter([
        {
            path: "/login",
            element: <Navigate to="/" replace />,
        },
        {
            path: "/forgot-password",
            element: <Navigate to="/" replace />,
        },
        {
            path: "/unauthorized",
            element: <UnauthorizedPage />,
        },
        {
            path: "/",
            element: <Layout />,
            children: [
                {
                    index: true,
                    element: (
                        <ProtectedRoute allowedRoles={ALL_ROLES}>
                            <DashboardPage />
                        </ProtectedRoute>
                    ),
                },
                ...serviceRoutes,
                serviceUnavailableRoute,
                {
                    path: "verification",
                    element: <Navigate to="/verification/nin" replace />,
                },
                {
                    path: "data-bundles",
                    element: <Navigate to="/data-services" replace />,
                },
                {
                    path: "airtime",
                    element: <Navigate to="/data-services" replace />,
                },
                {
                    path: "reports",
                    element: (
                        <ProtectedRoute allowedRoles={TEAM_ROLES}>
                            <ReportsPage />
                        </ProtectedRoute>
                    ),
                },
                {
                    path: "notifications",
                    element: (
                        <ProtectedRoute allowedRoles={ALL_ROLES}>
                            <NotificationsPage />
                        </ProtectedRoute>
                    ),
                },
                {
                    path: "settings",
                    element: (
                        <ProtectedRoute allowedRoles={["arena_manager", "superadmin"]}>
                            <SettingsPage />
                        </ProtectedRoute>
                    ),
                },
                {
                    path: "users",
                    element: (
                        <ProtectedRoute allowedRoles={["arena_manager"]} staffRoles={["manager"]}>
                            <UsersPage />
                        </ProtectedRoute>
                    ),
                },
                {
                    path: "profile",
                    element: (
                        <ProtectedRoute allowedRoles={ALL_ROLES}>
                            <ProfilePage />
                        </ProtectedRoute>
                    ),
                },
                {
                    path: "managers-list",
                    element: (
                        <ProtectedRoute allowedRoles={["superadmin"]}>
                            <ManagersListPage />
                        </ProtectedRoute>
                    ),
                },
                {
                    path: "create-manager-arena",
                    element: (
                        <ProtectedRoute allowedRoles={["superadmin"]}>
                            <CreateManagerPage />
                        </ProtectedRoute>
                    ),
                },
                {
                    path: "saved-passwords",
                    element: (
                        <ProtectedRoute allowedRoles={["superadmin"]}>
                            <SavedPasswordsPage />
                        </ProtectedRoute>
                    ),
                },
                {
                    path: "transactions",
                    element: (
                        <ProtectedRoute allowedRoles={["superadmin"]}>
                            <TransactionsPage />
                        </ProtectedRoute>
                    ),
                },
            ],
        },
        {
            path: "*",
            element: <Navigate to="/" replace />,
        },
    ]);

    return (
        <ThemeProvider
            storageKey="theme"
            defaultTheme="dark"
        >
            <ToastContainer />
            <RouterProvider router={router} />
        </ThemeProvider>
    );
}

export default App;
