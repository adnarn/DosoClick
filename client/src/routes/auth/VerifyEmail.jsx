import { useState, useEffect } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { toast } from "react-toastify";
import { useApi } from "@/contexts/ApiContext";
import { Mail, CheckCircle2, Loader2 } from "lucide-react";

export default function VerifyEmailPage() {
  const { post } = useApi();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  const [token, setToken] = useState(searchParams.get("token") || "");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [verified, setVerified] = useState(false);

  useEffect(() => {
    const urlToken = searchParams.get("token");
    if (urlToken && !loading && !verified) {
      setToken(urlToken);
      handleSubmitToken();
    }
  }, [searchParams, loading, verified]);

  const handleChange = (e) => {
    setToken(e.target.value);
    setError(null);
  };

  const handleSubmitToken = async (e) => {
    if (e) e.preventDefault();
    if (!token) {
      setError("Please enter your verification code.");
      return;
    }

    setLoading(true);
    setError(null);

    try {
      const response = await post("/auth/verify-email", { token }, { auth: false });
      if (response?.success) {
        setVerified(true);
        toast.success("Email verified successfully. You can now log in.");
      }
    } catch (err) {
      setError(err?.message || "Invalid or expired verification code.");
      toast.error(err?.message || "Invalid or expired verification code.");
    } finally {
      setLoading(false);
    }
  };

  if (verified) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-100 dark:bg-slate-900">
        <div className="card w-full max-w-md text-center">
          <div className="card-header">
            <div className="grid size-16 place-items-center rounded-full bg-emerald-500/10 text-emerald-500 mx-auto mb-4">
              <CheckCircle2 size={32} />
            </div>
            <h1 className="title">Email verified</h1>
            <p className="text-sm text-muted">
              Your email has been verified. You can now log in to your account.
            </p>
          </div>
          <div className="card-body">
            <button
              type="button"
              onClick={() => navigate("/login")}
              className="w-full h-10 rounded-lg bg-blue-500 text-white font-medium hover:bg-blue-600 transition-colors"
            >
              Go to login
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-100 dark:bg-slate-900">
      <div className="card w-full max-w-md">
        <div className="card-header justify-center">
          <h1 className="title">Verify email</h1>
          <p className="text-sm text-muted">Enter the code sent to your inbox</p>
        </div>
        <form onSubmit={handleSubmitToken} className="card-body space-y-4">
          {error && (
            <div className="text-red-500 text-sm mb-2">{error}</div>
          )}
          <div className="flex items-center gap-3">
            <div className="rounded-lg bg-blue-500/10 p-2 text-blue-600 dark:bg-blue-500/20 dark:text-blue-400">
              <Mail size={20} />
            </div>
            <input
              type="text"
              placeholder="Verification code"
              value={token}
              onChange={handleChange}
              className="w-full h-10 rounded-lg border border-slate-300 px-3 text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-50 focus:border-blue-500 dark:focus:border-blue-600 outline-none uppercase tracking-widest"
              maxLength={128}
              required
              autoFocus
            />
          </div>
          <button
            type="submit"
            disabled={loading}
            className="w-full h-10 rounded-lg bg-blue-500 text-white font-medium hover:bg-blue-600 transition-colors disabled:opacity-50"
          >
            {loading ? <Loader2 className="size-4 animate-spin mr-2" /> : "Verify"}
          </button>
        </form>
        <div className="text-center mt-6 text-sm text-gray-500">
          Didn't receive a code?{" "}
          <a href="/auth/forgot-password" className="text-blue-500 hover:underline">
            Request a new one
          </a>
        </div>
        <div className="text-center mt-2 text-sm text-gray-500">
          Already verified?{" "}
          <a href="/login" className="text-blue-500 hover:underline">
            Log in
          </a>
        </div>
      </div>
    </div>
  );
}
