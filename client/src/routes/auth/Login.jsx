import { useState, useEffect } from "react"
import { useAuth } from "../../contexts/AuthContext"
import { Link, Navigate, useNavigate, useSearchParams } from "react-router-dom"
import { toast } from "react-toastify"
import { getRoleHomePath } from "../../utils/access"

export default function LoginPage() {
  const { login, loading, mockMode, currentUser, initializing } = useAuth()
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()

  const [formData, setFormData] = useState({
    email: "",
    password: "",
  })
  const [error, setError] = useState(null)

  // Handle session expired message
  useEffect(() => {
    const message = searchParams.get('message')
    if (message === 'session_expired') {
      toast.error("Your session has expired. Please log in again.")
    }
  }, [searchParams])

  const handleChange = (e) => {
    setFormData({ ...formData, [e.target.name]: e.target.value })
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    setError(null)
    const result = await login(formData)
    if (result.success) {
      if (result.needsEmailVerification) {
        navigate("/auth/verify-email", {
          replace: true,
          state: { email: result.user?.email || formData.email },
        })
      } else {
        navigate("/", { replace: true })
      }
    } else {
      setError(result.message || "Login failed.")
    }
  }

  if (initializing) {
    return (
      <div role="status" className="flex min-h-screen items-center justify-center">
        Checking session...
      </div>
    )
  }

  if (currentUser) {
    if (currentUser.role === "user" && currentUser.emailVerified === false) {
      return <Navigate to="/auth/verify-email" replace />
    }
    return <Navigate to={getRoleHomePath(currentUser.role)} replace />
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-100 dark:bg-slate-900">
      <div className="card w-full max-w-md">
        <div className="card-header justify-center">
          <h1 className="title">Welcome to DosaClick</h1>
        </div>
        <form onSubmit={handleSubmit} className="card-body">
          {mockMode && (
            <div
              role="status"
              className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200"
            >
              Mock mode is on. Use any email and any password to enter the demo
              dashboard. No backend is contacted.
            </div>
          )}
          {error && (
            <div className="text-red-500 text-sm mb-2">{error}</div>
          )}
          <input
            type="email"
            name="email"
            placeholder="Email"
            value={formData.email}
            onChange={handleChange}
            className="w-full h-10 rounded-lg border border-slate-300 px-3 text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-50 focus:border-blue-500 dark:focus:border-blue-600 outline-none mb-3"
            required
          />
          <input
            type="password"
            name="password"
            placeholder="Password"
            value={formData.password}
            onChange={handleChange}
            className="w-full h-10 rounded-lg border border-slate-300 px-3 text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-50 focus:border-blue-500 dark:focus:border-blue-600 outline-none mb-4"
            required
          />
          <button
            type="submit"
            disabled={loading}
            className="w-full h-10 rounded-lg bg-blue-500 text-white font-medium hover:bg-blue-600 transition-colors disabled:opacity-50"
          >
            {loading ? "Logging in..." : "Login"}
          </button>
        </form>
        <div className="px-6 pb-6 text-center text-sm text-gray-500 space-y-3">
          <div>
            <Link
              to="/auth/forgot-password"
              className="text-blue-500 hover:underline"
            >
              Forgot password?
            </Link>
          </div>
          <div>
            Don&apos;t have an account?{" "}
            <Link to="/auth/signup" className="text-blue-500 hover:underline">
              Sign up
            </Link>
          </div>
          <p className="text-xs">
            By logging in, you agree to DosaClick&apos;s placeholder Terms of
            Service and Privacy Policy.
          </p>
        </div>
      </div>
    </div>
  )
}
