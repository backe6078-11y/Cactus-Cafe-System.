import { useCallback, useEffect, useId, useRef, useState } from "react";

import { parseOrderQrValue } from "../utils/orderQr";
import "../styles/OrderQrScannerModal.css";

const scannerConfiguration = {
  fps: 10,
  qrbox: { width: 220, height: 220 },
  aspectRatio: 1,
};

const getCameraErrorMessage = (error) => {
  const name = error?.name || "";
  const message = String(error?.message || error || "").toLowerCase();

  if (name === "NotAllowedError" || message.includes("permission")) {
    return "Camera permission was denied. Allow camera access or enter the Order ID manually.";
  }
  if (
    name === "NotFoundError"
    || message.includes("no camera")
    || message.includes("camera device")
  ) {
    return "No camera is available on this device. Enter the Order ID manually.";
  }
  if (name === "NotReadableError" || message.includes("already in use")) {
    return "The camera could not start because it may be in use by another app.";
  }
  if (message.includes("secure") || message.includes("https")) {
    return "Camera access requires HTTPS or localhost. Enter the Order ID manually.";
  }
  return "Unable to start the camera. Check camera access or enter the Order ID manually.";
};

function OrderQrScannerModal({ onClose, onScanOrderId }) {
  const generatedId = useId();
  const scannerRegionId = `order-qr-reader-${generatedId.replace(/:/g, "")}`;
  const dialogRef = useRef(null);
  const manualInputRef = useRef(null);
  const [cameraError, setCameraError] = useState("");
  const [cameraStarting, setCameraStarting] = useState(true);
  const [scanVerifying, setScanVerifying] = useState(false);
  const [manualOrderId, setManualOrderId] = useState("");
  const [manualError, setManualError] = useState("");
  const scannerRef = useRef(null);
  const scannerStartPromiseRef = useRef(null);
  const scannerReleasePromiseRef = useRef(null);
  const scanHandledRef = useRef(false);
  const callbackRef = useRef(onScanOrderId);
  const closeRef = useRef(onClose);

  useEffect(() => {
    callbackRef.current = onScanOrderId;
  }, [onScanOrderId]);

  useEffect(() => {
    closeRef.current = onClose;
  }, [onClose]);

  const stopScanner = useCallback(async () => {
    const scanner = scannerRef.current;
    if (!scanner) return;

    if (!scannerReleasePromiseRef.current) {
      scannerReleasePromiseRef.current = (async () => {
        const startPromise = scannerStartPromiseRef.current;
        if (startPromise && !scanner.isScanning) {
          await startPromise.catch(() => {});
        }

        if (scanner.isScanning) {
          try {
            await scanner.stop();
          } catch (stopError) {
            console.warn("Unable to stop the QR camera stream:", stopError);
          }
        }
        try {
          scanner.clear();
        } catch (clearError) {
          console.warn("Unable to clear the QR camera view:", clearError);
        }
        if (scannerRef.current === scanner) scannerRef.current = null;
      })().catch((stopError) => {
        console.warn("Unable to stop the QR camera cleanly:", stopError);
      });
    }

    await scannerReleasePromiseRef.current;
  }, []);

  useEffect(() => {
    let active = true;
    scanHandledRef.current = false;
    scannerReleasePromiseRef.current = null;

    const startPromise = import("html5-qrcode").then(({ Html5Qrcode }) => {
      if (!active) return null;

      const scanner = new Html5Qrcode(scannerRegionId, { verbose: false });
      scannerRef.current = scanner;
      return scanner.start(
        { facingMode: "environment" },
        scannerConfiguration,
        async (decodedText) => {
          if (!active || scanHandledRef.current) return;
          const orderId = parseOrderQrValue(decodedText);
          if (!orderId) {
            setCameraError("This QR code does not contain a readable Order ID.");
            return;
          }

          scanHandledRef.current = true;
          setCameraError("");
          setScanVerifying(true);
          await stopScanner();
          if (active) callbackRef.current(orderId);
        },
        () => {},
      );
    }).then(() => {
      if (active) {
        setCameraStarting(false);
        setCameraError("");
      }
    }).catch((startError) => {
      if (active) {
        setCameraStarting(false);
        setCameraError(getCameraErrorMessage(startError));
      }
    });
    scannerStartPromiseRef.current = startPromise;

    return () => {
      active = false;
      void stopScanner();
    };
  }, [scannerRegionId, stopScanner]);

  useEffect(() => {
    const previousFocus = document.activeElement;
    manualInputRef.current?.focus();
    const handleKeyDown = (event) => {
      if (event.key === "Escape") {
        closeRef.current();
        return;
      }
      if (event.key !== "Tab") return;

      const focusableElements = dialogRef.current?.querySelectorAll(
        "button:not(:disabled), input:not(:disabled), [href], [tabindex]:not([tabindex='-1'])",
      );
      if (!focusableElements?.length) return;
      const firstElement = focusableElements[0];
      const lastElement = focusableElements[focusableElements.length - 1];
      if (event.shiftKey && document.activeElement === firstElement) {
        event.preventDefault();
        lastElement.focus();
      } else if (!event.shiftKey && document.activeElement === lastElement) {
        event.preventDefault();
        firstElement.focus();
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      previousFocus?.focus?.();
    };
  }, []);

  const handleManualLookup = async (event) => {
    event.preventDefault();
    if (scanHandledRef.current) return;

    const orderId = parseOrderQrValue(manualOrderId);
    if (!orderId) {
      setManualError("Enter a valid Order ID or paste a supported order QR value.");
      return;
    }

    setManualError("");
    scanHandledRef.current = true;
    setCameraError("");
    setScanVerifying(true);
    await stopScanner();
    callbackRef.current(orderId);
  };

  const cameraStatusClass = cameraError
    ? "is-error"
    : scanVerifying
      ? "is-verifying"
      : cameraStarting
        ? "is-starting"
        : "is-scanning";
  const cameraStatusText = cameraError
    || (scanVerifying
      ? "Verifying order..."
      : cameraStarting
        ? "Starting camera..."
        : "Camera ready. Hold the QR code steady inside the frame.");

  return (
    <div
      className="order-qr-scanner-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        ref={dialogRef}
        className="order-qr-scanner-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="order-qr-scanner-title"
      >
        <button
          type="button"
          className="order-qr-scanner-close"
          onClick={onClose}
          aria-label="Close QR scanner"
        >
          ×
        </button>
        <div className="order-qr-scanner-heading">
          <span className="order-qr-scanner-brand" aria-hidden="true">C</span>
          <div>
            <p className="order-qr-scanner-eyebrow">ORDER LOOKUP</p>
            <h2 id="order-qr-scanner-title">Scan Order QR</h2>
          </div>
        </div>
        <p className="order-qr-scanner-intro">
          Point the back camera at a customer’s Cactus Café Order QR.
        </p>
        <div
          id={scannerRegionId}
          className="order-qr-reader"
          aria-label="QR camera preview"
        />
        <p
          className={`order-qr-camera-status ${cameraStatusClass}`}
          role={cameraError ? "alert" : "status"}
          aria-live="polite"
        >
          <span
            className="order-qr-camera-status-indicator"
            aria-hidden="true"
          />
          {cameraStatusText}
        </p>
        <form className="order-qr-manual-form" onSubmit={handleManualLookup}>
          <label htmlFor={`${scannerRegionId}-manual`}>
            Manual Order ID Lookup
          </label>
          <div className="order-qr-manual-controls">
            <input
              id={`${scannerRegionId}-manual`}
              ref={manualInputRef}
              type="text"
              value={manualOrderId}
              onChange={(event) => {
                setManualOrderId(event.target.value);
                setManualError("");
              }}
              placeholder="Paste QR value or enter Order ID"
              autoComplete="off"
            />
            <button type="submit">Look up</button>
          </div>
          {manualError && (
            <p className="order-qr-manual-error" role="alert">{manualError}</p>
          )}
        </form>
      </section>
    </div>
  );
}

export default OrderQrScannerModal;
