import { createContext, useContext, useState, useCallback } from "react"
import { mockRequest } from "@/utils/mockApi"

const ApiContext = createContext()

// Preview mode is the default until a login/backend is configured. Explicitly
// set VITE_USE_MOCK=false to connect a real API.
const USE_MOCK = import.meta.env.VITE_USE_MOCK !== "false"
const API_BASE_URL = (import.meta.env.VITE_API_URL || "").replace(/\/+$/, "")
const AUTH_STORAGE_KEY = "dosaclick_user"

export const useApi = () => {
  const context = useContext(ApiContext)
  if (!context) {
    throw new Error("useApi must be used within an ApiProvider")
  }
  return context
}

export const ApiProvider = ({ children }) => {
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(null)

  const fetchData = useCallback(
    async (endpoint, options = {}) => {
      setLoading(true)
      setError(null)
      try {
        if (USE_MOCK) {
          return await mockRequest(endpoint, options)
        }

        if (!API_BASE_URL) {
          throw new Error(
            "API is not configured. Set VITE_API_URL in client/.env or enable mock mode with VITE_USE_MOCK=true.",
          )
        }

        const headers = {
          "Content-Type": "application/json",
          ...options.headers,
        }

        // Retrieve token directly from localStorage here
        let token = null
        try {
          const storedUser = localStorage.getItem(AUTH_STORAGE_KEY)
          if (storedUser) {
            const user = JSON.parse(storedUser)
            token = user.token
          }
        } catch (err) {
          console.error("Failed to read user from local storage in ApiContext:", err)
        }

        if (token) {
          headers["Authorization"] = `Bearer ${token}`
        }

        // If sending FormData, let the browser set the Content-Type (with boundary)
        if (options.body && typeof FormData !== "undefined" && options.body instanceof FormData) {
          delete headers["Content-Type"]
        }

        const response = await fetch(`${API_BASE_URL}${endpoint}`, {
          headers,
          ...options,
        })

        if (!response.ok) {
          const errorData = await response.json().catch(() => ({}))

          if (response.status === 401 && errorData.code === "TOKEN_EXPIRED") {
            localStorage.removeItem(AUTH_STORAGE_KEY)

            if (typeof window !== "undefined") {
              console.error("Session expired. Redirecting to login...")
              const currentPath = window.location.pathname
              if (!currentPath.includes("/login")) {
                window.location.href = "/login?message=session_expired"
              }
            }
          }

          throw new Error(errorData.message || `HTTP error! status: ${response.status}`)
        }

        return await response.json()
      } catch (err) {
        if (err?.name === "AbortError") throw err
        setError(err.message)
        console.error("API Error:", err)
        throw err
      } finally {
        setLoading(false)
      }
    },
    [],
  )

  const get = useCallback(
    (endpoint, options = {}) => fetchData(endpoint, { method: "GET", ...options }),
    [fetchData],
  )
  const post = useCallback(
    (endpoint, body) =>
      fetchData(endpoint, {
        method: "POST",
        body:
          body && typeof FormData !== "undefined" && body instanceof FormData
            ? body
            : JSON.stringify(body),
      }),
    [fetchData],
  )
  const put = useCallback(
    (endpoint, body) =>
      fetchData(endpoint, {
        method: "PUT",
        body:
          body && typeof FormData !== "undefined" && body instanceof FormData
            ? body
            : JSON.stringify(body),
      }),
    [fetchData],
  )
  const patch = useCallback(
    (endpoint, body) =>
      fetchData(endpoint, {
        method: "PATCH",
        body:
          body && typeof FormData !== "undefined" && body instanceof FormData
            ? body
            : JSON.stringify(body),
      }),
    [fetchData],
  )
  const del = useCallback((endpoint) => fetchData(endpoint, { method: "DELETE" }), [fetchData])

  const value = {
    loading,
    error,
    mockMode: USE_MOCK,
    apiConfigured: Boolean(API_BASE_URL),
    get,
    post,
    put,
    patch,
    del,
  }

  return <ApiContext.Provider value={value}>{children}</ApiContext.Provider>
}

export default ApiContext
