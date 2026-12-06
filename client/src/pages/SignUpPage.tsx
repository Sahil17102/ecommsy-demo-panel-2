import { useState, useEffect } from "react";
import { Link, useNavigate } from "react-router-dom";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowLeft, ShieldCheck, Truck, MapPin } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import type { User } from "@/contexts/AuthContext";
import { AppLogo } from "@/components/common/AppLogo";
import { useSendOtp, useVerifyOtp, useLoginWithPassword } from "@/queries/useAuth";
import { AuthBackground } from "@/components/auth/AuthBackground";
import { IdentifierStep } from "@/components/auth/IdentifierStep";
import { OtpVerificationStep } from "@/components/auth/OtpVerificationStep";

const TRUST = [
  { icon: <ShieldCheck className="h-3.5 w-3.5" />, label: "Bank-grade security" },
  { icon: <Truck className="h-3.5 w-3.5" />, label: "25+ couriers" },
  { icon: <MapPin className="h-3.5 w-3.5" />, label: "29,000+ pincodes" },
];

// ── Constants ──

const RESEND_COOLDOWN = 30; // seconds

// ── Types ──

type LoginMethod = "otp" | "password";
type AuthStep = "identifier" | "otp";

// ── Main page ──

export function SignUpPage() {
  const navigate = useNavigate();
  const { login, user } = useAuth();

  // OTP flow state
  const [step, setStep] = useState<AuthStep>("identifier");
  const [identifier, setIdentifier] = useState("");
  const [isNewUser, setIsNewUser] = useState(false);
  const [resendTimer, setResendTimer] = useState(0);

  // Login method
  const [loginMethod, setLoginMethod] = useState<LoginMethod>("otp");

  const sendOtpMutation = useSendOtp();
  const verifyOtpMutation = useVerifyOtp();
  const loginPasswordMutation = useLoginWithPassword();

  const loading = sendOtpMutation.isPending || verifyOtpMutation.isPending || loginPasswordMutation.isPending;
  const error = sendOtpMutation.error?.message ?? verifyOtpMutation.error?.message ?? loginPasswordMutation.error?.message ?? null;

  // Redirect if already logged in
  useEffect(() => {
    if (!user) return;
    navigate(user.onboardingComplete ? "/home" : "/onboarding", { replace: true });
  }, [user, navigate]);

  // Resend countdown
  useEffect(() => {
    if (resendTimer <= 0) return;
    const id = setTimeout(() => setResendTimer((t) => t - 1), 1000);
    return () => clearTimeout(id);
  }, [resendTimer]);

  // ── Helpers ──

  function afterLogin(resultUser: User, newUser = false) {
    login(resultUser);
    navigate(newUser || !resultUser.onboardingComplete ? "/onboarding" : "/home", {
      replace: true,
    });
  }

  function resetMutations() {
    sendOtpMutation.reset();
    verifyOtpMutation.reset();
    loginPasswordMutation.reset();
  }

  // ── OTP flow ──

  async function sendOtp() {
    resetMutations();
    const result = await sendOtpMutation.mutateAsync(identifier.trim());
    setIsNewUser(result.isNewUser);
    setStep("otp");
    setResendTimer(RESEND_COOLDOWN);
  }

  async function handleIdentifierSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!identifier.trim()) return;
    try { await sendOtp(); } catch { /* captured by mutation */ }
  }

  async function handleOtpComplete(code: string) {
    resetMutations();
    try {
      const result = await verifyOtpMutation.mutateAsync({ identifier: identifier.trim(), code });
      afterLogin(result.user, result.isNewUser);
    } catch { /* captured by mutation */ }
  }

  async function handleResend() {
    if (resendTimer > 0) return;
    try { await sendOtp(); } catch { /* captured by mutation */ }
  }

  // ── Password flow ──

  async function handlePasswordSubmit(password: string) {
    resetMutations();
    try {
      const result = await loginPasswordMutation.mutateAsync({ identifier: identifier.trim(), password });
      afterLogin(result.user);
    } catch { /* captured by mutation */ }
  }

  function switchLoginMethod(method: LoginMethod) {
    setLoginMethod(method);
    resetMutations();
  }

  function goBack() {
    setStep("identifier");
    resetMutations();
  }

  return (
    <div className="relative min-h-screen">
      <AuthBackground />

      <div className="relative z-10 flex min-h-screen flex-col items-center justify-center px-4 py-10 sm:px-6 sm:py-12">
        {/* Back to home */}
        <Link
          to="/"
          className="mb-6 inline-flex items-center gap-1.5 text-xs font-medium text-white/70 no-underline transition-colors hover:text-white"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to home
        </Link>

        <motion.div
          initial={{ opacity: 0, y: 18, scale: 0.985 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
          className="w-full max-w-md"
        >
          {/* Auth card */}
          <div className="relative overflow-hidden rounded-[1.75rem] bg-white shadow-float ring-1 ring-black/5">
            {/* gradient top edge */}
            <div className="bg-brand-gradient h-1.5 w-full" />

            <div className="px-6 pb-7 pt-7 sm:px-9 sm:pb-9">
              <div className="mb-7 flex justify-center">
                <AppLogo size="md" to={undefined} />
              </div>

              <AnimatePresence mode="wait">
                {step === "identifier" ? (
                  <IdentifierStep
                    loginMethod={loginMethod}
                    identifier={identifier}
                    loading={loading}
                    error={error}
                    onLoginMethodChange={switchLoginMethod}
                    onIdentifierChange={setIdentifier}
                    onOtpSubmit={handleIdentifierSubmit}
                    onPasswordSubmit={handlePasswordSubmit}
                    onGoogleSuccess={afterLogin}
                  />
                ) : (
                  <OtpVerificationStep
                    identifier={identifier}
                    isNewUser={isNewUser}
                    loading={loading}
                    error={error}
                    resendTimer={resendTimer}
                    onBack={goBack}
                    onOtpComplete={handleOtpComplete}
                    onResend={handleResend}
                  />
                )}
              </AnimatePresence>
            </div>
          </div>

          {/* Trust strip */}
          <div className="mt-6 flex flex-wrap items-center justify-center gap-x-5 gap-y-2">
            {TRUST.map((t) => (
              <span key={t.label} className="inline-flex items-center gap-1.5 text-xs font-medium text-white/55">
                <span className="text-flame-400">{t.icon}</span>
                {t.label}
              </span>
            ))}
          </div>
        </motion.div>
      </div>
    </div>
  );
}
