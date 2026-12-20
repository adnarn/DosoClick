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
import PlaceholderPage from "@/routes/placeholder/page";

const ALL_ROLES = ["arena_owner", "arena_manager", "arena_staff", "superadmin"];
const TEAM_ROLES = ["arena_owner", "arena_manager", "superadmin"];

const verificationLinks = [
  {
    label: "NIN",
    to: "/verification/nin",
    description: "National Identity Number",
  },
  {
    label: "BVN",
    to: "/verification/bvn",
    description: "Bank Verification Number",
  },
  {
    label: "Phone",
    to: "/verification/phone",
    description: "Phone number verification",
  },
];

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
                {
                    path: "verification",
                    element: (
                        <ProtectedRoute allowedRoles={ALL_ROLES}>
                            <PlaceholderPage
                                title="Identity Verification"
                                description="Verify your NIN, BVN and phone number."
                                links={verificationLinks}
                            />
                        </ProtectedRoute>
                    ),
                },
                {
                    path: "verification/nin",
                    element: (
                        <ProtectedRoute allowedRoles={ALL_ROLES}>
                            <PlaceholderPage
                                title="NIN Verification"
                                description="Placeholder for National Identity Number verification."
                            />
                        </ProtectedRoute>
                    ),
                },
                {
                    path: "verification/bvn",
                    element: (
                        <ProtectedRoute allowedRoles={ALL_ROLES}>
                            <PlaceholderPage
                                title="BVN Verification"
                                description="Placeholder for Bank Verification Number verification."
                            />
                        </ProtectedRoute>
                    ),
                },
                {
                    path: "verification/phone",
                    element: (
                        <ProtectedRoute allowedRoles={ALL_ROLES}>
                            <PlaceholderPage
                                title="Phone Verification"
                                description="Placeholder for phone number verification."
                            />
                        </ProtectedRoute>
                    ),
                },
                {
                    path: "data-bundles",
                    element: (
                        <ProtectedRoute allowedRoles={ALL_ROLES}>
                            <PlaceholderPage
                                title="Data Bundles"
                                description="Buy data bundles for any network."
                            />
                        </ProtectedRoute>
                    ),
                },
                {
                    path: "airtime",
                    element: (
                        <ProtectedRoute allowedRoles={ALL_ROLES}>
                            <PlaceholderPage
                                title="Airtime"
                                description="Top up airtime for any phone number."
                            />
                        </ProtectedRoute>
                    ),
                },
                {
                    path: "wallet",
                    element: (
                        <ProtectedRoute allowedRoles={ALL_ROLES}>
                            <PlaceholderPage
                                title="Wallet"
                                description="Fund your wallet and view your balance."
                            />
                        </ProtectedRoute>
                    ),
                },
                {
                    path: "history",
                    element: (
                        <ProtectedRoute allowedRoles={ALL_ROLES}>
                            <PlaceholderPage
                                title="History"
                                description="Re-download past jobs and view previous transactions."
                            />
                        </ProtectedRoute>
                    ),
                },
                {
                    path: "team",
                    element: (
                        <ProtectedRoute allowedRoles={TEAM_ROLES}>
                            <UsersPage />
                        </ProtectedRoute>
                    ),
                },
                {
                    path: "feedback",
                    element: (
                        <ProtectedRoute allowedRoles={ALL_ROLES}>
                            <PlaceholderPage
                                title="Feedback"
                                description="Share suggestions or report a complaint."
                            />
                        </ProtectedRoute>
                    ),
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
