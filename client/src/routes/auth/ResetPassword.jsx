import { useState, useEffect } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { toast } from "react-toastify";
import { useApi } from "@/contexts/ApiContext";
import { Lock, Mail, ArrowLeft } from "lucide-react";

export default function ResetPasswordPage() {
  const { post } = useApi();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  const [formData, setFormData] = useState({
    token: searchParams.get("token") || "",
    password: "",
    confirmPassword: "",
  });
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  useEffect(() => {
    const urlToken = searchParams.get("token");
    if (urlToken) setFormData((prev) => ({ ...prev, token: urlToken }));
  }, [searchParams]);

  const handleChange = (e) => {
    setFormData({ ...formData, [e.target.name]: e.target.value });
    setError(null);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError(null);

    if (formData.password !== formData.confirmPassword) {
      setError("Passwords do not match.");
      return;
    }

    const weakPasswords = ["password", "12345678", "qwerty123", "admin"];
    if (formData.password.length < 8) {
      setError("Password must be at least 8 characters.");
      return;
    }
    if (weakPasswords.includes(formData.password.toLowerCase())) {
      setError("Password is too common.");
      return;
    }

    setLoading(true);
    try {
      const response = await post(
        "/auth/reset-password",
        { token: formData.token, password: formData.password },
        { auth: false },
      );
      if (response?.success) {
        toast.success("Password reset successfully. You can now log in.");
        navigate("/login");
      }
    } catch (err) {
      setError(err?.message || "Invalid or expired reset token.");
      toast.error(err?.message || "Invalid or expired reset token.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-100 dark:bg-slate-900">
      <div className="card w-full max-w-md">
        <div className="card-header justify-center">
          <h1 className="title">Reset password</h1>
          <p className="text-sm text-muted">Enter your new password</p>
        </div>
        <form onSubmit={handleSubmit} className="card-body space-y-4">
          {error && <div className="text-red-500 text-sm">{error}</div>}
          <div className="flex items-center gap-3">
            <div className="rounded-lg bg-blue-500/10 p-2 text-blue-600 dark:bg-blue-500/20 dark:text-blue-400">
              <Lock size={20} />
            </div>
            <input
              type={showPassword ? "text" : "password"}
              name="password"
              placeholder="New password"
              value={formData.password}
              onChange={handleChange}
              className="w-full h-10 rounded-lg border border-slate-300 px-3 text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-50 focus:border-blue-500 dark:focus:border-blue-600 outline-none"
              required
              minLength={8}
            />
            <button
              type="button"
              onClick={() => setShowPassword(!showPassword)}
              className="text-muted hover:text-ink"
              aria-label={showPassword ? "Hide password" : "Show password"}
            >
              {showPassword ? "🙈" : "👁"}
            </button>
          </div>
          <div className="flex items-center gap-3">
            <div className="rounded-lg bg-blue-500/10 p-2 text-blue-600 dark:bg-blue-500/20 dark:text-blue-400">
              <Lock size={20} />
            </div>
            <input
              type={showPassword ? "text" : "password"}
              name="confirmPassword"
              placeholder="Confirm new password"
              value={formData.confirmPassword}
              onChange={handleChange}
              className="w-full h-10 rounded-lg border border-slate-300 px-3 text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-50 focus:border-blue-500 dark:focus:border-blue-600 outline-none"
              required
              minLength={8}
            />
          </div>
          <button
            type="submit"
            disabled={loading}
            className="w-full h-10 rounded-lg bg-blue-500 text-white font-medium hover:bg-blue-600 transition-colors disabled:opacity-50"
          >
            {loading ? "Resetting..." : "Reset password"}
          </button>
        </form>
        <div className="text-center mt-6 text-sm text-gray-500">
          Remember your password?{" "}
          <a href="/login" className="text-blue-500 hover:underline">
            Log in
          </a>
        </div>
      </div>
    </div>
  );
}
