import { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { motion } from "framer-motion";
import { Mail, Lock, Eye, EyeOff, Loader2, ShieldCheck } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { useLogin } from "@/features/auth/queries";
import { AppLogo } from "@/components/common/AppLogo";
import { AuthBackground } from "@/features/auth/AuthBackground";
import { getForcedThemeVarsStyle } from "@/theme/theme";

const EASE = [0.22, 1, 0.36, 1] as const;

export default function LoginPage() {
  const navigate = useNavigate();
  const { login, user } = useAuth();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [focusedField, setFocusedField] = useState<string | null>(null);

  const loginMutation = useLogin();
  const loading = loginMutation.isPending;
  const error = loginMutation.error?.message ?? null;

  // Redirect if already logged in
  useEffect(() => {
    if (user) navigate("/", { replace: true });
  }, [user, navigate]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!email.trim() || !password) return;

    loginMutation.reset();
    try {
      const result = await loginMutation.mutateAsync({ email: email.trim(), password });
      login(result.user);
      navigate("/", { replace: true });
    } catch {
      /* error captured by mutation */
    }
  }

  return (
    // The auth card is an always-light surface floating over the dark aurora,
    // so pin the light palette here — otherwise admin's global dark :root leaks
    // dark text/input tokens onto the white card and makes it unreadable.
    <div
      className="relative min-h-screen"
      style={getForcedThemeVarsStyle("light")}
      data-theme="light"
    >
      <AuthBackground />

      <div className="relative z-10 flex min-h-screen flex-col items-center justify-center px-4 py-10 sm:px-6 sm:py-12">
        <span className="mb-6 inline-flex items-center gap-2 rounded-pill border border-white/10 bg-white/5 px-3 py-1 text-xs font-medium text-flame-300 backdrop-blur-sm">
          <Lock className="h-3 w-3" />
          Admin Console
        </span>

        <motion.div
          initial={{ opacity: 0, y: 18, scale: 0.985 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ duration: 0.45, ease: EASE }}
          className="w-full max-w-md"
        >
          {/* Auth card */}
          <div className="relative overflow-hidden rounded-[1.75rem] bg-white shadow-float ring-1 ring-black/5">
            <div className="bg-brand-gradient h-1.5 w-full" />

            <div className="px-6 pb-8 pt-7 sm:px-9 sm:pb-9">
              <div className="mb-7 flex justify-center">
                <AppLogo size="md" to={undefined} />
              </div>

              <div className="mb-6 text-center">
                <h1 className="font-display text-2xl font-extrabold tracking-tight text-foreground">
                  Admin Login
                </h1>
                <p className="mt-1.5 text-sm text-muted">Sign in with your admin credentials</p>
              </div>

              <form onSubmit={handleSubmit} className="space-y-4">
                {/* Email */}
                <div
                  className={`flex h-12 items-center rounded-xl border-2 transition-all duration-200 ${
                    focusedField === "email"
                      ? "border-glow-500 bg-glow-500/[0.04] shadow-md shadow-glow-500/10"
                      : "border-border-light bg-surface-muted/50 hover:border-glow-500/30"
                  }`}
                >
                  <span
                    className={`flex h-full w-10 items-center justify-center transition-colors ${
                      focusedField === "email" ? "text-glow-500" : "text-muted"
                    }`}
                  >
                    <Mail className="h-4 w-4" />
                  </span>
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    onFocus={() => setFocusedField("email")}
                    onBlur={() => setFocusedField(null)}
                    placeholder="admin@searchcraftdigital.com"
                    autoComplete="username"
                    autoFocus
                    required
                    className="h-full flex-1 border-none bg-transparent pr-3 text-sm font-medium text-foreground outline-none placeholder:text-tertiary"
                  />
                </div>

                {/* Password */}
                <div
                  className={`flex h-12 items-center rounded-xl border-2 transition-all duration-200 ${
                    focusedField === "password"
                      ? "border-glow-500 bg-glow-500/[0.04] shadow-md shadow-glow-500/10"
                      : "border-border-light bg-surface-muted/50 hover:border-glow-500/30"
                  }`}
                >
                  <span
                    className={`flex h-full w-10 items-center justify-center transition-colors ${
                      focusedField === "password" ? "text-glow-500" : "text-muted"
                    }`}
                  >
                    <Lock className="h-4 w-4" />
                  </span>
                  <input
                    type={showPassword ? "text" : "password"}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    onFocus={() => setFocusedField("password")}
                    onBlur={() => setFocusedField(null)}
                    placeholder="Password"
                    autoComplete="current-password"
                    required
                    className="h-full flex-1 border-none bg-transparent text-sm font-medium text-foreground outline-none placeholder:text-tertiary"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((s) => !s)}
                    tabIndex={-1}
                    className="px-3 text-muted transition-colors hover:text-foreground"
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>

                {/* Error */}
                {error && (
                  <motion.p
                    initial={{ opacity: 0, y: -4 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="rounded-lg bg-danger-bg px-3 py-2 text-xs font-medium text-danger"
                  >
                    {error}
                  </motion.p>
                )}

                {/* Submit */}
                <motion.button
                  type="submit"
                  disabled={loading}
                  whileHover={{ scale: loading ? 1 : 1.01 }}
                  whileTap={{ scale: loading ? 1 : 0.98 }}
                  className="bg-brand-cta inline-flex h-12 w-full items-center justify-center gap-2 rounded-xl text-sm font-semibold text-white shadow-flame transition-all hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {loading ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Signing in...
                    </>
                  ) : (
                    "Sign in"
                  )}
                </motion.button>
              </form>
            </div>
          </div>

          {/* Trust strip */}
          <div className="mt-6 flex items-center justify-center gap-2 text-xs font-medium text-white/55">
            <ShieldCheck className="h-3.5 w-3.5 text-flame-400" />
            Secured admin access · role-based controls
          </div>
        </motion.div>
      </div>
    </div>
  );
}
