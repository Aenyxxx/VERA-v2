import { Link, useLocation } from "react-router-dom";

import logo from "@/assets/images/logo.png";
import { LoginForm } from "@/features/auth/LoginForm";

const PASSWORD_CHANGED = "Password changed. Please sign in with your new password.";

// Google sign-in is deferred (ROADMAP §6), so it is not shown. Items 93 + 94: Forgot password? opens /forgot-password,
// which comes back here with state.passwordChanged after a reset.
export default function Login() {
  const location = useLocation();

  return (
    <div className="w-full max-w-[440px] rounded-xl bg-card p-6 shadow-card ring-1 ring-border/80 sm:p-8">
      <div className="mb-6 flex flex-col items-center text-center">
        <img src={logo} alt="Confiable Manpower Solutions" className="mb-4 size-24 object-contain" />
        <h1 className="text-page-title font-extrabold text-heading">Welcome to VERA</h1>
        <p className="mt-1 text-body-lg font-medium text-text">Virtual Employment and Recruitment Assistant</p>
      </div>

      {location.state?.passwordChanged && (
        <p role="status" className="mb-4 rounded-md bg-success-soft px-3 py-2 text-body text-success">
          {PASSWORD_CHANGED}
        </p>
      )}

      <LoginForm />

      <p className="mt-4 text-center text-body">
        <Link to="/forgot-password" className="font-semibold text-primary hover:underline">
          Forgot password?
        </Link>
      </p>

      <p className="mt-6 text-center text-body text-muted-foreground">
        Don&apos;t have an account?{" "}
        <Link to="/signup" className="font-semibold text-primary hover:underline">
          Create account
        </Link>
      </p>
    </div>
  );
}
