import { useEffect, useRef, useState } from "react";
import {
  doc,
  onSnapshot,
  serverTimestamp,
  writeBatch,
} from "firebase/firestore";
import { NavLink, useNavigate } from "react-router-dom";

import AdminWorkspaceNavigation from "../components/AdminWorkspaceNavigation";
import { useAuth } from "../context/Authcontext";
import { logout } from "../services/authService";
import { db } from "../services/firebase";
import { getWorkspaceRoleLabel } from "../utils/userRole";
import {
  DEFAULT_ORDERING_STATUS,
  normalizeOrderingStatus,
  STANDARD_OPERATING_HOURS,
} from "../services/orderingStatus";
import "../styles/AdminReviews.css";
import "../styles/AdminSidebar.css";
import "../styles/AdminDeliverySettings.css";
import "../styles/AdminOrderingStatus.css";

const ORDERING_STATUS_REF = doc(db, "cafeSettings", "orderingStatus");
const LEGACY_DELIVERY_REF = doc(db, "cafeSettings", "delivery");
const CUSTOM_NOTICE_VALUE = "custom";
const QUICK_NOTICE_GROUPS = [
  {
    label: "Ordering / General",
    options: [
      "Kitchen prepping for peak rush",
      "Ingredients running low — temporarily limiting new orders",
      "Staff shift transition — briefly pausing new orders",
      "Equipment or system check in progress",
      "Weather or local condition affecting service",
    ],
  },
  {
    label: "Delivery-focused",
    options: [
      "No delivery rider available at the moment",
      "High delivery volume — pausing new deliveries briefly",
      "Rain or road conditions delaying deliveries",
      "Delivery riders off duty — dine-in/take-out or store hours (8:00 AM – 7:00 PM) may still apply",
      "Catching up on order prep before resuming deliveries",
    ],
  },
  {
    label: "Same-day Reservations",
    options: [
      "Same-day tables are currently full",
      "High dine-in traffic — pausing same-day reservations",
      "Group seating / event in progress for today",
      "Reached same-day reservation capacity",
      "Same-day slots closed — please select a future date",
    ],
  },
];
const QUICK_NOTICE_OPTIONS = QUICK_NOTICE_GROUPS.flatMap(({ options }) => (
  options.map((message) => ({ value: message, message }))
));

const getNoticeSelection = (message) => {
  if (!message) return "";
  return QUICK_NOTICE_OPTIONS.some((option) => option.message === message)
    ? message
    : CUSTOM_NOTICE_VALUE;
};

function AdminOrderingStatus() {
  const { user, role } = useAuth();
  const navigate = useNavigate();
  const [mobileNavigationOpen, setMobileNavigationOpen] = useState(false);
  const [status, setStatus] = useState(DEFAULT_ORDERING_STATUS);
  const [noticeSelection, setNoticeSelection] = useState("");
  const [disableSundayDelivery, setDisableSundayDelivery] = useState(false);
  const [settingsLoading, setSettingsLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [successMessage, setSuccessMessage] = useState("");
  const [logoutError, setLogoutError] = useState("");
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const [pulsingToggleKey, setPulsingToggleKey] = useState("");
  const togglePulseTimeoutRef = useRef(null);
  const togglePulseFrameRef = useRef(null);

  useEffect(() => () => {
    window.clearTimeout(togglePulseTimeoutRef.current);
    window.cancelAnimationFrame(togglePulseFrameRef.current);
  }, []);

  useEffect(() => {
    if (!user) return undefined;

    let orderingStatusData = null;
    let deliverySettingsData = null;
    let orderingStatusReady = false;
    let deliverySettingsReady = false;

    const applySettings = () => {
      if (!orderingStatusReady || !deliverySettingsReady) return;

      try {
        const nextStatus = normalizeOrderingStatus(orderingStatusData || {});
        if (
          !orderingStatusData
          && typeof deliverySettingsData?.deliveryEnabled === "boolean"
        ) {
          nextStatus.deliveryEnabled = deliverySettingsData.deliveryEnabled;
        }
        if (
          deliverySettingsData
          && typeof deliverySettingsData.disableSundayDelivery !== "boolean"
        ) {
          throw new Error("The saved Sunday delivery setting is invalid.");
        }
        setStatus(nextStatus);
        setNoticeSelection(getNoticeSelection(nextStatus.closedMessage));
        setDisableSundayDelivery(
          deliverySettingsData?.disableSundayDelivery === true,
        );
        setErrorMessage("");
      } catch (error) {
        console.error("Unable to load ordering status:", error);
        setErrorMessage(
          "The saved availability settings are invalid. Please reload or contact support.",
        );
      } finally {
        setSettingsLoading(false);
      }
    };

    const unsubscribeOrderingStatus = onSnapshot(
      ORDERING_STATUS_REF,
      (snapshot) => {
        orderingStatusData = snapshot.exists() ? snapshot.data() : null;
        orderingStatusReady = true;
        applySettings();
      },
      (error) => {
        console.error("Unable to load ordering status:", error);
        setErrorMessage("Could not load ordering status. Please try again.");
        setSettingsLoading(false);
      },
    );
    const unsubscribeDeliverySettings = onSnapshot(
      LEGACY_DELIVERY_REF,
      (snapshot) => {
        deliverySettingsData = snapshot.exists() ? snapshot.data() : null;
        deliverySettingsReady = true;
        applySettings();
      },
      (error) => {
        console.error("Unable to load Sunday delivery settings:", error);
        setErrorMessage(
          "Could not load the Sunday delivery schedule. Please try again.",
        );
        setSettingsLoading(false);
      },
    );

    return () => {
      unsubscribeOrderingStatus();
      unsubscribeDeliverySettings();
    };
  }, [user]);

  const handleSave = async () => {
    if (!user || saving || settingsLoading) return;

    const closedMessage = status.closedMessage.trim();
    if (closedMessage.length > 150) {
      setErrorMessage("The custom notice must be 150 characters or fewer.");
      return;
    }

    try {
      setSaving(true);
      setErrorMessage("");
      setSuccessMessage("");
      const batch = writeBatch(db);
      batch.set(ORDERING_STATUS_REF, {
        ...status,
        closedMessage,
        operatingHours: STANDARD_OPERATING_HOURS,
        updatedAt: serverTimestamp(),
        updatedBy: user.uid,
      });
      batch.set(LEGACY_DELIVERY_REF, {
        deliveryEnabled: status.deliveryEnabled,
        disableSundayDelivery,
        updatedAt: serverTimestamp(),
        updatedBy: user.uid,
      });
      await batch.commit();
      setStatus((current) => ({ ...current, closedMessage }));
      setNoticeSelection(getNoticeSelection(closedMessage));
      setSuccessMessage("Ordering and reservations status saved.");
    } catch (error) {
      console.error("Unable to save ordering status:", error);
      setErrorMessage("Could not save these settings. Please try again.");
    } finally {
      setSaving(false);
    }
  };

  const handleLogout = async () => {
    if (isLoggingOut) return;

    setLogoutError("");
    setIsLoggingOut(true);
    try {
      await logout();
      navigate("/login");
    } catch (error) {
      console.error("Unable to sign out:", error);
      setLogoutError("Could not sign out. Please try again.");
      setIsLoggingOut(false);
    }
  };

  const profileName = user?.displayName || user?.email || "";
  const roleLabel = getWorkspaceRoleLabel(role);
  const handleAvailabilityChange = (key, enabled) => {
    if (key === "disableSundayDelivery") {
      setDisableSundayDelivery(enabled);
    } else {
      setStatus((current) => ({
        ...current,
        [key]: enabled,
      }));
    }
    window.clearTimeout(togglePulseTimeoutRef.current);
    window.cancelAnimationFrame(togglePulseFrameRef.current);
    setPulsingToggleKey("");
    togglePulseFrameRef.current = window.requestAnimationFrame(() => {
      setPulsingToggleKey(key);
      togglePulseFrameRef.current = null;
      togglePulseTimeoutRef.current = window.setTimeout(() => {
        setPulsingToggleKey("");
      }, 380);
    });
    setSuccessMessage("");
  };

  const availabilityOptions = [
    { key: "dineInEnabled", label: "Dine-In", copy: "Accept dine-in orders." },
    { key: "deliveryEnabled", label: "Delivery", copy: "Accept delivery orders." },
    { key: "takeoutEnabled", label: "Take-Out", copy: "Accept take-out and pickup orders." },
    {
      key: "reservationsEnabled",
      label: "Reservations",
      copy: "When off, only same-day / current reservations are paused. Future dates stay available.",
    },
  ];
  const availabilityControlOptions = [
    ...availabilityOptions.slice(0, 2),
    {
      key: "disableSundayDelivery",
      label: "Disable Sunday delivery",
      copy: "This schedule follows Asia/Manila time. When enabled, customers cannot submit Delivery orders on Sundays.",
      isSundaySchedule: true,
    },
    ...availabilityOptions.slice(2),
  ];
  const isServiceOpen = availabilityOptions.some(({ key }) => status[key]);

  return (
    <main className="admin-reviews-page delivery-settings-page ordering-status-page">
      {mobileNavigationOpen && (
        <button
          type="button"
          className="admin-reviews-backdrop"
          aria-label="Close navigation menu"
          onClick={() => setMobileNavigationOpen(false)}
        />
      )}

      <aside
        className={`admin-reviews-sidebar ${
          mobileNavigationOpen ? "is-open" : ""
        }`}
        aria-label={`${roleLabel || "Café Owner"} navigation`}
      >
        <NavLink
          to="/admin/monthly-records"
          className="admin-reviews-brand"
          onClick={() => setMobileNavigationOpen(false)}
        >
          <span className="admin-reviews-brand-mark" aria-hidden="true">C</span>
          <span>
            <strong>Cactus Café</strong>
            <small>
              {(roleLabel || "Café Owner").toUpperCase()} WORKSPACE
            </small>
          </span>
        </NavLink>

        <div className="admin-reviews-sidebar-label">WORKSPACE</div>
        <nav className="admin-reviews-nav">
          <AdminWorkspaceNavigation
            classPrefix="admin-reviews"
            onNavigate={() => setMobileNavigationOpen(false)}
          />
        </nav>

        <div className="admin-reviews-sidebar-footer">
          <div className="admin-reviews-sidebar-note">
            <span aria-hidden="true">✦</span>
            <p>Manage current ordering and reservation availability.</p>
          </div>
          <button
            type="button"
            className="admin-reviews-logout"
            onClick={handleLogout}
            disabled={isLoggingOut}
            aria-busy={isLoggingOut}
          >
            <span className="admin-reviews-nav-icon" aria-hidden="true">↪</span>
            <span>{isLoggingOut ? "Signing out..." : "Log out"}</span>
          </button>
        </div>
      </aside>

      <div className="admin-reviews-main">
        <div className="admin-reviews-container">
          <header className="admin-reviews-header">
            <button
              type="button"
              className="admin-reviews-mobile-toggle"
              aria-label="Open navigation menu"
              aria-expanded={mobileNavigationOpen}
              onClick={() => setMobileNavigationOpen(true)}
            >
              <span />
              <span />
              <span />
            </button>
            <div className="admin-reviews-heading">
              <p className="admin-reviews-eyebrow">CAFE AVAILABILITY</p>
              <h1>Ordering &amp; Reservation Settings</h1>
              <p>Control which services customers can use right now.</p>
            </div>
            <div className="admin-reviews-profile">
              <span className="admin-reviews-profile-avatar" aria-hidden="true">
                {profileName.slice(0, 1).toUpperCase()}
              </span>
              <span className="admin-reviews-profile-copy">
                <strong>{profileName}</strong>
                {roleLabel && <small>{roleLabel}</small>}
              </span>
            </div>
          </header>

          <section className="delivery-settings-card ordering-status-card">
            <div className="ordering-status-left-column">
              <div className="ordering-status-summary-card">
                <div>
                  <h2>Operating hours</h2>
                  <p className="ordering-status-hours">{STANDARD_OPERATING_HOURS}</p>
                </div>
                <span
                  className={`ordering-status-open-badge ${
                    isServiceOpen ? "is-open" : "is-paused"
                  }`}
                >
                  <span aria-hidden="true" />
                  {isServiceOpen ? "Open" : "Paused"}
                </span>
              </div>

              <section className="ordering-status-channel-summary" aria-labelledby="active-channels-heading">
                <h3 id="active-channels-heading">Active Channels Summary</h3>
                <div className="ordering-status-channel-list">
                  {availabilityOptions.map(({ key, label }) => (
                    <span
                      className={`ordering-status-channel ${
                        status[key] ? "is-active" : "is-paused"
                      }`}
                      key={key}
                    >
                      <span aria-hidden="true" />
                      <strong>{label}</strong>
                      <small>{status[key] ? "Active" : "Paused"}</small>
                    </span>
                  ))}
                </div>
              </section>

              <div className="form-group ordering-status-message">
                <label htmlFor="noticeReason">Quick reason</label>
                <select
                  id="noticeReason"
                  value={noticeSelection}
                  disabled={settingsLoading || saving}
                  onChange={(event) => {
                    const selectedValue = event.target.value;
                    setNoticeSelection(selectedValue);
                    if (!selectedValue) {
                      setStatus((current) => ({
                        ...current,
                        closedMessage: "",
                      }));
                    } else if (selectedValue !== CUSTOM_NOTICE_VALUE) {
                      setStatus((current) => ({
                        ...current,
                        closedMessage: selectedValue.slice(0, 150).trim(),
                      }));
                    }
                    setSuccessMessage("");
                  }}
                >
                  <option value="">Choose a reason or clear the notice</option>
                  {QUICK_NOTICE_GROUPS.map(({ label, options }) => (
                    <optgroup label={label} key={label}>
                      {options.map((message) => (
                        <option value={message} key={message}>
                          {message}
                        </option>
                      ))}
                    </optgroup>
                  ))}
                  <optgroup label="Custom">
                    <option value={CUSTOM_NOTICE_VALUE}>Write a custom message</option>
                  </optgroup>
                </select>

                <label htmlFor="closedMessage">Optional customer notice</label>
                <textarea
                  id="closedMessage"
                  maxLength={150}
                  rows={3}
                  value={status.closedMessage}
                  disabled={settingsLoading || saving}
                  onChange={(event) => {
                    const closedMessage = event.target.value.slice(0, 150);
                    setStatus((current) => ({
                      ...current,
                      closedMessage,
                    }));
                    setNoticeSelection(getNoticeSelection(closedMessage));
                    setSuccessMessage("");
                  }}
                  placeholder="For example: Kitchen prepping for peak rush"
                />
                <small className="ordering-status-counter">
                  {status.closedMessage.length}/150 characters
                </small>
              </div>
            </div>

            <div className="ordering-status-options" role="group" aria-label="Service availability">
              {availabilityControlOptions.map(({
                key,
                label,
                copy,
                isSundaySchedule = false,
              }) => {
                const enabled = isSundaySchedule
                  ? disableSundayDelivery
                  : status[key];
                const available = isSundaySchedule ? !enabled : enabled;
                const stateLabel = isSundaySchedule
                  ? enabled ? "Blocked" : "Active"
                  : enabled ? "Active" : "Paused";

                return (
                  <label
                    className={`delivery-settings-toggle ordering-status-toggle ${
                      available ? "is-enabled" : "is-paused"
                    }${pulsingToggleKey === key ? " is-pulsing" : ""}`}
                    key={key}
                  >
                    <input
                      type="checkbox"
                      checked={enabled}
                      disabled={settingsLoading || saving}
                      onChange={(event) =>
                        handleAvailabilityChange(key, event.target.checked)
                      }
                    />
                    <span className="ordering-status-switch" aria-hidden="true">
                      <span />
                    </span>
                    <span className="ordering-status-toggle-copy">
                      <span className="ordering-status-toggle-heading">
                        <strong>{label}</strong>
                        <span
                          className={`ordering-status-badge ${
                            available ? "is-active" : "is-paused"
                          }${pulsingToggleKey === key ? " is-pulsing" : ""}`}
                        >
                          {stateLabel}
                        </span>
                      </span>
                      <small>{copy}</small>
                    </span>
                  </label>
                );
              })}
            </div>

            <footer className="ordering-status-footer">
              <div className="ordering-status-footer-copy">
                <p className="ordering-status-helper">
                  Review your service settings, then save to publish changes.
                </p>
                {settingsLoading && (
                  <p className="delivery-settings-feedback" role="status">
                    Loading current settings...
                  </p>
                )}
                {errorMessage && (
                  <p className="delivery-settings-feedback is-error" role="alert">
                    {errorMessage}
                  </p>
                )}
                {successMessage && (
                  <p className="delivery-settings-feedback" role="status">
                    {successMessage}
                  </p>
                )}
                {logoutError && (
                  <p className="delivery-settings-feedback is-error" role="alert">
                    {logoutError}
                  </p>
                )}
              </div>

              <div className="delivery-settings-actions ordering-status-actions">
                <button
                  type="button"
                  className="admin-refresh-button"
                  disabled={settingsLoading || saving}
                  onClick={handleSave}
                >
                  {saving ? "Saving..." : "Save status"}
                </button>
              </div>
            </footer>
          </section>
        </div>
      </div>
    </main>
  );
}

export default AdminOrderingStatus;
