import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, KeyRound, Lock, Mail } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';

export function AdminLoginPage() {
  const { isAuthorizedTeamMember, authReady, authError, loginWithGoogle, loginWithEmail, sendResetEmail } =
    useAuth();
  const navigate = useNavigate();

  const [mode, setMode] = useState<'login' | 'forgot'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [resetSuccess, setResetSuccess] = useState<string | null>(null);

  useEffect(() => {
    if (authReady && isAuthorizedTeamMember) {
      navigate('/admin', { replace: true });
    }
  }, [authReady, isAuthorizedTeamMember, navigate]);

  const handleGoogleLogin = async () => {
    setLocalError(null);
    setSubmitting(true);
    try {
      await loginWithGoogle();
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Google sign-in failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    setResetSuccess(null);
    setSubmitting(true);
    try {
      if (mode === 'forgot') {
        await sendResetEmail(email);
        setResetSuccess('Password reset email sent. Check your inbox for further instructions.');
      } else {
        await loginWithEmail(email, password);
      }
    } catch (err) {
      setLocalError(
        err instanceof Error
          ? err.message
          : 'Sign-in failed. Ensure Email/Password is enabled in Firebase Authentication or sign in with Google.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F4ECE7] flex flex-col items-center justify-center px-5 py-12">
      <div className="w-full max-w-md bg-[#FFFDFA] border border-[#E8DDD4] rounded-2xl p-8 sm:p-10 matte-shadow-sm page-transition">
        <div className="mb-8 text-center">
          <Link to="/" className="font-serif text-3xl font-semibold text-[#34312F]">
            SoftLifePicks
          </Link>
          <p className="mt-2 text-xs uppercase tracking-widest text-[#8C715B] font-medium">
            Editorial CMS Portal
          </p>
        </div>

        {(localError || authError) && (
          <div className="mb-5 p-3.5 bg-[#F4E8E5] border border-[#E2C9C2] rounded-lg text-xs text-[#34312F] leading-relaxed">
            {localError || authError}
          </div>
        )}

        {resetSuccess && (
          <div className="mb-5 p-3.5 bg-[#F8F4F0] border border-[#D8CCBF] rounded-lg text-xs text-[#34312F] leading-relaxed">
            {resetSuccess}
          </div>
        )}

        {mode === 'login' ? (
          <>
            <button
              type="button"
              disabled={submitting}
              onClick={handleGoogleLogin}
              className="w-full py-3 px-4 bg-[#34312F] text-white text-sm font-medium rounded-lg hover:bg-[#4B4643] transition-colors disabled:opacity-60 flex items-center justify-center gap-2.5"
            >
              <Lock className="w-4 h-4" />
              <span>Continue with Google</span>
            </button>

            <div className="my-6 flex items-center gap-3">
              <div className="h-px flex-1 bg-[#EFE8E1]" />
              <span className="text-xs text-[#8C715B]">or sign in with email</span>
              <div className="h-px flex-1 bg-[#EFE8E1]" />
            </div>

            <form onSubmit={handleEmailSubmit} className="space-y-4">
              <div>
                <label htmlFor="admin-email" className="block text-xs font-medium text-[#5E5751] mb-1.5">
                  Email Address
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-[#8C715B] absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    id="admin-email"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="editor@softlifepicks.com"
                    className="w-full pl-10 pr-4 py-2.5 bg-[#FFFDFC] border border-[#DFD5CA] rounded-lg text-sm focus:outline-none focus:border-[#C9A98F]"
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label htmlFor="admin-password" className="text-xs font-medium text-[#5E5751]">
                    Password
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setMode('forgot');
                      setLocalError(null);
                    }}
                    className="text-xs text-[#8C6A50] hover:underline"
                  >
                    Forgot password?
                  </button>
                </div>
                <div className="relative">
                  <KeyRound className="w-4 h-4 text-[#8C715B] absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    id="admin-password"
                    type="password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full pl-10 pr-4 py-2.5 bg-[#FFFDFC] border border-[#DFD5CA] rounded-lg text-sm focus:outline-none focus:border-[#C9A98F]"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full py-2.5 px-4 bg-[#F8F4F0] border border-[#DFD5CA] text-[#34312F] text-sm font-medium rounded-lg hover:bg-[#F4E8E5] transition-colors disabled:opacity-60"
              >
                {submitting ? 'Signing in...' : 'Sign In with Email'}
              </button>
            </form>
          </>
        ) : (
          <form onSubmit={handleEmailSubmit} className="space-y-4">
            <p className="text-sm text-[#5E5751] leading-relaxed">
              Enter your editorial account email and we will send a password reset link.
            </p>
            <div>
              <label htmlFor="reset-email" className="block text-xs font-medium text-[#5E5751] mb-1.5">
                Email Address
              </label>
              <input
                id="reset-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full px-4 py-2.5 bg-[#FFFDFC] border border-[#DFD5CA] rounded-lg text-sm focus:outline-none focus:border-[#C9A98F]"
              />
            </div>
            <button
              type="submit"
              disabled={submitting}
              className="w-full py-2.5 px-4 bg-[#34312F] text-white text-sm font-medium rounded-lg hover:bg-[#4B4643]"
            >
              {submitting ? 'Sending...' : 'Send Reset Link'}
            </button>
            <button
              type="button"
              onClick={() => setMode('login')}
              className="w-full py-2 text-xs text-[#6B645E] hover:text-[#34312F]"
            >
              Back to Sign In
            </button>
          </form>
        )}

        <div className="mt-7 pt-5 border-t border-[#EFE8E1] flex items-center justify-between text-xs text-[#7B736C]">
          <Link to="/" className="inline-flex items-center gap-1.5 hover:text-[#34312F]">
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to SoftLifePicks</span>
          </Link>
          <span>Protected CMS</span>
        </div>
      </div>
    </div>
  );
}
