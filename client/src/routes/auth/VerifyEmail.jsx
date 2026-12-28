import { useState, useEffect, useRef } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { toast } from "react-toastify";
import { useApi } from "@/contexts/ApiContext";
import { useAuth } from "@/contexts/AuthContext";
import { getRoleHomePath } from "@/utils/access";
import { Mail, CheckCircle2, Loader2, Send } from "lucide-react";

export default function VerifyEmailPage() {
  const { post } = useApi();
  const { currentUser, refreshUser, updateUser, initializing } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();

  const [token, setToken] = useState(searchParams.get("token") || "");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [verified, setVerified] = useState(
    Boolean(currentUser?.emailVerified),
  );
  const [resending, setResending] = useState(false);
  const [cooldownSeconds, setCooldownSeconds] = useState(0);
  const autoSubmitted = useRef(false);

  const email =
    currentUser?.email ||
    location.state?.email ||
    searchParams.get("email") ||
    "";
  const isLoggedIn = Boolean(currentUser);

  const handleSubmitToken = async (e, tokenOverride) => {
    if (e) e.preventDefault();
    const tokenToSubmit = tokenOverride ?? token;
    if (!tokenToSubmit) {
      setError("Please enter your verification link token.");
      return;
    }

    setLoading(true);
    setError(null);

    try {
      const response = await post(
        "/auth/verify-email",
        { token: tokenToSubmit },
        { auth: false },
      );
      if (response?.success) {
        setVerified(true);
        if (currentUser) {
          const refreshed = await refreshUser();
          if (!refreshed) {
            updateUser({ ...currentUser, emailVerified: true });
          }
        }
        toast.success("Email verified successfully.");
      }
    } catch (err) {
      setError(err?.message || "Invalid or expired verification token.");
      toast.error(err?.message || "Invalid or expired verification token.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (currentUser?.emailVerified === true) return;
    const urlToken = searchParams.get("token");
    if (urlToken && !autoSubmitted.current) {
      autoSubmitted.current = true;
      setToken(urlToken);
      void handleSubmitToken(undefined, urlToken);
    }
    // The URL token should be auto-submitted only once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams, currentUser?.emailVerified]);

  useEffect(() => {
    if (currentUser?.emailVerified === true && !searchParams.get("token")) {
      setVerified(true);
    }
  }, [currentUser?.emailVerified, searchParams]);

  useEffect(() => {
    if (cooldownSeconds <= 0) return undefined;
    const timer = setInterval(() => {
      setCooldownSeconds((seconds) => Math.max(0, seconds - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [cooldownSeconds]);

  const handleChange = (e) => {
    setToken(e.target.value);
    setError(null);
  };

  const handleResend = async () => {
    if (!isLoggedIn || resending || cooldownSeconds > 0) return;
    setResending(true);
    setError(null);
    try {
      const response = await post("/auth/resend-verification", {});
      const message =
        response?.message || "Verification email sent. Please check your inbox.";
      toast.success(message);
      setCooldownSeconds(60);
    } catch (err) {
      if (err?.code === "EMAIL_ALREADY_VERIFIED") {
        setVerified(true);
        await refreshUser();
        toast.info("Your email is already verified.");
        return;
      }
      const message =
        err?.message || "Could not resend the verification email.";
      setError(message);
      toast.error(message);
      if (Number.isInteger(err?.details?.retryAfterSeconds)) {
        setCooldownSeconds(err.details.retryAfterSeconds);
      }
    } finally {
      setResending(false);
    }
  };

  if (initializing) {
    return (
      <div
        role="status"
        className="min-h-screen flex items-center justify-center bg-slate-100 dark:bg-slate-900"
      >
        Checking session...
      </div>
    );
  }

  if (verified) {
    const continueTo = currentUser
      ? getRoleHomePath(currentUser.role) || "/"
      : "/login";
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-100 dark:bg-slate-900">
        <div className="card w-full max-w-md text-center">
          <div className="card-header">
            <div className="grid size-16 place-items-center rounded-full bg-emerald-500/10 text-emerald-500 mx-auto mb-4">
              <CheckCircle2 size={32} />
            </div>
            <h1 className="title">Email verified</h1>
            <p className="text-sm text-muted">
              {currentUser
                ? "Your email has been verified. Your account is ready to use."
                : "Your email has been verified. You can now log in to your account."}
            </p>
          </div>
          <div className="card-body">
            <button
              type="button"
              onClick={() => navigate(continueTo, { replace: true })}
              className="w-full h-10 rounded-lg bg-blue-500 text-white font-medium hover:bg-blue-600 transition-colors"
            >
              {currentUser ? "Continue to dashboard" : "Go to login"}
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
          <p className="text-sm text-muted">
            {email
              ? `We sent a verification link to ${email}.`
              : "Open the link in your verification email, or paste the token below."}
          </p>
        </div>
        <form onSubmit={handleSubmitToken} className="card-body space-y-4">
          {error && (
            <div role="alert" className="text-red-500 text-sm mb-2">
              {error}
            </div>
          )}
          <div className="flex items-center gap-3">
            <div className="rounded-lg bg-blue-500/10 p-2 text-blue-600 dark:bg-blue-500/20 dark:text-blue-400">
              <Mail size={20} />
            </div>
            <input
              type="text"
              placeholder="Verification token"
              value={token}
              onChange={handleChange}
              className="w-full h-10 rounded-lg border border-slate-300 px-3 text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-50 focus:border-blue-500 dark:focus:border-blue-600 outline-none"
              maxLength={256}
              required
              autoFocus
            />
          </div>
          <button
            type="submit"
            disabled={loading}
            className="w-full h-10 rounded-lg bg-blue-500 text-white font-medium hover:bg-blue-600 transition-colors disabled:opacity-50"
          >
            {loading ? (
              <>
                <Loader2 className="size-4 animate-spin mr-2 inline" />
                Verifying...
              </>
            ) : (
              "Verify"
            )}
          </button>
        </form>
        <div className="px-6 pb-6 text-center text-sm text-gray-500 space-y-3">
          {isLoggedIn ? (
            <>
              <p>Didn&apos;t receive the email?</p>
              <button
                type="button"
                onClick={handleResend}
                disabled={resending || cooldownSeconds > 0}
                className="w-full h-10 rounded-lg border border-blue-500 text-blue-600 font-medium hover:bg-blue-50 disabled:cursor-not-allowed disabled:opacity-50 dark:text-blue-400 dark:hover:bg-blue-950/40 transition-colors"
              >
                {resending ? (
                  <>
                    <Loader2 className="size-4 animate-spin mr-2 inline" />
                    Sending...
                  </>
                ) : (
                  <>
                    <Send className="size-4 mr-2 inline" />
                    Resend verification email
                  </>
                )}
              </button>
              {cooldownSeconds > 0 && (
                <p className="text-xs text-gray-500">
                  You can request another email in {cooldownSeconds}s.
                </p>
              )}
              <p className="text-xs">
                Verify your email to unlock your dashboard and wallet services.
              </p>
            </>
          ) : (
            <div>
              Already verified?{" "}
              <Link to="/login" className="text-blue-500 hover:underline">
                Log in
              </Link>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
