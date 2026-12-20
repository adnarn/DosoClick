"use client"

import { createContext, useContext, useState, useCallback } from "react"
import { useApi } from "./ApiContext"
import { DEMO_TOKEN, DEMO_USER } from "@/utils/mockApi"
import { toast } from "react-toastify"
import PropTypes from "prop-types"

const AUTH_STORAGE_KEY = "dosaclick_user"

// Login is temporarily disabled for dashboard preview. A demo superadmin is
// always available so the shell and role-gated navigation can be reviewed.
const PREVIEW_USER = { ...DEMO_USER, token: DEMO_TOKEN }

export const AuthContext = createContext(null)

export const useAuth = () => {
  const context = useContext(AuthContext)
  if (!context) {
    throw new Error("useAuth must be used within an AuthProvider")
  }
  return context
}

export const AuthProvider = ({ children }) => {
  const [currentUser, setCurrentUser] = useState(PREVIEW_USER)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(null)
  const { post, mockMode } = useApi()

  // Kept for restoring login once the auth backend is ready.
  const login = useCallback(
    async (credentials) => {
      setLoading(true)
      setError(null)
      try {
        const response = await post("/auth/login", credentials)
        if (response.user && response.token) {
          const userWithToken = { ...response.user, token: response.token }
          setCurrentUser(userWithToken)
          localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(userWithToken))
          toast.success(
            mockMode
              ? "Logged in with mock demo data. No backend was contacted."
              : "Login successful!",
          )
          return { success: true }
        }
        throw new Error(response.message || "Login failed.")
      } catch (err) {
        setError(err.message)
        toast.error(err.message || "Login failed.")
        return { success: false, message: err.message }
      } finally {
        setLoading(false)
      }
    },
    [mockMode, post],
  )

  // Sign out is disabled while login is paused for preview.
  const logout = useCallback(() => {
    toast.info("Sign out is disabled while login is paused for preview.")
  }, [])

  const updateUser = useCallback((updatedUserData) => {
    setCurrentUser(updatedUserData)
    localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(updatedUserData))
  }, [])

  const value = {
    currentUser,
    loading,
    error,
    mockMode,
    login,
    logout,
    updateUser,
  }

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

AuthProvider.propTypes = {
  children: PropTypes.node.isRequired,
}
