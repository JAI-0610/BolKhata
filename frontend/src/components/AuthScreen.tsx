import { useState, type FormEvent } from 'react';
import { Eye, EyeOff, Loader2, Mic, Sparkles, Store } from 'lucide-react';
import type { AuthSessionResponse, SupportedLanguage } from '../../../shared/types';
import { loginShopApi, signupShopApi, startGuestShopApi } from '../lib/api';

interface AuthScreenProps {
  onAuthenticated: (session: AuthSessionResponse) => void;
}

const CATEGORIES = [
  'Kirana / Grocery',
  'Pharmacy',
  'Hardware',
  'General Store',
];

const LANGUAGES: Array<{ value: SupportedLanguage; label: string }> = [
  { value: 'en-IN', label: 'Hinglish / en-IN' },
  { value: 'hi-IN', label: 'Hindi / hi-IN' },
  { value: 'kn-IN', label: 'Kannada / kn-IN' },
  { value: 'ta-IN', label: 'Tamil / ta-IN' },
];

export function AuthScreen({ onAuthenticated }: AuthScreenProps) {
  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [ownerName, setOwnerName] = useState('');
  const [shopName, setShopName] = useState('');
  const [category, setCategory] = useState('Kirana / Grocery');
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [defaultLanguage, setDefaultLanguage] = useState<SupportedLanguage>('en-IN');
  const [loading, setLoading] = useState(false);
  const [guestLoading, setGuestLoading] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      if (mode === 'login') {
        const session = await loginShopApi({ identifier, password });
        onAuthenticated(session);
      } else {
        const session = await signupShopApi({
          ownerName,
          shopName,
          category,
          identifier,
          password,
          defaultLanguage,
        });
        onAuthenticated(session);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed');
    } finally {
      setLoading(false);
    }
  };

  const handleGuestStart = async () => {
    setError('');
    setGuestLoading(true);
    try {
      const session = await startGuestShopApi();
      onAuthenticated(session);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not start guest shop');
    } finally {
      setGuestLoading(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-canvas px-4 py-8">
      <div className="w-full max-w-md space-y-5">
        {/* Brand Header */}
        <div className="text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-forest text-lg font-extrabold text-white shadow-sm">
            BK
          </div>
          <h1 className="mt-3 text-2xl font-extrabold tracking-tight text-slate-900">
            BolKhata
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Real-time Voice AI Counter Ledger &amp; Inventory for Your Shop
          </p>
          <div className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-forest-soft px-3 py-1 text-xs font-semibold text-forest">
            <Mic className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Local faster-whisper ASR · Private SQLite Ledger</span>
          </div>
        </div>

        {/* Auth Card */}
        <div className="rounded-2xl border border-border bg-card p-5 shadow-sm sm:p-6">
          <div className="grid grid-cols-2 gap-2 rounded-xl bg-canvas p-1" role="tablist" aria-label="Account mode">
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'login'}
              onClick={() => {
                setMode('login');
                setError('');
              }}
              className={`rounded-lg py-2 text-sm font-semibold transition-colors ${
                mode === 'login'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'signup'}
              onClick={() => {
                setMode('signup');
                setError('');
              }}
              className={`rounded-lg py-2 text-sm font-semibold transition-colors ${
                mode === 'signup'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Create Shop Account
            </button>
          </div>

          {error && (
            <div
              role="alert"
              className="mt-4 rounded-xl border border-danger/30 bg-danger-soft px-3.5 py-2.5 text-xs font-semibold text-danger"
            >
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} method="POST" className="mt-4 space-y-4">
            {mode === 'signup' && (
              <>
                <div>
                  <label htmlFor="auth-owner-name" className="block text-xs font-semibold text-slate-700">
                    Owner Name <span aria-hidden="true">*</span>
                  </label>
                  <input
                    id="auth-owner-name"
                    name="ownerName"
                    type="text"
                    required
                    autoComplete="name"
                    value={ownerName}
                    onChange={(e) => setOwnerName(e.target.value)}
                    placeholder="e.g. Rajesh Kumar"
                    className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2.5 text-base text-slate-900 focus:border-forest focus:bg-white focus:outline-none sm:text-sm"
                  />
                </div>

                <div>
                  <label htmlFor="auth-shop-name" className="block text-xs font-semibold text-slate-700">
                    Shop Name <span aria-hidden="true">*</span>
                  </label>
                  <input
                    id="auth-shop-name"
                    name="shopName"
                    type="text"
                    required
                    autoComplete="organization"
                    value={shopName}
                    onChange={(e) => setShopName(e.target.value)}
                    placeholder="e.g. Sri Lakshmi Kirana"
                    className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2.5 text-base text-slate-900 focus:border-forest focus:bg-white focus:outline-none sm:text-sm"
                  />
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label htmlFor="auth-category" className="block text-xs font-semibold text-slate-700">
                      Shop Category
                    </label>
                    <select
                      id="auth-category"
                      name="category"
                      value={category}
                      onChange={(e) => setCategory(e.target.value)}
                      className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2.5 text-sm font-medium text-slate-900 focus:border-forest focus:bg-white"
                    >
                      {CATEGORIES.map((cat) => (
                        <option key={cat} value={cat}>
                          {cat}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label htmlFor="auth-language" className="block text-xs font-semibold text-slate-700">
                      Default Voice Language
                    </label>
                    <select
                      id="auth-language"
                      name="defaultLanguage"
                      value={defaultLanguage}
                      onChange={(e) => setDefaultLanguage(e.target.value as SupportedLanguage)}
                      className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2.5 text-sm font-medium text-slate-900 focus:border-forest focus:bg-white"
                    >
                      {LANGUAGES.map((lang) => (
                        <option key={lang.value} value={lang.value}>
                          {lang.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </>
            )}

            <div>
              <label htmlFor="auth-identifier" className="block text-xs font-semibold text-slate-700">
                Phone Number or Email <span aria-hidden="true">*</span>
              </label>
              <input
                id="auth-identifier"
                name="identifier"
                type="text"
                required
                autoComplete="username"
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                placeholder="e.g. 9845012345 or owner@shop.in"
                className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2.5 text-base text-slate-900 focus:border-forest focus:bg-white focus:outline-none sm:text-sm"
              />
            </div>

            <div>
              <label htmlFor="auth-password" className="block text-xs font-semibold text-slate-700">
                Password <span aria-hidden="true">*</span>
              </label>
              <div className="relative mt-1">
                <input
                  id="auth-password"
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  minLength={4}
                  autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="At least 4 characters"
                  className="w-full rounded-xl border border-border bg-canvas py-2.5 pl-3 pr-11 text-base text-slate-900 focus:border-forest focus:bg-white focus:outline-none sm:text-sm"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((s) => !s)}
                  aria-pressed={showPassword}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute inset-y-0 right-1 my-auto inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-white hover:text-slate-900"
                >
                  {showPassword ? (
                    <EyeOff className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Eye className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-forest py-3 text-sm font-bold text-white shadow-sm transition-colors hover:bg-forest-hover disabled:opacity-60"
            >
              {loading ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <Store className="h-4 w-4" aria-hidden="true" />
              )}
              <span>
                {mode === 'login' ? 'Sign In to My Shop' : 'Create Shop & Start Counter'}
              </span>
            </button>
          </form>

          <div className="mt-4 border-t border-border pt-4 text-center">
            <button
              type="button"
              onClick={handleGuestStart}
              disabled={guestLoading}
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-forest/30 bg-forest-soft/60 px-4 py-2.5 text-xs font-bold text-forest transition-colors hover:bg-forest-soft disabled:opacity-60"
            >
              {guestLoading ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>Start Fresh Shop (Instant Guest Account)</span>
            </button>
            <p className="mt-1.5 text-[11px] text-slate-500">
              Creates a clean, empty SQLite ledger in one click — 0 pre-filled dummy entries.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
