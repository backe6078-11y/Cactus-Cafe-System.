import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  collection,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  serverTimestamp,
  where,
  writeBatch,
} from "firebase/firestore";

import OrderQrScannerModal from "../components/OrderQrScannerModal";
import { useAuth } from "../context/Authcontext";
import { registerMobileRefreshHandler } from "../utils/mobileRefresh";
import { DELIVERY_WAITING_FEE, hasDeliveryWaitingFee } from "../utils/orderStatus";
import { parseOrderQrValue } from "../utils/orderQr";
import { db } from "../services/firebase";
import "../styles/RiderDashboard.css";

const manilaDateFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Manila",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

const getDate = (timestamp) => {
  if (typeof timestamp?.toDate === "function") return timestamp.toDate();
  return timestamp instanceof Date ? timestamp : null;
};

const isSameManilaDay = (firstDate, secondDate) =>
  Boolean(firstDate && secondDate)
  && manilaDateFormatter.format(firstDate) === manilaDateFormatter.format(secondDate);

const mapOrderSnapshot = (snapshot) =>
  snapshot.docs
    .map((orderDoc) => ({ id: orderDoc.id, ...orderDoc.data() }))
    .sort((firstOrder, secondOrder) => {
      const firstDate = getDate(firstOrder.createdAt)?.getTime() || 0;
      const secondDate = getDate(secondOrder.createdAt)?.getTime() || 0;
      return secondDate - firstDate;
    });

const getCustomerUserId = (order) => {
  const userId = order.customerId || order.userId;
  return typeof userId === "string" && userId.trim() ? userId.trim() : "";
};

const getOrderTotal = (order) =>
  Math.max(
    0,
    Number(order.total ?? order.totalPrice ?? 0)
      + (hasDeliveryWaitingFee(order) ? DELIVERY_WAITING_FEE : 0),
  );

const COD_COLLECTION_NOTE = "COD collected by rider";

const hasRiderCodCollection = (order) =>
  String(order?.deliveryNotes || "")
    .split(" · ")
    .some((note) => note.trim() === COD_COLLECTION_NOTE);

const isCodOrder = (order) =>
  String(order?.paymentMethod || "").trim().toLowerCase() === "cash"
  && order.cashPaymentStatus !== "paid";

const formatPrice = (amount) =>
  new Intl.NumberFormat("en-PH", {
    style: "currency",
    currency: "PHP",
  }).format(Number(amount) || 0);

const formatDateTime = (timestamp) => {
  const date = getDate(timestamp);
  return date
    ? new Intl.DateTimeFormat("en-PH", {
      timeZone: "Asia/Manila",
      dateStyle: "medium",
      timeStyle: "short",
    }).format(date)
    : "Completion time unavailable";
};

const getOrderItemName = (item) => {
  const name = typeof item.name === "string" && item.name.trim()
    ? item.name.trim()
    : typeof item.title === "string" && item.title.trim()
      ? item.title.trim()
      : item.id || "Item";
  const size = typeof item.size === "string" ? item.size.trim() : "";

  return size && !name.endsWith(`(${size})`)
    ? `${name} (${size})`
    : name;
};

const getOptionLabels = (value) => {
  const options = Array.isArray(value) ? value : [value];
  return options
    .map((option) => {
      if (typeof option === "string" || typeof option === "number") {
        return String(option).trim();
      }
      if (!option || typeof option !== "object") return "";

      const label = option.label || option.name || option.title || option.value;
      return typeof label === "string" || typeof label === "number"
        ? String(label).trim()
        : "";
    })
    .filter(Boolean);
};

const getOrderItemOptions = (item) =>
  [
    item.options,
    item.selectedOptions,
    item.addOns,
    item.addons,
    item.modifiers,
  ]
    .flatMap(getOptionLabels)
    .filter((option, index, options) => options.indexOf(option) === index)
    .join(", ");

const getOrderItemNote = (item) =>
  [item.notes, item.specialInstructions, item.instructions]
    .find((value) => typeof value === "string" && value.trim())
    ?.trim() || "";

const getLandmark = (order) => {
  const candidates = [
    order.deliveryLandmark,
    order.landmark,
    order.addressLandmark,
    order.deliveryLocation?.landmark,
  ];
  return candidates.find(
    (value) => typeof value === "string" && value.trim(),
  )?.trim() || "";
};

const getDeliveryAddress = (order) => {
  const address = typeof order.address === "string" ? order.address.trim() : "";
  const barangay = typeof order.deliveryBarangay === "string"
    ? order.deliveryBarangay.trim()
    : "";
  const landmark = getLandmark(order);
  const addressIncludesBarangay =
    barangay && address.toLowerCase().includes(barangay.toLowerCase());
  const parts = [
    address,
    barangay && !addressIncludesBarangay ? barangay : "",
    landmark ? `Landmark: ${landmark}` : "",
  ].filter(Boolean);

  return {
    text: parts.join(", "),
    mapQuery: [
      address,
      barangay && !addressIncludesBarangay ? barangay : "",
      landmark,
    ].filter(Boolean).join(", "),
  };
};

const getMapUrl = (order) => {
  const address = getDeliveryAddress(order).mapQuery;
  const location = order.deliveryLocation;
  const latitude = Number(location?.lat);
  const longitude = Number(location?.lng);
  const coordinates = Number.isFinite(latitude) && Number.isFinite(longitude)
    ? `${latitude},${longitude}`
    : "";
  const query = [address, coordinates].filter(Boolean).join(" ");

  return query
    ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`
    : "";
};

const getPaymentBadge = (order) => {
  const paymentMethod = String(order.paymentMethod || "").trim().toLowerCase();
  if (
    ["qr", "gcash", "gcash qr"].includes(paymentMethod)
    && order.paymentStatus === "paid"
  ) {
    return {
      className: "is-gcash-paid",
      label: "PAID via GCash",
    };
  }
  if (paymentMethod === "cash" && order.cashPaymentStatus !== "paid") {
    if (hasRiderCodCollection(order)) {
      return {
        className: "is-cod-collected",
        label: `COD collected by rider — payment record pending (${formatPrice(getOrderTotal(order))})`,
      };
    }
    return {
      className: "is-cod",
      label: `Cash on Delivery (COD) — Collect ${formatPrice(getOrderTotal(order))}`,
    };
  }
  if (paymentMethod === "cash") {
    return {
      className: "is-payment-recorded",
      label: "Cash payment recorded",
    };
  }

  return {
    className: "is-gcash-pending",
    label: "GCash payment pending confirmation",
  };
};

const createCustomerOrderNotification = ({
  userId,
  orderId,
  title,
  message,
}) => ({
  userId,
  type: "order",
  itemId: orderId,
  title,
  message,
  isRead: false,
  createdAt: serverTimestamp(),
});

function DeliveryCard({
  order,
  checkedItems,
  processing,
  qrVerified,
  qrVerificationMessage,
  onToggleItem,
  onConfirmPickup,
  onMarkDelivered,
  onScanCustomerQr,
}) {
  const phone = String(order.phone || order.contactNumber || "")
    .trim()
    .replace(/[^\d+]/g, "");
  const address = getDeliveryAddress(order);
  const mapsUrl = getMapUrl(order);
  const paymentBadge = getPaymentBadge(order);
  const items = Array.isArray(order.items) ? order.items : [];
  const isReadyForDelivery = order.status === "Ready for Delivery";

  return (
    <article className="rider-delivery-card">
      <header className="rider-delivery-card-header">
        <div>
          <span className="rider-card-eyebrow">DELIVERY ORDER</span>
          <h2>Order <code>{order.id}</code></h2>
        </div>
        <span
          className={`rider-order-status${isReadyForDelivery ? " is-ready" : " is-on-the-way"}`}
        >
          {order.status}
        </span>
      </header>

      {qrVerified && (
        <div className="rider-qr-verified-badge" role="status">
          Customer QR Verified ✓
        </div>
      )}
      {qrVerificationMessage && (
        <p
          className={`rider-qr-verification-message${qrVerificationMessage.type === "error" ? " is-error" : ""}`}
          role={qrVerificationMessage.type === "error" ? "alert" : "status"}
        >
          {qrVerificationMessage.text}
        </p>
      )}

      <div className="rider-delivery-customer">
        <div>
          <span className="rider-field-label">CUSTOMER</span>
          <strong>{order.customerName || order.name || "Name unavailable"}</strong>
        </div>
        {phone ? (
          <a className="rider-call-button" href={`tel:${phone}`}>
            <span aria-hidden="true">☎</span>
            Call Customer
          </a>
        ) : (
          <span className="rider-missing-contact">Phone unavailable</span>
        )}
      </div>

      <section className="rider-address-section" aria-label="Delivery address">
        <div>
          <span className="rider-field-label">DELIVERY ADDRESS & LANDMARK</span>
          <p>{address.text || "Delivery address unavailable"}</p>
        </div>
        {mapsUrl && (
          <a
            className="rider-maps-button"
            href={mapsUrl}
            target="_blank"
            rel="noreferrer"
          >
            Open in Maps
          </a>
        )}
      </section>

      <div className={`rider-payment-badge ${paymentBadge.className}`}>
        <span className="rider-payment-indicator" aria-hidden="true" />
        {paymentBadge.label}
      </div>

      <section className="rider-item-checklist" aria-label="Order item checklist">
        <div className="rider-checklist-heading">
          <h3>Food &amp; drinks checklist</h3>
          <span>{items.length} {items.length === 1 ? "item" : "items"}</span>
        </div>
        {items.length > 0 ? (
          <ul>
            {items.map((item, index) => {
              const itemKey = `${item.id || item.name || "item"}-${index}`;
              const isChecked = checkedItems?.[itemKey] === true;
              return (
                <li key={itemKey}>
                  <label className={isChecked ? "is-checked" : ""}>
                    <input
                      type="checkbox"
                      checked={isChecked}
                      onChange={() => onToggleItem(order.id, itemKey)}
                    />
                    <span className="rider-checklist-name">
                      {getOrderItemName(item)}
                    </span>
                    <span className="rider-checklist-quantity">
                      × {Number(item.quantity) || 0}
                    </span>
                  </label>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="rider-empty-items">No item details were recorded.</p>
        )}
      </section>

      <div className="rider-delivery-actions">
        <button
          type="button"
          className="rider-qr-scan-action"
          disabled={processing}
          onClick={(event) => onScanCustomerQr(order.id, event.currentTarget)}
        >
          {qrVerified ? "Scan Customer QR Again" : "Scan Customer QR"}
        </button>
        {isReadyForDelivery ? (
          <button
            type="button"
            className="rider-primary-action"
            disabled={processing}
            onClick={() => onConfirmPickup(order)}
          >
            {processing
              ? "Updating delivery..."
              : "Confirm Pickup / Out for Delivery"}
          </button>
        ) : (
          <button
            type="button"
            className="rider-primary-action"
            disabled={processing}
            onClick={(event) => onMarkDelivered(order, event.currentTarget)}
          >
            Mark as Delivered
          </button>
        )}
      </div>
    </article>
  );
}

function CompletedDeliveryCard({ order }) {
  const address = getDeliveryAddress(order);
  return (
    <article className="rider-completed-card">
      <div className="rider-completed-card-top">
        <div>
          <span className="rider-card-eyebrow">DELIVERED</span>
          <h3>Order <code>{order.id}</code></h3>
          <p>{order.customerName || order.name || "Customer"}</p>
        </div>
        <time dateTime={getDate(order.deliveredAt)?.toISOString()}>
          {formatDateTime(order.deliveredAt)}
        </time>
      </div>
      {address.text && (
        <p className="rider-completed-address">{address.text}</p>
      )}
      <div className="rider-completed-note">
        <span>Delivery note</span>
        <p>{order.deliveryNotes?.trim() || "No delivery note recorded."}</p>
      </div>
    </article>
  );
}

function OrderInspectionModal({
  check,
  processing,
  onClose,
  onScanAgain,
  onSwitchOrder,
  onConfirmDelivery,
}) {
  const dialogRef = useRef(null);
  const closeButtonRef = useRef(null);
  const order = check.matchedOrder;
  const isCompleted = order?.status === "Completed";
  const isActive = order
    && ["Ready for Delivery", "Out for Delivery"].includes(order.status);
  const canConfirmDelivery =
    check.status === "matched"
    && check.selectedOrderId === order?.id
    && order?.status === "Out for Delivery";
  const phone = String(order?.phone || order?.contactNumber || "")
    .trim()
    .replace(/[^\d+]/g, "");
  const address = order ? getDeliveryAddress(order) : null;
  const paymentBadge = order ? getPaymentBadge(order) : null;
  const statusHeading = {
    matched: "Customer QR Verified",
    "mismatch-assigned": "Different assigned order scanned",
    "not-found": "Order not assigned to you",
    invalid: "QR could not be read",
  }[check.status];
  const bannerClass = check.status === "matched"
    ? "is-matched"
    : check.status === "mismatch-assigned"
      ? "is-warning"
      : "is-error";
  const orderStatusClass = order?.status === "Ready for Delivery"
    ? "is-ready"
    : order?.status === "Out for Delivery"
      ? "is-on-the-way"
      : order?.status === "Completed"
        ? "is-completed"
        : "";
  const inspectionTargetText =
    check.targetOrderId && check.selectedOrderId !== check.targetOrderId
      ? `Scan started from Order ${check.targetOrderId}; switched to Order ${check.selectedOrderId}.`
      : check.status === "mismatch-assigned" && check.targetOrderId
        ? `Selected delivery: ${check.targetOrderId}`
        : "";

  useEffect(() => {
    closeButtonRef.current?.focus();
  }, []);

  const handleKeyDown = (event) => {
    if (event.key === "Escape" && !processing) {
      onClose();
      return;
    }

    if (event.key !== "Tab") return;
    const focusableElements = dialogRef.current?.querySelectorAll(
      "button:not(:disabled), a[href], input:not(:disabled), [tabindex]:not([tabindex='-1'])",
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

  return (
    <div
      className="rider-modal-backdrop rider-inspection-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !processing) onClose();
      }}
    >
      <section
        ref={dialogRef}
        className="rider-inspection-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="rider-inspection-title"
        onKeyDown={handleKeyDown}
      >
        <header className="rider-inspection-header">
          <div>
            <span className="rider-dashboard-eyebrow">DROP-OFF VERIFICATION</span>
            <h2 id="rider-inspection-title">
              Order Inspection &amp; Drop-Off Check
            </h2>
          </div>
          <button
            ref={closeButtonRef}
            type="button"
            className="rider-modal-close"
            aria-label="Close order inspection"
            disabled={processing}
            onClick={onClose}
          >
            ×
          </button>
        </header>

        <div className="rider-inspection-content">
          <div
            className={`rider-inspection-banner ${bannerClass}`}
            role={check.status === "matched" ? "status" : "alert"}
          >
            <strong>{statusHeading}</strong>
            <p>{check.message}</p>
          </div>
        {order ? (
          <>
            {inspectionTargetText && (
              <p className="rider-inspection-target">
                {inspectionTargetText}
              </p>
            )}
            <div className="rider-inspection-reference">
              <div>
                <span className="rider-field-label">ORDER REFERENCE</span>
                <strong><code>{order.id}</code></strong>
              </div>
              <span className={`rider-order-status${orderStatusClass ? ` ${orderStatusClass}` : ""}`}>
                {order.status || "Status unavailable"}
              </span>
            </div>

            {isCompleted && (
              <div className="rider-inspection-completed" role="status">
                This order is already completed. It cannot be completed again.
              </div>
            )}

            <div className="rider-inspection-details">
              <section className="rider-inspection-detail">
                <span className="rider-field-label">CUSTOMER</span>
                <strong>{order.customerName || order.name || "Name unavailable"}</strong>
                {phone ? (
                  <a href={`tel:${phone}`}>{order.phone || order.contactNumber}</a>
                ) : (
                  <span>Phone unavailable</span>
                )}
              </section>
              <section className="rider-inspection-detail">
                <span className="rider-field-label">DELIVERY ADDRESS &amp; LANDMARK</span>
                <p>{address?.text || "Delivery address unavailable"}</p>
              </section>
            </div>

            <section
              className={`rider-inspection-payment ${paymentBadge.className}`}
              aria-label="Payment and COD summary"
            >
              <span className="rider-field-label">PAYMENT &amp; COD SUMMARY</span>
              <strong>{paymentBadge.label}</strong>
              <p>
                Method: {order.paymentMethod || "Payment method unavailable"}
              </p>
              <span className="rider-inspection-payment-total">
                Total: {formatPrice(getOrderTotal(order))}
              </span>
              {isCodOrder(order) && (
                <small>
                  COD collection confirmation is saved in delivery notes only;
                  Firestore payment status remains unchanged for Staff/Admin recording.
                </small>
              )}
            </section>

            <section className="rider-inspection-items">
              <h3>Items to verify</h3>
              {Array.isArray(order.items) && order.items.length > 0 ? (
                <ul>
                  {order.items.map((item, index) => {
                    const options = getOrderItemOptions(item);
                    const note = getOrderItemNote(item);
                    return (
                      <li key={`${item.id || item.name || "item"}-${index}`}>
                        <div>
                          <strong>{getOrderItemName(item)}</strong>
                          <span>Quantity: {Number(item.quantity) || 0}</span>
                        </div>
                        {options && <p>Options: {options}</p>}
                        {note && <p>Item note: {note}</p>}
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p>No item details were recorded.</p>
              )}
              {typeof order.notes === "string" && order.notes.trim() && (
                <p className="rider-inspection-order-note">
                  <strong>Order notes:</strong> {order.notes.trim()}
                </p>
              )}
            </section>
          </>
        ) : (
          <div className="rider-inspection-unavailable">
            <p>
              {check.status === "not-found"
                ? "This QR does not match an order currently assigned to your rider account."
                : "Scan a valid Cactus Café Order QR or enter its Order ID manually."}
            </p>
            {check.scannedOrderId && (
              <p>
                Scanned Order ID: <code>{check.scannedOrderId}</code>
              </p>
            )}
          </div>
        )}

        {order?.status === "Ready for Delivery" && (
          <p className="rider-inspection-pickup-note" role="status">
            Confirm pickup from the active delivery card before completing this drop-off.
          </p>
        )}
        </div>

        <div className="rider-inspection-actions">
          {check.status === "mismatch-assigned" && isActive && (
            <button
              type="button"
              className="rider-inspection-switch"
              disabled={processing}
              onClick={() => onSwitchOrder(order)}
            >
              Switch to This Delivery
            </button>
          )}
          {canConfirmDelivery && (
            <button
              type="button"
              className="rider-primary-action"
              disabled={processing}
              onClick={(event) => onConfirmDelivery(order, event.currentTarget)}
            >
              Confirm &amp; Complete Delivery
            </button>
          )}
          <button
            type="button"
            className="rider-inspection-scan-again"
            disabled={processing}
            onClick={onScanAgain}
          >
            Scan Again
          </button>
        </div>
      </section>
    </div>
  );
}

function RiderDashboard() {
  const { user } = useAuth();
  const uid = user?.uid;
  const [profile, setProfile] = useState(null);
  const [assignedOrders, setAssignedOrders] = useState([]);
  const [profileLoading, setProfileLoading] = useState(true);
  const [ordersLoading, setOrdersLoading] = useState(true);
  const [profileError, setProfileError] = useState("");
  const [ordersError, setOrdersError] = useState("");
  const [refreshError, setRefreshError] = useState("");
  const [actionError, setActionError] = useState("");
  const [actionNotice, setActionNotice] = useState("");
  const [processingOrderId, setProcessingOrderId] = useState("");
  const [activeTab, setActiveTab] = useState("active");
  const [qrVerifiedOrderIds, setQrVerifiedOrderIds] = useState(() => new Set());
  const [qrVerificationMessages, setQrVerificationMessages] = useState({});
  const [qrScannerOpen, setQrScannerOpen] = useState(false);
  const [qrScannerOrderId, setQrScannerOrderId] = useState(null);
  const [scannedOrderCheck, setScannedOrderCheck] = useState(null);
  const [confirmDeliveryOrder, setConfirmDeliveryOrder] = useState(null);
  const [deliveryNote, setDeliveryNote] = useState("");
  const [handoffConfirmed, setHandoffConfirmed] = useState(false);
  const [cashCollectionConfirmed, setCashCollectionConfirmed] = useState(false);
  const [modalError, setModalError] = useState("");
  const [checkedItems, setCheckedItems] = useState({});
  const [assignmentAlert, setAssignmentAlert] = useState("");
  const audioContextRef = useRef(null);
  const deliveryNoteRef = useRef(null);
  const deliveryDialogRef = useRef(null);
  const returnFocusRef = useRef(null);
  const inspectionReturnFocusRef = useRef(null);
  const soundUnlockedRef = useRef(false);
  const initialOrdersSnapshotRef = useRef(false);
  const seenOrderIdsRef = useRef(new Set());

  const riderName =
    (typeof profile?.Name === "string" && profile.Name.trim())
      || (typeof user?.name === "string" && user.name.trim())
      || "Rider";

  const activeOrders = useMemo(
    () => assignedOrders.filter((order) =>
      ["Ready for Delivery", "Out for Delivery"].includes(order.status)
    ),
    [assignedOrders],
  );

  const inspectionCheck = useMemo(() => {
    if (!scannedOrderCheck) return null;
    if (!scannedOrderCheck.matchedOrder) return scannedOrderCheck;

    const latestOrder = assignedOrders.find(
      (order) =>
        order.id === scannedOrderCheck.matchedOrder.id
        && order.assignedRiderId === uid,
    );
    if (!latestOrder) {
      return {
        ...scannedOrderCheck,
        matchedOrder: null,
        status: "not-found",
        message: "This order is no longer assigned to your rider account.",
      };
    }

    return latestOrder === scannedOrderCheck.matchedOrder
      ? scannedOrderCheck
      : { ...scannedOrderCheck, matchedOrder: latestOrder };
  }, [assignedOrders, scannedOrderCheck, uid]);

  const completedToday = useMemo(() => {
    const now = new Date();
    return assignedOrders
      .filter((order) =>
        order.status === "Completed"
        && isSameManilaDay(getDate(order.deliveredAt), now)
      )
      .sort((firstOrder, secondOrder) =>
        (getDate(secondOrder.deliveredAt)?.getTime() || 0)
        - (getDate(firstOrder.deliveredAt)?.getTime() || 0),
      );
  }, [assignedOrders]);

  const totalCodCollectedToday = useMemo(
    () => completedToday
      .filter((order) => String(order.paymentMethod || "").toLowerCase() === "cash")
      .reduce((total, order) => total + getOrderTotal(order), 0),
    [completedToday],
  );

  const playAssignmentSound = useCallback(() => {
    const audioContext = audioContextRef.current;
    if (
      !soundUnlockedRef.current
      || audioContext?.state !== "running"
    ) {
      return;
    }

    try {
      [
        { frequency: 880, startOffset: 0 },
        { frequency: 1174.66, startOffset: 0.12 },
      ].forEach(({ frequency, startOffset }) => {
        const startAt = audioContext.currentTime + startOffset;
        const oscillator = audioContext.createOscillator();
        const gain = audioContext.createGain();
        oscillator.type = "sine";
        oscillator.frequency.setValueAtTime(frequency, startAt);
        gain.gain.setValueAtTime(0.0001, startAt);
        gain.gain.exponentialRampToValueAtTime(0.06, startAt + 0.025);
        gain.gain.exponentialRampToValueAtTime(0.0001, startAt + 0.22);
        oscillator.connect(gain);
        gain.connect(audioContext.destination);
        oscillator.start(startAt);
        oscillator.stop(startAt + 0.23);
      });
    } catch (audioError) {
      console.warn("Unable to play the new delivery alert sound:", audioError);
    }
  }, []);

  useEffect(() => {
    const unlockSound = () => {
      const AudioContextConstructor =
        window.AudioContext || window.webkitAudioContext;
      if (!AudioContextConstructor) return;

      try {
        let audioContext = audioContextRef.current;
        if (!audioContext || audioContext.state === "closed") {
          audioContext = new AudioContextConstructor();
          audioContextRef.current = audioContext;
        }

        if (audioContext.state === "running") {
          soundUnlockedRef.current = true;
          return;
        }

        void audioContext.resume().then(() => {
          if (audioContext.state === "running") {
            soundUnlockedRef.current = true;
          }
        }).catch((audioError) => {
          console.warn("Unable to enable delivery alert sound:", audioError);
        });
      } catch (audioError) {
        console.warn("Unable to enable delivery alert sound:", audioError);
      }
    };

    document.addEventListener("pointerdown", unlockSound);
    document.addEventListener("keydown", unlockSound);
    return () => {
      document.removeEventListener("pointerdown", unlockSound);
      document.removeEventListener("keydown", unlockSound);
      const audioContext = audioContextRef.current;
      if (audioContext && audioContext.state !== "closed") {
        void audioContext.close().catch((audioError) => {
          console.warn("Unable to close delivery alert audio:", audioError);
        });
      }
      audioContextRef.current = null;
      soundUnlockedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (!uid) return undefined;
    let active = true;
    const unsubscribe = onSnapshot(
      doc(db, "users", uid),
      (profileSnapshot) => {
        if (!active) return;
        if (!profileSnapshot.exists()) {
          setProfileError("Your rider profile could not be found.");
          setProfileLoading(false);
          return;
        }
        setProfile(profileSnapshot.data());
        setProfileError("");
        setProfileLoading(false);
      },
      (profileLoadError) => {
        console.error("Unable to load rider profile:", profileLoadError);
        if (!active) return;
        setProfileError("Unable to load your rider profile. Refresh and retry.");
        setProfileLoading(false);
      },
    );

    return () => {
      active = false;
      unsubscribe();
    };
  }, [uid]);

  useEffect(() => {
    if (!uid) return undefined;
    let active = true;
    const assignedOrdersQuery = query(
      collection(db, "orders"),
      where("assignedRiderId", "==", uid),
    );
    const unsubscribe = onSnapshot(
      assignedOrdersQuery,
      (snapshot) => {
        if (!active) return;
        const orders = mapOrderSnapshot(snapshot);
        const newAssignments = [];

        if (!initialOrdersSnapshotRef.current) {
          orders.forEach((order) => seenOrderIdsRef.current.add(order.id));
          initialOrdersSnapshotRef.current = true;
        } else {
          snapshot.docChanges().forEach((change) => {
            if (change.type === "removed") {
              seenOrderIdsRef.current.delete(change.doc.id);
            } else if (
              change.type === "added"
              && !seenOrderIdsRef.current.has(change.doc.id)
            ) {
              newAssignments.push({
                ...change.doc.data(),
                id: change.doc.id,
              });
            }
          });
          orders.forEach((order) => seenOrderIdsRef.current.add(order.id));
        }

        setAssignedOrders(orders);
        setOrdersError("");
        setOrdersLoading(false);

        if (newAssignments.length > 0) {
          const newestOrder = newAssignments[newAssignments.length - 1];
          setAssignmentAlert(
            newAssignments.length === 1
                ? `New delivery assigned: ${newAssignments[0].customerName || "Customer"} · ${newAssignments[0].id}`
              : `${newAssignments.length} new deliveries have been assigned.`,
          );
          if (newestOrder) playAssignmentSound();
        }
      },
      (ordersLoadError) => {
        console.error("Unable to listen for assigned deliveries:", ordersLoadError);
        if (!active) return;
        setOrdersError("Unable to load assigned deliveries. Refresh and retry.");
        setOrdersLoading(false);
      },
    );

    return () => {
      active = false;
      unsubscribe();
    };
  }, [playAssignmentSound, uid]);

  const refreshRiderDashboard = useCallback(async () => {
    if (!uid) return;

    try {
      const assignedOrdersQuery = query(
        collection(db, "orders"),
        where("assignedRiderId", "==", uid),
      );
      const [profileSnapshot, ordersSnapshot] = await Promise.all([
        getDoc(doc(db, "users", uid)),
        getDocs(assignedOrdersQuery),
      ]);
      if (!profileSnapshot.exists()) {
        throw new Error("Your rider profile could not be found.");
      }

      setProfile(profileSnapshot.data());
      setProfileError("");
      setAssignedOrders(mapOrderSnapshot(ordersSnapshot));
      setOrdersError("");
      setRefreshError("");
    } catch (refreshErrorValue) {
      console.error("Unable to refresh rider dashboard:", refreshErrorValue);
      setRefreshError("Unable to refresh rider data. Check your connection and retry.");
      throw refreshErrorValue;
    }
  }, [uid]);

  useEffect(
    () => registerMobileRefreshHandler(refreshRiderDashboard),
    [refreshRiderDashboard],
  );

  useEffect(() => {
    if (confirmDeliveryOrder) {
      deliveryNoteRef.current?.focus();
      return;
    }

    returnFocusRef.current?.focus();
    returnFocusRef.current = null;
  }, [confirmDeliveryOrder]);

  useEffect(() => {
    if (qrScannerOpen || scannedOrderCheck) return;

    inspectionReturnFocusRef.current?.focus();
    inspectionReturnFocusRef.current = null;
  }, [qrScannerOpen, scannedOrderCheck]);

  const handleToggleChecklistItem = (orderId, itemKey) => {
    setCheckedItems((currentItems) => ({
      ...currentItems,
      [orderId]: {
        ...currentItems[orderId],
        [itemKey]: !currentItems[orderId]?.[itemKey],
      },
    }));
  };

  const handleConfirmPickup = async (order) => {
    const customerUserId = getCustomerUserId(order);
    if (!customerUserId) {
      setActionError("The customer account could not be verified for notification.");
      return;
    }

    try {
      setProcessingOrderId(order.id);
      setActionError("");
      setActionNotice("");
      const batch = writeBatch(db);
      batch.update(doc(db, "orders", order.id), {
        status: "Out for Delivery",
        pickedUpAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(collection(db, "notifications")), createCustomerOrderNotification({
        userId: customerUserId,
        orderId: order.id,
        title: "Order out for delivery",
        message: "Your order has been picked up and is on its way.",
      }));
      await batch.commit();
      const updatedAt = new Date();
      setAssignedOrders((currentOrders) =>
        currentOrders.map((currentOrder) =>
          currentOrder.id === order.id
            ? {
                ...currentOrder,
                status: "Out for Delivery",
                pickedUpAt: updatedAt,
                updatedAt,
              }
            : currentOrder
        )
      );
      setActionNotice(`Order ${order.id} is now Out for Delivery.`);
    } catch (pickupError) {
      console.error("Unable to confirm delivery pickup:", pickupError);
      setActionError("Unable to confirm pickup. Refresh the order and try again.");
    } finally {
      setProcessingOrderId("");
    }
  };

  const openDeliveryConfirmation = (order, triggerElement) => {
    returnFocusRef.current = triggerElement || document.activeElement;
    setConfirmDeliveryOrder(order);
    setDeliveryNote(qrVerifiedOrderIds.has(order.id) ? "QR Verified" : "");
    setHandoffConfirmed(false);
    setCashCollectionConfirmed(hasRiderCodCollection(order));
    setModalError("");
    setActionError("");
  };

  const handleOpenCustomerQrScanner = (orderId, triggerElement) => {
    inspectionReturnFocusRef.current =
      triggerElement || document.activeElement;
    setScannedOrderCheck(null);
    setQrVerificationMessages((currentMessages) => ({
      ...currentMessages,
      [orderId]: null,
    }));
    setQrScannerOrderId(orderId);
    setQrScannerOpen(true);
  };

  const handleOpenGeneralQrScanner = (triggerElement) => {
    inspectionReturnFocusRef.current =
      triggerElement || document.activeElement;
    setScannedOrderCheck(null);
    setQrScannerOrderId(null);
    setQrScannerOpen(true);
  };

  const handleScanCustomerQr = (rawValue) => {
    const scannedOrderId = parseOrderQrValue(rawValue);
    const targetOrderId = qrScannerOrderId;
    setQrScannerOpen(false);
    setQrScannerOrderId(null);

    const matchedOrder = scannedOrderId
      ? assignedOrders.find(
        (order) =>
          order.id === scannedOrderId
          && order.assignedRiderId === uid
          && (
            targetOrderId
            || activeOrders.some((activeOrder) => activeOrder.id === order.id)
            || completedToday.some((completedOrder) => completedOrder.id === order.id)
          ),
      ) || null
      : null;
    const status = !scannedOrderId
      ? "invalid"
      : !matchedOrder
        ? "not-found"
        : targetOrderId && scannedOrderId !== targetOrderId
          ? "mismatch-assigned"
          : "matched";
    const messages = {
      matched: targetOrderId
        ? "The scanned QR matches the selected delivery assigned to you."
        : matchedOrder?.status === "Completed"
          ? "This QR matches a completed delivery assigned to you."
          : "This QR matches an active delivery assigned to you.",
      "mismatch-assigned": "This QR belongs to a different order assigned to you. Verify its details and switch to it, or scan the selected order again.",
      "not-found": targetOrderId
        ? "This Order ID is not in your currently assigned deliveries. Verify the QR or ask dispatch to confirm the assignment."
        : "No active delivery assigned to you matched this Order QR.",
      invalid: "The scanned value does not contain a valid Order ID.",
    };

    setScannedOrderCheck({
      matchedOrder,
      targetOrderId,
      selectedOrderId: targetOrderId || matchedOrder?.id || null,
      scannedOrderId,
      status,
      message: messages[status],
    });

    if (
      matchedOrder
      && status === "matched"
      && activeOrders.some((order) => order.id === matchedOrder.id)
    ) {
      setQrVerifiedOrderIds((currentIds) => {
        const nextIds = new Set(currentIds);
        nextIds.add(matchedOrder.id);
        return nextIds;
      });
    } else if (targetOrderId) {
      setQrVerifiedOrderIds((currentIds) => {
        const nextIds = new Set(currentIds);
        nextIds.delete(targetOrderId);
        return nextIds;
      });
    }

    if (targetOrderId) {
      setQrVerificationMessages((currentMessages) => ({
        ...currentMessages,
        [targetOrderId]: status === "matched"
          ? {
            type: "success",
            text: "QR verified. Review the order before confirming drop-off.",
          }
          : {
            type: "error",
            text: status === "mismatch-assigned"
              ? `Scanned QR belongs to Order ${scannedOrderId}. Verify the details before switching.`
              : messages[status],
          },
      }));
    }
  };

  const handleCloseOrderInspection = () => {
    if (processingOrderId) return;
    setScannedOrderCheck(null);
    setQrScannerOrderId(null);
    setQrScannerOpen(false);
  };

  const handleScanAgain = () => {
    if (processingOrderId) return;
    const nextTargetOrderId = scannedOrderCheck?.targetOrderId === null
      ? null
      : scannedOrderCheck?.selectedOrderId
        || scannedOrderCheck?.targetOrderId
        || null;
    setScannedOrderCheck(null);
    if (nextTargetOrderId) {
      setQrVerificationMessages((currentMessages) => ({
        ...currentMessages,
        [nextTargetOrderId]: null,
      }));
    }
    setQrScannerOrderId(nextTargetOrderId);
    setQrScannerOpen(true);
  };

  const handleSwitchScannedOrder = (order) => {
    const assignedOrder = assignedOrders.find(
      (currentOrder) =>
        currentOrder.id === order?.id
        && currentOrder.assignedRiderId === uid,
    );
    if (
      !assignedOrder
      || !["Ready for Delivery", "Out for Delivery"].includes(assignedOrder.status)
    ) {
      return;
    }

    const message = `Customer QR verified for Order ${assignedOrder.id}. Review the details before completing this delivery.`;
    setScannedOrderCheck((currentCheck) => currentCheck
      ? {
          ...currentCheck,
          selectedOrderId: assignedOrder.id,
          status: "matched",
          message,
        }
      : currentCheck
    );
    setQrVerifiedOrderIds((currentIds) => {
      const nextIds = new Set(currentIds);
      nextIds.add(assignedOrder.id);
      return nextIds;
    });
    setQrVerificationMessages((currentMessages) => ({
      ...currentMessages,
      [assignedOrder.id]: {
        type: "success",
        text: "Customer QR verified for this assigned delivery.",
      },
    }));
  };

  const closeDeliveryConfirmation = () => {
    if (processingOrderId) return;
    setConfirmDeliveryOrder(null);
    setHandoffConfirmed(false);
    setCashCollectionConfirmed(false);
    setModalError("");
  };

  const handleConfirmDelivered = async (event) => {
    event.preventDefault();
    if (!confirmDeliveryOrder) return;
    const order = confirmDeliveryOrder;
    const currentAssignedOrder = assignedOrders.find(
      (assignedOrder) =>
        assignedOrder.id === order.id
        && assignedOrder.assignedRiderId === uid,
    );
    if (!currentAssignedOrder) {
      setModalError("This order is no longer assigned to your rider account.");
      return;
    }
    if (currentAssignedOrder.status === "Completed") {
      setModalError("This order is already completed.");
      return;
    }
    if (currentAssignedOrder.status !== "Out for Delivery") {
      setModalError("Confirm pickup before completing this delivery.");
      return;
    }
    if (!handoffConfirmed) {
      setModalError("Confirm that the order was handed to the customer.");
      return;
    }
    const codCollectionRequired =
      isCodOrder(currentAssignedOrder)
      && !hasRiderCodCollection(currentAssignedOrder);
    if (codCollectionRequired && !cashCollectionConfirmed) {
      setModalError("Confirm COD collection before completing this delivery.");
      return;
    }
    const customerUserId = getCustomerUserId(order);
    if (!customerUserId) {
      setModalError("The customer account could not be verified for notification.");
      return;
    }
    const noteParts = deliveryNote.trim() ? [deliveryNote.trim()] : [];
    if (
      (
        hasRiderCodCollection(currentAssignedOrder)
        || (isCodOrder(currentAssignedOrder) && cashCollectionConfirmed)
      )
      && !hasRiderCodCollection({ deliveryNotes: noteParts.join(" · ") })
    ) {
      noteParts.push(COD_COLLECTION_NOTE);
    }
    const note = noteParts.join(" · ");
    if (note.length > 500) {
      setModalError("Delivery notes, including verification details, must be 500 characters or fewer.");
      return;
    }

    try {
      setProcessingOrderId(order.id);
      setModalError("");
      const batch = writeBatch(db);
      batch.update(doc(db, "orders", order.id), {
        status: "Completed",
        deliveredAt: serverTimestamp(),
        deliveryNotes: note,
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(collection(db, "notifications")), createCustomerOrderNotification({
        userId: customerUserId,
        orderId: order.id,
        title: "Order delivered",
        message: "Your delivery has been completed. Thank you for choosing Cactus Café.",
      }));
      await batch.commit();

      const deliveredAt = new Date();
      setAssignedOrders((currentOrders) =>
        currentOrders.map((currentOrder) =>
          currentOrder.id === order.id
            ? {
                ...currentOrder,
                status: "Completed",
                deliveredAt,
                deliveryNotes: note,
                updatedAt: deliveredAt,
              }
            : currentOrder
        )
      );
      setConfirmDeliveryOrder(null);
      setDeliveryNote("");
      setHandoffConfirmed(false);
      setCashCollectionConfirmed(false);
      setScannedOrderCheck((currentCheck) =>
        currentCheck?.matchedOrder?.id === order.id ? null : currentCheck
      );
      setActionError("");
      setActionNotice(`Order ${order.id} marked as delivered.`);
    } catch (deliveryError) {
      console.error("Unable to mark delivery complete:", deliveryError);
      setModalError("Unable to mark this order delivered. Refresh and try again.");
    } finally {
      setProcessingOrderId("");
    }
  };

  const handleModalKeyDown = (event) => {
    if (event.key === "Escape" && !processingOrderId) {
      closeDeliveryConfirmation();
      return;
    }

    if (event.key !== "Tab") return;
    const focusableElements = deliveryDialogRef.current?.querySelectorAll(
      "button:not(:disabled), textarea:not(:disabled), [href], input:not(:disabled), select:not(:disabled), [tabindex]:not([tabindex='-1'])",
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

  const confirmationOrder = confirmDeliveryOrder
    ? assignedOrders.find(
      (order) =>
        order.id === confirmDeliveryOrder.id
        && order.assignedRiderId === uid,
    ) || confirmDeliveryOrder
    : null;
  const confirmationPaymentBadge = confirmationOrder
    ? getPaymentBadge(confirmationOrder)
    : null;
  const confirmationNeedsCashCollection =
    confirmationOrder
    && isCodOrder(confirmationOrder)
    && !hasRiderCodCollection(confirmationOrder);
  const canSubmitDelivery =
    handoffConfirmed
    && (!confirmationNeedsCashCollection || cashCollectionConfirmed);

  const isDashboardLoading = profileLoading || ordersLoading;

  return (
    <main className="rider-dashboard">
      <div className="rider-dashboard-content">
        <header className="rider-dashboard-header">
          <div className="rider-dashboard-heading">
            <span className="rider-dashboard-eyebrow">RIDER WORKPLACE</span>
            <h1>Welcome, {riderName}</h1>
            <p>View your assigned deliveries and scan customer QRs at drop-off.</p>
          </div>
          <div className="rider-header-actions">
            <button
              type="button"
              className="rider-header-scan"
              onClick={(event) =>
                handleOpenGeneralQrScanner(event.currentTarget)
              }
            >
              Scan Order QR
            </button>
          </div>
        </header>

        {(profileError || ordersError || refreshError || actionError) && (
          <div className="rider-dashboard-message is-error" role="alert">
            {profileError || ordersError || refreshError || actionError}
            <button
              type="button"
              onClick={() => refreshRiderDashboard()}
              disabled={isDashboardLoading}
            >
              Retry
            </button>
          </div>
        )}
        {actionNotice && (
          <div className="rider-dashboard-message is-success" role="status">
            {actionNotice}
            <button
              type="button"
              aria-label="Dismiss update message"
              onClick={() => setActionNotice("")}
            >
              ×
            </button>
          </div>
        )}
        {assignmentAlert && (
          <div className="rider-assignment-alert" role="alert" aria-live="assertive">
            <span className="rider-assignment-alert-icon" aria-hidden="true">!</span>
            <p>{assignmentAlert}</p>
            <button
              type="button"
              aria-label="Dismiss new delivery alert"
              onClick={() => setAssignmentAlert("")}
            >
              ×
            </button>
          </div>
        )}

        <div className="rider-dashboard-tabs" role="tablist" aria-label="Rider deliveries">
          <button
            type="button"
            id="rider-active-tab"
            role="tab"
            aria-selected={activeTab === "active"}
            aria-controls="rider-active-panel"
            className={activeTab === "active" ? "is-active" : ""}
            onClick={() => setActiveTab("active")}
          >
            Active Deliveries
            <span className="rider-tab-count">{activeOrders.length}</span>
          </button>
          <button
            type="button"
            id="rider-completed-tab"
            role="tab"
            aria-selected={activeTab === "completed"}
            aria-controls="rider-completed-panel"
            className={activeTab === "completed" ? "is-active" : ""}
            onClick={() => setActiveTab("completed")}
          >
            Completed Today
            <span className="rider-tab-count">{completedToday.length}</span>
          </button>
        </div>

        {activeTab === "active" ? (
          <section
            id="rider-active-panel"
            className="rider-delivery-list"
            role="tabpanel"
            aria-labelledby="rider-active-tab"
          >
            {isDashboardLoading ? (
              <div className="rider-dashboard-empty" role="status">
                Loading your deliveries...
              </div>
            ) : activeOrders.length === 0 ? (
              <div className="rider-dashboard-empty">
                <span aria-hidden="true">✓</span>
                <h2>No active deliveries</h2>
                <p>New assignments will appear here in real time.</p>
              </div>
            ) : (
              activeOrders.map((order) => (
                <DeliveryCard
                  key={order.id}
                  order={order}
                  checkedItems={checkedItems[order.id]}
                  processing={processingOrderId === order.id}
                  qrVerified={qrVerifiedOrderIds.has(order.id)}
                  qrVerificationMessage={qrVerificationMessages[order.id]}
                  onToggleItem={handleToggleChecklistItem}
                  onConfirmPickup={handleConfirmPickup}
                  onMarkDelivered={openDeliveryConfirmation}
                  onScanCustomerQr={handleOpenCustomerQrScanner}
                />
              ))
            )}
          </section>
        ) : (
          <section
            id="rider-completed-panel"
            className="rider-completed-panel"
            role="tabpanel"
            aria-labelledby="rider-completed-tab"
          >
            <div className="rider-completed-summary">
              <article>
                <span>DELIVERIES COMPLETED TODAY</span>
                <strong>{completedToday.length}</strong>
              </article>
              <article>
                <span>TOTAL COD COLLECTED TODAY</span>
                <strong>{formatPrice(totalCodCollectedToday)}</strong>
              </article>
            </div>
            {isDashboardLoading ? (
              <div className="rider-dashboard-empty" role="status">
                Loading completed deliveries...
              </div>
            ) : completedToday.length === 0 ? (
              <div className="rider-dashboard-empty">
                <h2>No deliveries completed today</h2>
                <p>Completed deliveries will appear here with their notes.</p>
              </div>
            ) : (
              <div className="rider-completed-list">
                {completedToday.map((order) => (
                  <CompletedDeliveryCard key={order.id} order={order} />
                ))}
              </div>
            )}
          </section>
        )}
      </div>

      {qrScannerOpen && (
        <OrderQrScannerModal
          key={qrScannerOrderId ?? "general"}
          onClose={() => {
            setQrScannerOpen(false);
            setQrScannerOrderId(null);
          }}
          onScanOrderId={handleScanCustomerQr}
        />
      )}

      {inspectionCheck && (
        <OrderInspectionModal
          check={inspectionCheck}
          processing={Boolean(processingOrderId)}
          onClose={handleCloseOrderInspection}
          onScanAgain={handleScanAgain}
          onSwitchOrder={handleSwitchScannedOrder}
          onConfirmDelivery={openDeliveryConfirmation}
        />
      )}

      {confirmDeliveryOrder && (
        <div
          className="rider-modal-backdrop rider-delivery-confirm-backdrop"
          onMouseDown={(event) => {
            if (
              event.target === event.currentTarget
              && !processingOrderId
            ) {
              closeDeliveryConfirmation();
            }
          }}
          onKeyDown={handleModalKeyDown}
        >
          <section
            ref={deliveryDialogRef}
            className="rider-delivery-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="rider-delivery-modal-title"
          >
            <button
              type="button"
              className="rider-modal-close"
              aria-label="Close delivery confirmation"
              disabled={Boolean(processingOrderId)}
              onClick={closeDeliveryConfirmation}
            >
              ×
            </button>
            <span className="rider-dashboard-eyebrow">DELIVERY CONFIRMATION</span>
            <h2 id="rider-delivery-modal-title">Mark this order delivered?</h2>
            <p>
              Confirm that order <strong>{confirmDeliveryOrder.id}</strong> has
              been handed to the customer.
            </p>
            <form onSubmit={handleConfirmDelivered}>
              {confirmationPaymentBadge && (
                <section
                  className={`rider-confirm-payment-summary ${confirmationPaymentBadge.className}`}
                  aria-label="Payment and COD summary"
                >
                  <span className="rider-field-label">PAYMENT &amp; COD SUMMARY</span>
                  <strong>{confirmationPaymentBadge.label}</strong>
                  <p>
                    Total: {formatPrice(getOrderTotal(confirmationOrder))}
                  </p>
                </section>
              )}
              <div className="rider-confirmation-checks">
                <label className="rider-confirmation-check">
                  <input
                    type="checkbox"
                    checked={handoffConfirmed}
                    onChange={(event) => setHandoffConfirmed(event.target.checked)}
                    disabled={Boolean(processingOrderId)}
                  />
                  <span>I confirmed the order was handed to the customer.</span>
                </label>
                {confirmationNeedsCashCollection ? (
                  <label className="rider-confirmation-check">
                    <input
                      type="checkbox"
                      checked={cashCollectionConfirmed}
                      onChange={(event) =>
                        setCashCollectionConfirmed(event.target.checked)
                      }
                      disabled={Boolean(processingOrderId)}
                    />
                    <span>
                      I collected {formatPrice(getOrderTotal(confirmationOrder))} cash
                      from the customer.
                    </span>
                  </label>
                ) : confirmationOrder
                  && isCodOrder(confirmationOrder)
                  && hasRiderCodCollection(confirmationOrder) ? (
                    <p className="rider-cod-recorded-note" role="status">
                      COD collection is noted in delivery notes. Firestore payment
                      status remains unchanged for Staff/Admin recording.
                    </p>
                  ) : null}
              </div>
              <label htmlFor="rider-delivery-note">
                Delivery note <span>Optional</span>
              </label>
              <textarea
                id="rider-delivery-note"
                ref={deliveryNoteRef}
                value={deliveryNote}
                onChange={(event) => setDeliveryNote(event.target.value)}
                maxLength={500}
                rows={3}
                placeholder="e.g., Handed to customer, Left at gate"
                disabled={Boolean(processingOrderId)}
              />
              {modalError && (
                <p className="rider-modal-error" role="alert">{modalError}</p>
              )}
              <div className="rider-modal-actions">
                <button
                  type="button"
                  className="rider-modal-cancel"
                  disabled={Boolean(processingOrderId)}
                  onClick={closeDeliveryConfirmation}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rider-primary-action"
                  disabled={Boolean(processingOrderId) || !canSubmitDelivery}
                >
                  {processingOrderId
                    ? "Saving delivery..."
                    : "Confirm & Complete Delivery"}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}
    </main>
  );
}

export default RiderDashboard;
