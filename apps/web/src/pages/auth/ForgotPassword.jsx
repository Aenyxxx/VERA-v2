import { Link } from "react-router-dom";

import logo from "@/assets/images/logo.png";
import { ForgotPasswordForm } from "@/features/auth/ForgotPasswordForm";

// Items 93 + 94: Forgot password (admin and applicant accounts; HR and client passwords are managed by the admin).
export default function ForgotPassword() {
  return (
    <div className="w-full max-w-[440px] rounded-xl bg-card p-6 shadow-card ring-1 ring-border/80 sm:p-8">
      <div className="mb-6 flex flex-col items-center text-center">
        <img src={logo} alt="Confiable Manpower Solutions" className="mb-4 size-20 object-contain" />
        <h1 className="text-page-title font-extrabold text-heading">Reset your password</h1>
        <p className="mt-1 text-body text-muted-foreground">We will email you a 6-digit code.</p>
      </div>

      <ForgotPasswordForm />

      <p className="mt-6 text-center text-body text-muted-foreground">
        Remembered it?{" "}
        <Link to="/login" className="font-semibold text-primary hover:underline">
          Log in
        </Link>
      </p>
    </div>
  );
}
