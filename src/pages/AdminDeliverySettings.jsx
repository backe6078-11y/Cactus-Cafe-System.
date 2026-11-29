import { useEffect, useRef, useState } from "react";
import { signOut } from "firebase/auth";
import {
  doc,
  onSnapshot,
  serverTimestamp,
  writeBatch,
} from "firebase/firestore";
import { NavLink, useNavigate } from "react-router-dom";

import AdminWorkspaceNavigation from "../components/AdminWorkspaceNavigation";
import { useAuth } from "../context/Authcontext";
import { auth, db } from "../services/firebase";
import {
  DEFAULT_ORDERING_STATUS,
  normalizeOrderingStatus,
  STANDARD_OPERATING_HOURS,
} from "../services/orderingStatus";
import "../styles/AdminReviews.css";
import "../styles/AdminSidebar.css";
import "../styles/AdminDeliverySettings.css";

const ORDERING_STATUS_REF = doc(db, "cafeSettings", "orderingStatus");
const LEGACY_DELIVERY_REF = doc(db, "cafeSettings", "delivery");

function AdminDeliverySettings() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [mobileNavigationOpen, setMobileNavigationOpen] = useState(false);
  const [deliveryEnabled, setDeliveryEnabled] = useState(true);
  const [disableSundayDelivery, setDisableSundayDelivery] = useState(false);
  const [orderingStatus, setOrderingStatus] = useState(
    DEFAULT_ORDERING_STATUS,
  );
  const [settingsLoading, setSettingsLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [successMessage, setSuccessMessage] = useState("");
  const [logoutError, setLogoutError] = useState("");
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
        const nextOrderingStatus = normalizeOrderingStatus(
          orderingStatusData || {},
        );
        if (
          !orderingStatusData
          && typeof deliverySettingsData?.deliveryEnabled === "boolean"
        ) {
          nextOrderingStatus.deliveryEnabled =
            deliverySettingsData.deliveryEnabled;
        }
        if (
          deliverySettingsData
          && typeof deliverySettingsData.disableSundayDelivery !== "boolean"
        ) {
          throw new Error("A delivery setting has an invalid value.");
        }
        setOrderingStatus(nextOrderingStatus);
        setDeliveryEnabled(nextOrderingStatus.deliveryEnabled);
        setDisableSundayDelivery(
          deliverySettingsData?.disableSundayDelivery === true,
        );
        setErrorMessage("");
      } catch (error) {
        console.error("Unable to load delivery settings:", error);
        setErrorMessage(
          "The saved setting is invalid. Choose a value and save to replace it.",
        );
      } finally {
        setSettingsLoading(false);
      }
    };

    const unsubscribeOrderingStatus = onSnapshot(
      ORDERING_STATUS_REF,
      (settingSnapshot) => {
        orderingStatusData = settingSnapshot.exists()
          ? settingSnapshot.data()
          : null;
        orderingStatusReady = true;
        applySettings();
      },
      (error) => {
        console.error("Unable to load delivery settings:", error);
        setErrorMessage("Could not load the current setting. Try again.");
        setSettingsLoading(false);
      },
    );
    const unsubscribeDeliverySettings = onSnapshot(
      LEGACY_DELIVERY_REF,
      (settingSnapshot) => {
        deliverySettingsData = settingSnapshot.exists()
          ? settingSnapshot.data()
          : null;
        deliverySettingsReady = true;
        applySettings();
      },
      (error) => {
        console.error("Unable to load the Sunday delivery schedule:", error);
        setErrorMessage("Could not load the Sunday delivery schedule.");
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

    try {
      setSaving(true);
      setErrorMessage("");
      setSuccessMessage("");
      const batch = writeBatch(db);
      batch.set(ORDERING_STATUS_REF, {
        ...orderingStatus,
        deliveryEnabled,
        operatingHours: STANDARD_OPERATING_HOURS,
        updatedAt: serverTimestamp(),
        updatedBy: user.uid,
      });
      batch.set(LEGACY_DELIVERY_REF, {
        deliveryEnabled,
        disableSundayDelivery,
        updatedAt: serverTimestamp(),
        updatedBy: user.uid,
      });
      await batch.commit();
      setSuccessMessage("Delivery settings saved.");
    } catch (error) {
      console.error("Unable to save delivery settings:", error);
      setErrorMessage("Could not save this setting. Please try again.");
    } finally {
      setSaving(false);
    }
  };

  const handleLogout = async () => {
    try {
      await signOut(auth);
      navigate("/login");
    } catch (error) {
      console.error("Unable to sign out:", error);
      setLogoutError("Could not sign out. Please try again.");
    }
  };

  const profileName = user?.displayName || user?.email || "Cafe Admin";
  const handleToggleChange = (key, enabled) => {
    if (key === "deliveryEnabled") {
      setDeliveryEnabled(enabled);
    } else {
      setDisableSundayDelivery(enabled);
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

  return (
    <main className="admin-reviews-page delivery-settings-page">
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
        aria-label="Admin navigation"
      >
        <NavLink
          to="/admin/monthly-records"
          className="admin-reviews-brand"
          onClick={() => setMobileNavigationOpen(false)}
        >
          <span className="admin-reviews-brand-mark" aria-hidden="true">
            C
          </span>
          <span>
            <strong>Cactus Café</strong>
            <small>ADMIN WORKSPACE</small>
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
            <p>Keep delivery availability current for every guest.</p>
          </div>
          <button
            type="button"
            className="admin-reviews-logout"
            onClick={handleLogout}
          >
            <span className="admin-reviews-nav-icon" aria-hidden="true">
              ↪
            </span>
            <span>Log out</span>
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
              <p className="admin-reviews-eyebrow">DELIVERY CONFIGURATION</p>
              <h1>Delivery Settings</h1>
              <p>
                Manage Delivery availability for every day and the Sunday
                schedule.
              </p>
            </div>

            <div className="admin-reviews-profile">
              <span
                className="admin-reviews-profile-avatar"
                aria-hidden="true"
              >
                {profileName.slice(0, 1).toUpperCase()}
              </span>
              <span className="admin-reviews-profile-copy">
                <strong>{profileName}</strong>
                <small>Staff</small>
              </span>
            </div>
          </header>

          <section
            className="delivery-settings-card"
            aria-labelledby="delivery-availability-title"
          >
            <div className="delivery-settings-overview">
              <p className="admin-reviews-eyebrow">ORDER AVAILABILITY</p>
              <h2 id="delivery-availability-title">
                Delivery &amp; Schedule Overview
              </h2>
              <p className="delivery-settings-overview-copy">
                A live snapshot of your delivery channels and weekly schedule.
              </p>
              <div className="delivery-settings-status-list">
                <span
                  className={`delivery-settings-status-pill ${
                    deliveryEnabled ? "is-active" : "is-paused"
                  }${pulsingToggleKey === "deliveryEnabled" ? " is-pulsing" : ""}`}
                >
                  <span aria-hidden="true" />
                  {deliveryEnabled ? "Delivery Active" : "Delivery Paused"}
                </span>
                <span
                  className={`delivery-settings-status-pill ${
                    disableSundayDelivery ? "is-paused" : "is-active"
                  }${pulsingToggleKey === "disableSundayDelivery" ? " is-pulsing" : ""}`}
                >
                  <span aria-hidden="true" />
                  <span>
                    <strong>
                      {disableSundayDelivery ? "Sundays Blocked" : "Sundays Open"}
                    </strong>
                    <small>• Asia/Manila</small>
                  </span>
                </span>
              </div>
              <p className="delivery-settings-note">
                Take-Out and Dine-In remain available when Delivery is off.
              </p>
            </div>

            <div className="delivery-settings-controls">
              <label
                className={`delivery-settings-control ${
                  deliveryEnabled ? "is-enabled" : "is-paused"
                }${pulsingToggleKey === "deliveryEnabled" ? " is-pulsing" : ""}`}
              >
                <input
                  type="checkbox"
                  checked={deliveryEnabled}
                  disabled={settingsLoading || saving}
                  onChange={(event) =>
                    handleToggleChange("deliveryEnabled", event.target.checked)
                  }
                />
                <span className="delivery-settings-switch" aria-hidden="true">
                  <span />
                </span>
                <span className="delivery-settings-control-copy">
                  <span className="delivery-settings-control-heading">
                    <strong>Enable Delivery orders</strong>
                    <span
                      className={`delivery-settings-badge ${
                        deliveryEnabled ? "is-active" : "is-paused"
                      }${pulsingToggleKey === "deliveryEnabled" ? " is-pulsing" : ""}`}
                    >
                      {deliveryEnabled ? "Active" : "Paused"}
                    </span>
                  </span>
                  <small>
                    {deliveryEnabled
                      ? "Customers can place delivery orders every day, subject to the Sunday schedule."
                      : "Delivery orders are unavailable on every day, including Sundays."}
                  </small>
                </span>
              </label>

              <label
                className={`delivery-settings-control ${
                  disableSundayDelivery ? "is-paused" : "is-enabled"
                }${pulsingToggleKey === "disableSundayDelivery" ? " is-pulsing" : ""}`}
              >
                <input
                  type="checkbox"
                  checked={disableSundayDelivery}
                  disabled={settingsLoading || saving}
                  onChange={(event) =>
                    handleToggleChange(
                      "disableSundayDelivery",
                      event.target.checked,
                    )
                  }
                />
                <span className="delivery-settings-switch" aria-hidden="true">
                  <span />
                </span>
                <span className="delivery-settings-control-copy">
                  <span className="delivery-settings-control-heading">
                    <strong>Disable Sunday delivery</strong>
                    <span
                      className={`delivery-settings-badge ${
                        disableSundayDelivery ? "is-paused" : "is-active"
                      }${pulsingToggleKey === "disableSundayDelivery" ? " is-pulsing" : ""}`}
                    >
                      {disableSundayDelivery ? "Blocked" : "Open"}
                    </span>
                  </span>
                  <small>
                    This schedule follows Asia/Manila time. When enabled,
                    customers cannot submit Delivery orders on Sundays.
                  </small>
                </span>
              </label>
            </div>

            <footer className="delivery-settings-footer">
              <div className="delivery-settings-footer-copy">
                <p className="delivery-settings-helper">
                  Review your delivery settings, then save to publish changes.
                </p>
                {settingsLoading && (
                  <p className="delivery-settings-feedback" role="status">
                    Loading current setting...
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
              <div className="delivery-settings-actions">
                <button
                  type="button"
                  className="admin-refresh-button"
                  disabled={settingsLoading || saving}
                  onClick={handleSave}
                >
                  {saving ? "Saving..." : "Save setting"}
                </button>
              </div>
            </footer>
          </section>
        </div>
      </div>
    </main>
  );
}

export default AdminDeliverySettings;
