import { useState, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { Mail, ArrowLeft, AlertCircle, CheckCircle } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { toast } from 'react-toastify';
import { useApi } from '@/contexts/ApiContext';

const ForgotPassword = () => {
  const { post, mockMode } = useApi();
  const [formData, setFormData] = useState({ email: '' });
  const [errors, setErrors] = useState({});
  const [isLoading, setIsLoading] = useState(false);
  const [formSubmitted, setFormSubmitted] = useState(false);
  const [tokenSent, setTokenSent] = useState(false);

  const validateForm = useCallback(() => {
    const newErrors = {};

    if (!formData.email.trim()) {
      newErrors.email = 'Email is required';
    } else if (!/\S+@\S+\.\S+/.test(formData.email)) {
      newErrors.email = 'Please enter a valid email address';
    }

    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  }, [formData]);

  useEffect(() => {
    if (formSubmitted) validateForm();
  }, [formData, formSubmitted, validateForm]);

  const handleChange = (e) => {
    const { name, value } = e.target;
    setFormData((prev) => ({ ...prev, [name]: value }));
    // Clear error when user starts typing
    if (errors[name]) {
      setErrors((prev) => ({ ...prev, [name]: '' }));
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setFormSubmitted(true);
    if (!validateForm()) return;

    setIsLoading(true);
    try {
      await post('/auth/forgot-password', { email: formData.email });

      setTokenSent(true);
      toast.success(
        mockMode
          ? 'Mock mode: no email was sent, but the demo flow succeeded.'
          : 'Password reset link sent to your email!',
      );
    } catch (error) {
      console.error('Forgot password error:', error);
      const errorMessage = error?.message || 'Failed to send reset instructions';
      setErrors((prev) => ({ ...prev, form: errorMessage }));
      toast.error(errorMessage);
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-100 dark:bg-slate-900 p-4">
      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.5 }}
        className="w-full max-w-md"
      >
        <div className="bg-white dark:bg-slate-800 rounded-2xl shadow-xl overflow-hidden">
          {/* Header */}
          <div className="bg-blue-500 dark:bg-blue-600 text-white p-6 text-center">
            <h1 className="text-2xl font-bold">Reset Password</h1>
            <p className="text-blue-100 dark:text-blue-200 mt-1">
              {tokenSent ? 'Check your email' : 'Enter your email to reset'}
            </p>
          </div>

          {/* Content */}
          <div className="p-8">
            {!tokenSent ? (
              <>
                <div className="text-center mb-6">
                  <Mail className="w-12 h-12 text-blue-500 dark:text-blue-400 mx-auto mb-3" />
                  <p className="text-gray-600 dark:text-slate-300 text-sm">
                    Enter your email address and we'll send you instructions to reset your password.
                  </p>
                </div>

                <form onSubmit={handleSubmit} className="space-y-6">
                  {/* Email Input */}
                  <div className="space-y-2">
                    <label htmlFor="email" className="block text-sm font-medium text-gray-700 dark:text-slate-300">
                      Email Address
                    </label>
                    <div className="relative">
                      <Mail className={`absolute left-3 top-2.5 h-5 w-5 ${errors.email ? 'text-red-500' : 'text-gray-400 dark:text-slate-500'}`} />
                      <input
                        type="email"
                        name="email"
                        value={formData.email}
                        onChange={handleChange}
                        placeholder="you@example.com"
                        className={`w-full pl-10 pr-3 py-2.5 rounded-lg border ${
                          errors.email
                            ? 'border-red-500 focus:ring-red-500 focus:border-red-500'
                            : 'border-slate-300 dark:border-slate-700 focus:border-blue-500 dark:focus:border-blue-600 focus:ring-2 focus:ring-blue-500/20'
                        } bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm outline-none transition duration-200`}
                        disabled={isLoading}
                      />
                      <AnimatePresence>
                        {errors.email && (
                          <motion.p
                            initial={{ opacity: 0, y: -5 }}
                            animate={{ opacity: 1, y: 0 }}
                            exit={{ opacity: 0, y: -5 }}
                            className="text-xs text-red-600 dark:text-red-400 mt-1 flex items-center"
                          >
                            <AlertCircle className="w-3.5 h-3.5 mr-1" />
                            {errors.email}
                          </motion.p>
                        )}
                      </AnimatePresence>
                    </div>
                  </div>

                  {/* Form Error Message */}
                  <AnimatePresence>
                    {errors.form && (
                      <motion.div
                        initial={{ opacity: 0, y: -10 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -10 }}
                        className="p-3 bg-red-50 dark:bg-red-900/20 border-l-4 border-red-500 rounded-r-md text-sm text-red-700 dark:text-red-300 flex items-center"
                      >
                        <AlertCircle className="h-5 w-5 mr-2 text-red-500 dark:text-red-400" />
                        {errors.form}
                      </motion.div>
                    )}
                  </AnimatePresence>

                  {/* Submit Button */}
                  <button
                    type="submit"
                    disabled={isLoading}
                    className={`w-full flex justify-center items-center py-3 px-4 rounded-lg text-sm font-medium text-white bg-blue-500 hover:bg-blue-600 dark:bg-blue-600 dark:hover:bg-blue-700 focus:ring-2 focus:ring-offset-2 focus:ring-blue-500 transition-all duration-200 ${
                      isLoading ? 'opacity-70 cursor-not-allowed' : ''
                    }`}
                  >
                    {isLoading ? (
                      <>
                        <svg
                          className="animate-spin -ml-1 mr-2 h-4 w-4 text-white"
                          xmlns="http://www.w3.org/2000/svg"
                          fill="none"
                          viewBox="0 0 24 24"
                        >
                          <circle
                            className="opacity-25"
                            cx="12"
                            cy="12"
                            r="10"
                            stroke="currentColor"
                            strokeWidth="4"
                          ></circle>
                          <path
                            className="opacity-75"
                            fill="currentColor"
                            d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
                          ></path>
                        </svg>
                        Sending instructions...
                      </>
                    ) : (
                      <>
                        <Mail className="w-4 h-4 mr-2" />
                        Send Reset Instructions
                      </>
                    )}
                  </button>
                </form>
              </>
            ) : (
              <div className="text-center">
                <CheckCircle className="w-16 h-16 text-green-500 dark:text-green-400 mx-auto mb-4" />
                <h3 className="text-lg font-semibold text-gray-900 dark:text-slate-100 mb-2">
                  Check Your Email
                </h3>
                <p className="text-gray-600 dark:text-slate-300 text-sm mb-6">
                  {mockMode
                    ? 'Mock mode: no email was sent. This screen is only a placeholder.'
                    : <>We've sent a password reset link to <span className="font-semibold text-blue-600 dark:text-blue-400">{formData.email}</span>. Please check your inbox and click the link to reset your password.</>}
                </p>

                <div className="space-y-3">
                  <Link
                    to="/login"
                    className="w-full flex justify-center items-center py-3 px-4 rounded-lg text-sm font-medium text-white bg-blue-500 hover:bg-blue-600 dark:bg-blue-600 dark:hover:bg-blue-700 focus:ring-2 focus:ring-offset-2 focus:ring-blue-500 transition-all duration-200"
                  >
                    <ArrowLeft className="w-4 h-4 mr-2" />
                    Back to Login
                  </Link>

                  <button
                    onClick={() => {
                      setTokenSent(false);
                      setFormData({ email: '' });
                      setErrors({});
                    }}
                    className="w-full flex justify-center items-center py-3 px-4 rounded-lg text-sm font-medium text-gray-700 dark:text-slate-300 bg-gray-100 dark:bg-slate-700 hover:bg-gray-200 dark:hover:bg-slate-600 transition-all duration-200"
                  >
                    <Mail className="w-4 h-4 mr-2" />
                    Try Another Email
                  </button>
                </div>
              </div>
            )}

            {/* Back to Login Link (only shown when not in success state) */}
            {!tokenSent && (
              <div className="mt-6 text-center text-sm text-gray-600 dark:text-slate-400">
                <Link
                  to="/login"
                  className="font-medium text-blue-600 dark:text-blue-400 hover:text-blue-500 dark:hover:text-blue-300 flex items-center justify-center"
                >
                  <ArrowLeft className="w-4 h-4 mr-1" />
                  Back to Login
                </Link>
              </div>
            )}
          </div>

          {/* Footer */}
          <div className="px-8 py-6 border-t border-slate-200 dark:border-slate-700">
            <p className="text-center text-xs text-gray-500 dark:text-slate-500">
              By continuing, you agree to DosaClick's placeholder Terms of Service and Privacy Policy.
            </p>
          </div>
        </div>
      </motion.div>
    </div>
  );
};

export default ForgotPassword;
