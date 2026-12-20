import { createBrowserRouter, RouterProvider, Navigate } from "react-router-dom";
import { ToastContainer } from "react-toastify";

import { ThemeProvider } from "@/contexts/theme-context";
import { ProtectedRoute } from "@/contexts/ProtectedRoute";
import { ALL_ROLES as SERVICE_ALL_ROLES, TEAM_ROLES } from "@/config/services";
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
import AdminDashboardPage from "@/routes/admin/dashboard";
import AccountPage from "@/routes/account/page";

const ALL_ROLES = SERVICE_ALL_ROLES;

function App() {
    const router = createBrowserRouter([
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
                    path: "staff/queue",
                    element: (
                        <ProtectedRoute allowedRoles={TEAM_ROLES}>
                            <StaffQueuePage />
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
