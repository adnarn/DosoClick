"use client"

import { createContext, useContext, useState, useEffect, useCallback } from "react"
import { useApi } from "./ApiContext"
import { toast } from "react-toastify"
import PropTypes from "prop-types"

const AUTH_STORAGE_KEY = "dosaclick_user"

export const AuthContext = createContext(null)

export const useAuth = () => {
  const context = useContext(AuthContext)
  if (!context) {
    throw new Error("useAuth must be used within an AuthProvider")
  }
  return context
}

export const AuthProvider = ({ children }) => {
  const [currentUser, setCurrentUser] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const { post, mockMode } = useApi()

  // Load user from local storage on initial mount
  useEffect(() => {
    try {
      const storedUser = localStorage.getItem(AUTH_STORAGE_KEY)
      if (storedUser) {
        setCurrentUser(JSON.parse(storedUser))
      }
    } catch (err) {
      console.error("Failed to load user from local storage:", err)
      localStorage.removeItem(AUTH_STORAGE_KEY)
    } finally {
      setLoading(false)
    }
  }, [])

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

  const logout = useCallback(() => {
    setCurrentUser(null)
    localStorage.removeItem(AUTH_STORAGE_KEY)
    toast.info("You have been logged out.")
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
