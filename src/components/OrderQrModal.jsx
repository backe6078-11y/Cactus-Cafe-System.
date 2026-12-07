import { useEffect, useRef, useState } from "react";
import { QRCodeSVG } from "qrcode.react";

import { buildOrderQrValue } from "../utils/orderQr";
import "../styles/OrderQrModal.css";

const getFulfillmentLabel = (order) => {
  const types = [order?.orderType, order?.fulfillmentType]
    .map((type) => String(type || "").trim().toLowerCase());
  return types.includes("delivery") ? "Delivery" : "Pickup";
};

function OrderQrModal({ order, onClose }) {
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState("");
  const dialogRef = useRef(null);
  const qrRef = useRef(null);
  const onCloseRef = useRef(onClose);
  const downloadingRef = useRef(downloading);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    downloadingRef.current = downloading;
  }, [downloading]);

  useEffect(() => {
    const previousFocus = document.activeElement;
    const focusableElements = dialogRef.current?.querySelectorAll(
      "button:not(:disabled), [href], input:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex='-1'])",
    );
    focusableElements?.[0]?.focus();
    const handleKeyDown = (event) => {
      if (event.key === "Escape" && !downloadingRef.current) {
        onCloseRef.current();
        return;
      }
      if (event.key !== "Tab") return;

      const elements = dialogRef.current?.querySelectorAll(
        "button:not(:disabled), [href], input:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex='-1'])",
      );
      if (!elements?.length) return;
      const firstElement = elements[0];
      const lastElement = elements[elements.length - 1];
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

  const handleDownload = async () => {
    const svg = qrRef.current?.querySelector("svg");
    if (!svg) {
      setDownloadError("The QR image is not ready to download.");
      return;
    }

    let svgUrl = "";
    let pngUrl = "";
    try {
      downloadingRef.current = true;
      setDownloading(true);
      setDownloadError("");
      const svgMarkup = new XMLSerializer().serializeToString(svg);
      svgUrl = URL.createObjectURL(
        new Blob([svgMarkup], { type: "image/svg+xml;charset=utf-8" }),
      );
      const image = new Image();
      await new Promise((resolve, reject) => {
        image.onload = resolve;
        image.onerror = () => reject(new Error("Unable to render the QR image."));
        image.src = svgUrl;
      });

      const canvas = document.createElement("canvas");
      const exportSize = 660;
      canvas.width = exportSize;
      canvas.height = exportSize;
      const context = canvas.getContext("2d");
      if (!context) throw new Error("Unable to prepare a PNG image.");
      context.fillStyle = "#ffffff";
      context.fillRect(0, 0, exportSize, exportSize);
      context.drawImage(image, 0, 0, exportSize, exportSize);

      const pngBlob = await new Promise((resolve, reject) => {
        canvas.toBlob((blob) => {
          if (blob) resolve(blob);
          else reject(new Error("Unable to export the QR image as PNG."));
        }, "image/png");
      });
      pngUrl = URL.createObjectURL(pngBlob);

      const downloadLink = document.createElement("a");
      downloadLink.href = pngUrl;
      downloadLink.download = `cactus-cafe-order-${order.id}.png`;
      downloadLink.click();
    } catch (downloadFailure) {
      console.error("Unable to download the order QR image:", downloadFailure);
      setDownloadError("Could not download the QR image. Please try again.");
    } finally {
      if (svgUrl) URL.revokeObjectURL(svgUrl);
      if (pngUrl) {
        window.setTimeout(() => URL.revokeObjectURL(pngUrl), 1000);
      }
      downloadingRef.current = false;
      setDownloading(false);
    }
  };

  return (
    <div
      className="order-qr-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !downloading) onClose();
      }}
    >
      <section
        ref={dialogRef}
        className="order-qr-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="order-qr-title"
        tabIndex={-1}
      >
        <button
          type="button"
          className="order-qr-close"
          onClick={onClose}
          disabled={downloading}
          aria-label="Close order QR"
        >
          ×
        </button>
        <p className="order-qr-eyebrow">CACTUS CAFÉ ORDER</p>
        <h2 id="order-qr-title">Your Order QR</h2>
        <div className="order-qr-code" ref={qrRef}>
          <QRCodeSVG
            value={buildOrderQrValue(order.id)}
            size={220}
            level="M"
            includeMargin={true}
            bgColor="#ffffff"
            fgColor="#173d2b"
            title={`QR code for order ${order.id}`}
          />
        </div>
        <p className="order-qr-id-label">ORDER ID</p>
        <code className="order-qr-id">{order.id}</code>
        <span className="order-qr-fulfillment">
          {getFulfillmentLabel(order)}
        </span>
        {downloadError && (
          <p className="order-qr-error" role="alert">{downloadError}</p>
        )}
        <button
          type="button"
          className="order-qr-download"
          onClick={handleDownload}
          disabled={downloading}
        >
          {downloading ? "Preparing PNG..." : "Download QR (PNG)"}
        </button>
      </section>
    </div>
  );
}

export default OrderQrModal;
