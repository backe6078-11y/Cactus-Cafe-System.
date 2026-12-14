import { useCallback, useEffect, useRef, useState } from "react";

import { auth } from "../services/firebase";
import "../styles/EmailOtpVerification.css";

const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || "").replace(/\/+$/, "");
const SEND_CODE_ERROR_GUIDANCE =
  "Please make sure your Google/Gmail account exists and is spelled correctly, then try again.";
const VERIFY_CODE_ERROR_GUIDANCE =
  "Please check your Gmail inbox or make sure your Google account exists, then try again.";

function appendErrorGuidance(message, guidance) {
  return message.includes(guidance) ? message : `${message} ${guidance}`;
}

async function postOtpRequest(path, payload, fallbackErrorMessage) {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    const error = new Error("Your sign-in session ended. Please sign in again.");
    error.status = 401;
    throw error;
  }

  const token = await currentUser.getIdToken(true);
  const response = await fetch(`${API_BASE_URL}${path}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
  });
  const result = await response.json().catch(() => ({}));

  if (!response.ok) {
    const remainingAttempts = Number.isInteger(result.attemptsLeft)
      ? ` ${result.attemptsLeft} attempt${result.attemptsLeft === 1 ? "" : "s"} remain.`
      : "";
    const error = new Error(
      `${result.error || fallbackErrorMessage}${remainingAttempts}`
    );
    error.status = response.status;
    error.cooldownSeconds = result.cooldownSeconds;
    throw error;
  }

  return result;
}

function EmailOtpVerification({
  mode = "card",
  onContinue,
  onClose,
  onVerified,
}) {
  const [code, setCode] = useState("");
  const [errorMessage, setErrorMessage] = useState("");
  const [infoMessage, setInfoMessage] = useState("");
  const [isSending, setIsSending] = useState(false);
  const [isVerifying, setIsVerifying] = useState(false);
  const [isVerified, setIsVerified] = useState(false);
  const [cooldownUntil, setCooldownUntil] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const initialSendStarted = useRef(false);
  const currentEmail = auth.currentUser?.email || "";
  const cooldownSeconds = Math.max(
    0,
    Math.ceil((cooldownUntil - now) / 1000)
  );

  const sendCode = useCallback(async () => {
    if (isSending || isVerified || cooldownSeconds > 0) return;

    setErrorMessage("");
    setInfoMessage("");
    setIsSending(true);

    try {
      const result = await postOtpRequest(
        "/api/send-verification-code",
        {},
        `We could not send the verification code. ${SEND_CODE_ERROR_GUIDANCE}`
      );
      setInfoMessage(result.message);
      setCooldownUntil(Date.now() + result.cooldownSeconds * 1000);
      setNow(Date.now());
    } catch (error) {
      const message = error.status === 401
        || Number.isFinite(error.cooldownSeconds)
        ? error.message
        : appendErrorGuidance(error.message, SEND_CODE_ERROR_GUIDANCE);
      setErrorMessage(message);
      if (Number.isFinite(error.cooldownSeconds)) {
        setCooldownUntil(Date.now() + error.cooldownSeconds * 1000);
        setNow(Date.now());
      }
    } finally {
      setIsSending(false);
    }
  }, [cooldownSeconds, isSending, isVerified]);

  useEffect(() => {
    if (!initialSendStarted.current) {
      initialSendStarted.current = true;
      void sendCode();
    }
  }, [sendCode]);

  useEffect(() => {
    if (cooldownSeconds <= 0) return undefined;

    const timerId = window.setTimeout(() => setNow(Date.now()), 1000);
    return () => window.clearTimeout(timerId);
  }, [cooldownSeconds]);

  const handleCodeChange = (event) => {
    setCode(event.target.value.replace(/\D/g, "").slice(0, 6));
    setErrorMessage("");
  };

  const handleVerify = async (event) => {
    event.preventDefault();
    if (isVerifying || isVerified) return;

    setErrorMessage("");
    setInfoMessage("");
    setIsVerifying(true);

    try {
      const result = await postOtpRequest(
        "/api/verify-email-code",
        { code },
        `Invalid or expired verification code. ${VERIFY_CODE_ERROR_GUIDANCE}`
      );
      setIsVerified(true);
      setInfoMessage(result.message);
      onVerified?.();
    } catch (error) {
      const message = error.status === 401 || error.status === 429
        ? error.message
        : appendErrorGuidance(error.message, VERIFY_CODE_ERROR_GUIDANCE);
      setErrorMessage(message);
    } finally {
      setIsVerifying(false);
    }
  };

  const handleClose = async () => {
    if (isVerifying) return;

    setCode("");
    setErrorMessage("");
    setInfoMessage("");

    try {
      await onClose?.();
    } catch (error) {
      setErrorMessage(
        error instanceof Error
          ? error.message
          : "We could not close email verification. Please try again."
      );
    }
  };

  const content = (
    <section
      className="email-otp-panel"
      aria-labelledby="email-otp-title"
    >
      <div className="email-otp-heading">
        <div className="email-otp-heading-copy">
          <p className="email-otp-eyebrow">
            CACTUS CAFÉ · ACCOUNT SECURITY
          </p>
          <h2 id="email-otp-title">
            {isVerified ? "Gmail verified" : "Verify your email"}
          </h2>
        </div>
        {mode === "modal" && onClose && !isVerified && (
          <button
            aria-label="Close email verification"
            className="email-otp-close"
            disabled={isVerifying}
            onClick={handleClose}
            type="button"
          >
            ×
          </button>
        )}
      </div>
      {isVerified ? (
        <>
          <div className="email-otp-feedback email-otp-success" role="status">
            Your Gmail address has been verified successfully.
          </div>
          {onContinue && (
            <button
              className="email-otp-primary"
              onClick={onContinue}
              type="button"
            >
              Continue to Cactus Café
            </button>
          )}
        </>
      ) : (
        <>
          <p className="email-otp-description">
            Enter the 6-digit code sent to{" "}
            <strong>{currentEmail || "your account email"}</strong>.
          </p>
          <p className="email-otp-tip">
            Tip: check your Inbox, Updates, or Spam folder.
          </p>

          {infoMessage && (
            <p className="email-otp-feedback email-otp-info" role="status">
              {infoMessage}
            </p>
          )}
          {errorMessage && (
            <p className="email-otp-feedback email-otp-error" role="alert">
              {errorMessage}
            </p>
          )}

          <form onSubmit={handleVerify}>
            <label htmlFor="email-otp-code">6-digit verification code</label>
            <input
              autoComplete="one-time-code"
              autoFocus={mode === "modal"}
              className="email-otp-input"
              id="email-otp-code"
              inputMode="numeric"
              maxLength={6}
              onChange={handleCodeChange}
              pattern="[0-9]{6}"
              placeholder="000000"
              value={code}
              aria-describedby="email-otp-tip"
              disabled={isVerifying}
              required
            />
            <p className="email-otp-sr-only" id="email-otp-tip">
              Check your Inbox, Updates, or Spam folder for the code.
            </p>
            <button
              className="email-otp-primary"
              disabled={isVerifying || code.length !== 6}
              type="submit"
            >
              {isVerifying ? "Verifying..." : "Verify Code"}
            </button>
            {isVerifying && (
              <p
                className="email-otp-verifying"
                role="status"
                aria-live="polite"
              >
                <span className="email-otp-spinner" aria-hidden="true" />
                Verifying code...
              </p>
            )}
          </form>

          <div className="email-otp-resend-row">
            <span>Didn’t receive the email?</span>
            <button
              className="email-otp-resend"
              disabled={isSending || isVerifying || cooldownSeconds > 0}
              onClick={sendCode}
              type="button"
            >
              {isSending
                ? "Sending..."
                : cooldownSeconds > 0
                  ? `Resend code in ${cooldownSeconds}s`
                  : "Resend code"}
            </button>
          </div>
          <p className="email-otp-expiry">
            Your code expires 10 minutes after it is sent.
          </p>
        </>
      )}
    </section>
  );

  if (mode === "modal") {
    return (
      <div className="email-otp-backdrop">
        <div
          className="email-otp-dialog"
          role="dialog"
          aria-modal="true"
          aria-labelledby="email-otp-title"
        >
          {content}
        </div>
      </div>
    );
  }

  return <div className="email-otp-card">{content}</div>;
}

export default EmailOtpVerification;
