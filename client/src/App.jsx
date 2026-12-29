import {
    createBrowserRouter,
    Navigate,
    Outlet,
    RouterProvider,
} from "react-router-dom";
import { ToastContainer } from "react-toastify";

import { ThemeProvider } from "@/contexts/theme-context";
import { ProtectedRoute } from "@/contexts/ProtectedRoute";
import { useAuth } from "@/contexts/AuthContext";
import { ALL_ROLES as SERVICE_ALL_ROLES, TEAM_ROLES } from "@/config/services";
import { getRoleHomePath } from "@/utils/access";
import Layout from "@/routes/layout";
import DashboardPage from "@/routes/dashboard/page";
import ReportsPage from "@/routes/reports/page";
import UnauthorizedPage from "@/routes/unauthorized/page";
import ProfilePage from "@/routes/profile/page";
import UsersPage from "@/routes/users/page";
import LoginPage from "@/routes/auth/Login";
import ForgotPasswordPage from "@/routes/auth/ForgotPassword";
import SignupPage from "@/routes/auth/Signup";
import VerifyEmailPage from "@/routes/auth/VerifyEmail";
import ResetPasswordPage from "@/routes/auth/ResetPassword";
import {
    serviceRoutes,
    serviceUnavailableRoute,
} from "@/routes/serviceRoutes";
import StaffQueuePage from "@/routes/staff/queue";
import ProgrammeFormPage from "@/routes/forms/ProgrammeFormPage";
import AdminDashboardPage, {
    AdminAuditPage,
    AdminBulkJobsPage,
    AdminFormsPage,
    AdminOverviewPage,
    AdminPinStockPage,
    AdminRequestsPage,
    AdminServicesPage,
    AdminStaffPage,
    AdminUsersPage,
    AdminWalletPage,
} from "@/routes/admin/dashboard";
import AccountPage from "@/routes/account/page";

const ALL_ROLES = SERVICE_ALL_ROLES;

export const RoleLanding = () => {
    const { currentUser } = useAuth();

    if (currentUser?.role !== "user") {
        return <Navigate to={getRoleHomePath(currentUser?.role)} replace />;
    }
    return <DashboardPage />;
};

export const appRoutes = [
        {
            path: "/login",
            element: <LoginPage />,
        },
        {
            path: "/auth/signup",
            element: <SignupPage />,
        },
        {
            path: "/auth/verify-email",
            element: <VerifyEmailPage />,
        },
        {
            path: "/auth/forgot-password",
            element: <ForgotPasswordPage />,
        },
        {
            path: "/auth/reset-password",
            element: <ResetPasswordPage />,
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
                            <RoleLanding />
                        </ProtectedRoute>
                    ),
                },
                ...serviceRoutes,
                serviceUnavailableRoute,
                {
                    path: "forms/:slug",
                    element: (
                        <ProtectedRoute allowedRoles={ALL_ROLES}>
                            <ProgrammeFormPage />
                        </ProtectedRoute>
                    ),
                },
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
                    path: "settings",
                    element: <Navigate to="/account" replace />,
                },
                {
                    path: "users",
                    element: (
                        <ProtectedRoute allowedRoles={TEAM_ROLES}>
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
                    path: "admin",
                    element: (
                        <ProtectedRoute allowedRoles={["admin"]}>
                            <AdminDashboardPage />
                        </ProtectedRoute>
                    ),
                    children: [
                        { index: true, element: <AdminOverviewPage /> },
                        { path: "requests", element: <AdminRequestsPage /> },
                        { path: "bulk-jobs", element: <AdminBulkJobsPage /> },
                        { path: "pin-stock", element: <AdminPinStockPage /> },
                        { path: "forms", element: <AdminFormsPage /> },
                        { path: "users", element: <AdminUsersPage /> },
                        { path: "staff", element: <AdminStaffPage /> },
                        { path: "wallet", element: <AdminWalletPage /> },
                        { path: "services", element: <AdminServicesPage /> },
                        { path: "audit", element: <AdminAuditPage /> },
                    ],
                },
                {
                    path: "staff",
                    element: (
                        <ProtectedRoute allowedRoles={TEAM_ROLES}>
                            <Outlet />
                        </ProtectedRoute>
                    ),
                    children: [
                        { index: true, element: <StaffQueuePage /> },
                        { path: "queue", element: <Navigate to="/staff" replace /> },
                    ],
                },
                {
                    path: "account",
                    element: (
                        <ProtectedRoute allowedRoles={ALL_ROLES}>
                            <AccountPage />
                        </ProtectedRoute>
                    ),
                },
            ],
        },
        {
            path: "*",
            element: <Navigate to="/" replace />,
        },
    ];

function App() {
    const router = createBrowserRouter(appRoutes);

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
