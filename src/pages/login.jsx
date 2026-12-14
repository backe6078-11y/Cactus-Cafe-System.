import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import {
  browserLocalPersistence,
  browserSessionPersistence,
  onAuthStateChanged,
  sendPasswordResetEmail,
  setPersistence,
  signOut,
} from "firebase/auth";
import { doc, getDoc } from "firebase/firestore";

import "../styles/Login.css";
import EmailOtpVerification from "../components/EmailOtpVerification";
import { login, signInWithGoogle } from "../services/authService";
import { auth, db } from "../services/firebase";
import { getEffectiveRole } from "../utils/userRole";
import { useAuth } from "../context/Authcontext";
import {
  getPendingEmailVerificationReturnTo,
  savePendingEmailVerificationReturnTo,
} from "../utils/emailVerificationFlow";

const logLoginFailure = (stage, error) => {
  const code =
    typeof error?.code === "string" && /^[a-z0-9/_-]+$/i.test(error.code)
      ? error.code
      : "unknown";
  console.error("Login operation failed:", { stage, code });
};

const getPasswordResetErrorMessage = (errorCode) => {
  switch (errorCode) {
    case "auth/invalid-email":
      return "Enter a valid email address.";
    case "auth/too-many-requests":
      return "Too many reset requests. Please wait a while before trying again.";
    case "auth/user-not-found":
      return "We couldn't send a reset link for that address. Check the email, or use Continue with Google if you registered that way.";
    case "auth/network-request-failed":
      return "Network error. Check your connection and try again.";
    default:
      return "We couldn't send the reset link. Please try again.";
  }
};

function Login() {
  const navigate = useNavigate();
  const location = useLocation();
  const {
    user: authUser,
    role: authRole,
    loading: authLoading,
    roleError,
    clearVerificationReturnTo,
  } = useAuth();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [isForgotPasswordOpen, setIsForgotPasswordOpen] = useState(false);
  const [isPasswordResetLoading, setIsPasswordResetLoading] = useState(false);
  const [passwordResetMessage, setPasswordResetMessage] = useState("");
  const [passwordResetMessageType, setPasswordResetMessageType] = useState("");
  const resetEmailInputRef = useRef(null);

  const [message, setMessage] = useState("");
  const [messageType, setMessageType] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [isGoogleLoading, setIsGoogleLoading] = useState(false);
  const [showEmailOtpForUid, setShowEmailOtpForUid] = useState("");
  const verificationReturnTo = authUser?.emailVerificationReturnTo
    || getPendingEmailVerificationReturnTo(authUser?.uid, location.state);

  const hasPendingEmailVerification = !authLoading
    && Boolean(authUser)
    && authRole === "customer"
    && !roleError
    && authUser.emailOtpVerified !== true;

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (currentUser) => {
      if (!currentUser) setShowEmailOtpForUid("");
    });
    return unsubscribe;
  }, []);

  useEffect(() => {
    if (isForgotPasswordOpen) resetEmailInputRef.current?.focus();
  }, [isForgotPasswordOpen]);

  const continueCustomerLogin = (profile) => {
    const currentUser = auth.currentUser;
    const accountEmail = currentUser?.email?.toLowerCase();
    const returnTo = authUser?.uid === currentUser?.uid
      ? authUser.emailVerificationReturnTo
        || getPendingEmailVerificationReturnTo(
          currentUser?.uid,
          location.state,
        )
      : getPendingEmailVerificationReturnTo(
        currentUser?.uid,
        location.state,
      );
    const isVerified = profile.emailOtpVerified === true
      && typeof profile.verifiedEmail === "string"
      && profile.verifiedEmail.toLowerCase() === accountEmail;

    if (!isVerified) {
      savePendingEmailVerificationReturnTo(currentUser?.uid, returnTo);
      setShowEmailOtpForUid(currentUser?.uid || "");
      return;
    }

    clearVerificationReturnTo();
    navigate(returnTo, { replace: true, state: null });
  };

  const getFriendlyErrorMessage = (errorCode) => {
    switch (errorCode) {
      case "auth/invalid-credential":
      case "auth/wrong-password":
        return "Incorrect email or password. Please try again.";

      case "auth/invalid-email":
        return "Please enter a valid email address.";

      case "auth/user-not-found":
        return "No account was found with this email address.";

      case "auth/too-many-requests":
        return "Too many login attempts. Please try again later.";

      case "auth/user-disabled":
        return "This account has been disabled. Please contact Cactus Cafe.";

      case "auth/network-request-failed":
        return "Network error. Please check your internet connection.";

      case "auth/unsupported-persistence-type":
      case "auth/invalid-persistence-type":
      case "auth/operation-not-supported-in-this-environment":
        return "This browser cannot save the selected login session. Please try another browser or update your browser settings.";

      case "auth/popup-closed-by-user":
      case "auth/cancelled-popup-request":
        return "Google sign-in was cancelled. Try again when you are ready.";

      case "auth/popup-blocked":
        return "Your browser blocked the Google sign-in window. Allow pop-ups and try again.";

      case "auth/account-exists-with-different-credential":
        return "An account already uses this email with another sign-in method. Sign in with that method instead; accounts are not automatically linked.";

      case "auth/credential-already-in-use":
        return "This Google account is already associated with another account. Sign in using the existing account; no accounts were linked.";

      case "profile/create-failed":
        return "Google sign-in succeeded, but your profile could not be saved. Try Google sign-in again to retry.";

      default:
        return "Login failed. Please try again.";
    }
  };

  const showMessage = (text, type = "error") => {
    setMessage(text);
    setMessageType(type);
  };

  const handleLogin = async (event) => {
    event.preventDefault();

    if (isLoading) return;

    setMessage("");
    setMessageType("");

    const cleanEmail = email.trim().toLowerCase();

    if (!cleanEmail || !password) {
      showMessage("Please enter both your email address and password.");
      return;
    }

    try {
      setIsLoading(true);

      await setPersistence(
        auth,
        rememberMe ? browserLocalPersistence : browserSessionPersistence
      );
      await login(cleanEmail, password);

      const currentUser = auth.currentUser;

      if (!currentUser) {
        throw new Error("Unable to retrieve the authenticated user.");
      }

      const userRef = doc(db, "users", currentUser.uid);
      const userSnapshot = await getDoc(userRef);

      if (!userSnapshot.exists()) {
        showMessage(
          "Your account was authenticated, but your user profile could not be found."
        );
        return;
      }

      const userData = userSnapshot.data();
      const userRole = getEffectiveRole(userData);

      if (userRole === "rider") {
        navigate("/rider", { replace: true });
        return;
      }

      if (userRole === "admin") {
        navigate("/admin/monthly-records", { replace: true });
        return;
      }

      if (userRole === "staff") {
        navigate("/admin/orders", { replace: true });
        return;
      }

      if (userData.role === "voter") {
        navigate("/voter", { replace: true });
        return;
      }

      if (userRole === "customer") {
        continueCustomerLogin(userData);
        return;
      }

      showMessage(
        "Your account does not have a valid user role. Please contact the administrator."
      );
    } catch (error) {
      logLoginFailure("email-password-sign-in", error);
      showMessage(getFriendlyErrorMessage(error?.code));
    } finally {
      setIsLoading(false);
    }
  };

  const handleSendPasswordReset = async (event) => {
    event.preventDefault();
    if (isPasswordResetLoading) return;

    const cleanEmail = email.trim();
    setPasswordResetMessage("");
    setPasswordResetMessageType("");

    if (!cleanEmail) {
      setPasswordResetMessage("Enter your Gmail address to continue.");
      setPasswordResetMessageType("error");
      return;
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setPasswordResetMessage("Enter a valid email address.");
      setPasswordResetMessageType("error");
      return;
    }

    try {
      setIsPasswordResetLoading(true);
      await sendPasswordResetEmail(auth, cleanEmail);
      setPasswordResetMessage(
        "If an account can receive a reset email at this address, a link has been sent. Check your Gmail inbox and spam folder. If you registered with Google, click Continue with Google instead."
      );
      setPasswordResetMessageType("success");
    } catch (error) {
      logLoginFailure("password-reset-email", error);
      setPasswordResetMessage(getPasswordResetErrorMessage(error?.code));
      setPasswordResetMessageType("error");
    } finally {
      setIsPasswordResetLoading(false);
    }
  };

  const handleGoogleLogin = async () => {
    if (isLoading || isPasswordResetLoading) return;

    setMessage("");
    setMessageType("");

    try {
      setIsLoading(true);
      setIsGoogleLoading(true);

      await setPersistence(
        auth,
        rememberMe ? browserLocalPersistence : browserSessionPersistence
      );
      const { profile } = await signInWithGoogle();

      const userRole = getEffectiveRole(profile);

      if (userRole === "rider") {
        navigate("/rider", { replace: true });
        return;
      }

      if (userRole === "admin") {
        navigate("/admin/monthly-records", { replace: true });
        return;
      }

      if (userRole === "staff") {
        navigate("/admin/orders", { replace: true });
        return;
      }

      if (userRole === "customer") {
        continueCustomerLogin(profile);
        return;
      }

      showMessage(
        "Your account does not have a valid customer or admin role. Please contact the administrator."
      );
    } catch (error) {
      logLoginFailure("google-sign-in", error);
      showMessage(getFriendlyErrorMessage(error?.code));
    } finally {
      setIsLoading(false);
      setIsGoogleLoading(false);
    }
  };

  const handleCancelEmailVerification = async () => {
    try {
      await signOut(auth);
    } catch (error) {
      logLoginFailure("cancel-email-verification", error);
      throw new Error(
        "We could not end this verification session. Please try again.",
        { cause: error }
      );
    }

    clearVerificationReturnTo();
    setShowEmailOtpForUid("");
    setPassword("");
    setMessage("");
    setMessageType("");
  };

  if (
    hasPendingEmailVerification
    || (authUser?.uid && showEmailOtpForUid === authUser.uid)
  ) {
    return (
      <main className="login-page">
        <EmailOtpVerification
          mode="modal"
          onClose={handleCancelEmailVerification}
          onContinue={() => {
            clearVerificationReturnTo();
            navigate(verificationReturnTo, { replace: true, state: null });
          }}
        />
      </main>
    );
  }

  return (
    <main className="login-page">
      <Link
        to="/"
        className="login-brand"
        aria-label="Cactus Cafe home"
      >
        <span className="login-brand-mark">C</span>
        <span>Cactus Cafe</span>
      </Link>

      <section
        className="login-card"
        aria-labelledby="login-title"
      >
        <Link
          to="/"
          className="login-close"
          aria-label="Return to home"
        >
          ×
        </Link>

        <header className="login-header">
          <p className="login-eyebrow">
            {isForgotPasswordOpen ? "ACCOUNT RECOVERY" : "WELCOME BACK"}
          </p>

          <h1 id="login-title" className="login-title">
            {isForgotPasswordOpen ? "Reset your password" : "Log in"}
          </h1>

          <p className="login-subtitle">
            {isForgotPasswordOpen
              ? "We’ll help you get back into your account."
              : "Enter your account details to continue."}
          </p>
        </header>

        {isForgotPasswordOpen ? (
          <section className="forgot-password-view">
            <p id="password-reset-helper" className="forgot-password-helper">
              Enter your Gmail address to receive a password reset link. If you
              originally signed in with the Continue with Google button, you
              don't need a separate password—just click Continue with Google.
            </p>

            {passwordResetMessage && (
              <div
                className={
                  passwordResetMessageType === "success"
                    ? "success-message"
                    : "error-message"
                }
                role={passwordResetMessageType === "success" ? "status" : "alert"}
                aria-live="polite"
              >
                <span className="message-symbol" aria-hidden="true">
                  {passwordResetMessageType === "success" ? "✓" : "!"}
                </span>
                <span>{passwordResetMessage}</span>
              </div>
            )}

            <form
              onSubmit={handleSendPasswordReset}
              className="forgot-password-form"
              noValidate
            >
              <div className="form-group">
                <label htmlFor="reset-email" className="form-label">
                  Gmail address
                </label>
                <input
                  ref={resetEmailInputRef}
                  id="reset-email"
                  name="email"
                  type="email"
                  className="form-input"
                  placeholder="you@gmail.com"
                  value={email}
                  onChange={(event) => {
                    setEmail(event.target.value);
                    setPasswordResetMessage("");
                    setPasswordResetMessageType("");
                  }}
                  autoComplete="email"
                  autoCapitalize="none"
                  spellCheck="false"
                  aria-describedby="password-reset-helper"
                  disabled={isPasswordResetLoading}
                  required
                />
              </div>

              <button
                type="submit"
                className="login-button"
                disabled={isPasswordResetLoading || isLoading}
                aria-busy={isPasswordResetLoading}
              >
                {isPasswordResetLoading && (
                  <span className="button-loader" aria-hidden="true" />
                )}
                {isPasswordResetLoading
                  ? "Sending reset link..."
                  : "Send Reset Link"}
              </button>
            </form>

            <button
              type="button"
              className="forgot-password-back"
              disabled={isPasswordResetLoading}
              onClick={() => {
                setIsForgotPasswordOpen(false);
                setPasswordResetMessage("");
                setPasswordResetMessageType("");
              }}
            >
              Back to Log in
            </button>
          </section>
        ) : (
          <>
            {message && (
              <div
                className={
                  messageType === "success"
                    ? "success-message"
                    : "error-message"
                }
                role="alert"
                aria-live="polite"
              >
                <span className="message-symbol" aria-hidden="true">
                  {messageType === "success" ? "✓" : "!"}
                </span>
                <span>{message}</span>
              </div>
            )}

            <form onSubmit={handleLogin} className="login-form">
              <div className="form-group">
                <label htmlFor="email" className="form-label">
                  Email address
                </label>

              <input
                  id="email"
                  name="email"
                  type="email"
                  className="form-input"
                  placeholder="you@example.com"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  autoComplete="email"
                  autoCapitalize="none"
                  spellCheck="false"
                  disabled={isLoading}
                  required
                />
              </div>

              <div className="form-group">
                <label htmlFor="password" className="form-label">
                  Password
                </label>

                <div className="password-wrapper">
                  <input
                    id="password"
                    name="password"
                    type={showPassword ? "text" : "password"}
                    className="form-input password-input"
                    placeholder="Enter your password"
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    autoComplete="current-password"
                    disabled={isLoading}
                    required
                  />

                  <button
                    type="button"
                    className="password-toggle"
                    onClick={() =>
                      setShowPassword((current) => !current)
                    }
                    disabled={isLoading}
                    aria-label={
                      showPassword ? "Hide password" : "Show password"
                    }
                    aria-pressed={showPassword}
                  >
                    {showPassword ? "Hide" : "Show"}
                  </button>
                </div>

                <button
                  type="button"
                  className="forgot-password-link"
                  disabled={isLoading}
                  onClick={() => {
                    setMessage("");
                    setMessageType("");
                    setPasswordResetMessage("");
                    setPasswordResetMessageType("");
                    setIsForgotPasswordOpen(true);
                  }}
                >
                  Forgot password?
                </button>
              </div>

              <div className="login-options">
                <label className="remember-option">
                  <input
                    type="checkbox"
                    name="remember"
                    checked={rememberMe}
                    onChange={(event) => setRememberMe(event.target.checked)}
                    disabled={isLoading}
                  />
                  <span>Remember me</span>
                </label>

                <a
                  href="mailto:support@cactuscafe.com"
                  className="help-link"
                >
                  Need help?
                </a>
              </div>

              <button
                type="submit"
                className="login-button"
                disabled={isLoading}
                aria-busy={isLoading}
              >
                {isLoading && (
                  <span className="button-loader" aria-hidden="true" />
                )}

                {isGoogleLoading
                  ? "Signing in with Google..."
                  : isLoading
                    ? "Logging in..."
                    : "Log in"}
              </button>
            </form>
          </>
        )}

        <button
          type="button"
          className="login-button"
          style={{
            marginTop: 12,
            border: "1px solid #28734a",
            background: "#fff",
            color: "#28734a",
            boxShadow: "none",
          }}
          onClick={handleGoogleLogin}
          disabled={isLoading || isPasswordResetLoading}
          aria-busy={isLoading}
        >
          <svg
            aria-hidden="true"
            focusable="false"
            width="18"
            height="18"
            viewBox="0 0 48 48"
          >
            <path
              fill="#4285F4"
              d="M43.6 24.5c0-1.6-.1-3.1-.4-4.5H24v8.5h11c-.5 2.7-2 5-4.3 6.5l7 5.4c4.1-3.8 6.4-9.4 6.4-15.9z"
            />
            <path
              fill="#34A853"
              d="M24 44c5.8 0 10.7-1.9 14.2-5.1l-7-5.4c-1.9 1.3-4.3 2-7.2 2-5.5 0-10.2-3.7-11.9-8.7l-7.2 5.6C8.4 39.3 15.6 44 24 44z"
            />
            <path
              fill="#FBBC05"
              d="M12.1 26.8c-.4-1.3-.6-2.7-.6-4.2s.2-2.9.6-4.2l-7.2-5.6C3.4 16.1 2.5 19.3 2.5 22.6s.9 6.5 2.4 9.8l7.2-5.6z"
            />
            <path
              fill="#EA4335"
              d="M24 9.5c3.1 0 5.9 1.1 8.1 3.2l6.1-6.1C34.5 3.1 29.8 1 24 1 13.4 1 4.4 6.6.1 15.7l7.2 5.6C8.7 14.3 15.2 9.5 24 9.5z"
            />
          </svg>
          {isGoogleLoading ? "Connecting to Google..." : "Continue with Google"}
        </button>

        <footer className="login-footer">
          <p>
            Review our{" "}
            <Link className="login-legal-link" to="/terms">
              Terms of Use
            </Link>{" "}
            and{" "}
            <Link className="login-legal-link" to="/privacy">
              Privacy Notice
            </Link>
            .
          </p>
          <p className="login-register-prompt">
            New to Cactus Café? <Link to="/register">Create an account</Link>
          </p>
        </footer>
      </section>
    </main>
  );
}

export default Login;