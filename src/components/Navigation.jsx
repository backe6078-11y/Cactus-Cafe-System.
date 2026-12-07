import { useCallback, useEffect, useRef, useState } from "react";
import {
  collection,
  onSnapshot,
  query,
  where,
} from "firebase/firestore";
import { NavLink, useLocation, useNavigate } from "react-router-dom";

import { useAuth } from "../context/Authcontext";
import { useCart } from "../context/CartContext";
import { logout } from "../services/authService";
import { auth, db } from "../services/firebase";
import CartPanel from "./CartPanel";
import "../styles/Navigation.css";

const guestLinks = [
  { label: "Home", to: "/" },
  { label: "Menu", to: "/menu" },
  { label: "About", to: "/about" },
];

const customerLinks = [
  { label: "Menu", mobileLabel: "Menu", to: "/menu" },
  { label: "Reservations", mobileLabel: "Reserve", to: "/reservations" },
];

const adminLinks = [
  { label: "Ordering & Reservation Settings", to: "/admin/ordering-status" },
  { label: "Reviews", to: "/admin/reviews" },
  { label: "Customers & Security", to: "/admin/users" },
  { label: "Monthly Records", to: "/admin/monthly-records" },
];

const staffLinks = [
  { label: "Menu Management", to: "/admin/menu" },
  { label: "Orders", to: "/admin/orders" },
  { label: "Payment Management", to: "/admin/payments" },
  { label: "Reservations", to: "/admin/reservations" },
];

const getNotificationTone = (notification) => {
  const details = [
    notification.status,
    notification.title,
    notification.message,
  ]
    .filter((value) => typeof value === "string")
    .join(" ")
    .toLowerCase();

  return /\b(cancelled|canceled|declined|rejected|denied|failed|failure|needs attention|attention required)\b/.test(
    details,
  )
    ? "negative"
    : "positive";
};

const getAccountInitials = (name) => {
  const nameParts = String(name || "").trim().split(/\s+/).filter(Boolean);
  if (nameParts.length === 0) return "";

  const firstInitial = Array.from(nameParts[0])[0];
  const lastInitial =
    nameParts.length > 1
      ? Array.from(nameParts[nameParts.length - 1])[0]
      : "";

  return `${firstInitial}${lastInitial}`.toUpperCase();
};

function AccountAvatar({ user }) {
  const [failedImageUrl, setFailedImageUrl] = useState("");
  const imageUrl =
    typeof user?.photoURL === "string" ? user.photoURL.trim() : "";
  const initials = getAccountInitials(user?.displayName);

  return (
    <span className="navbar-account-avatar" aria-hidden="true">
      {imageUrl && failedImageUrl !== imageUrl ? (
        <img
          src={imageUrl}
          alt=""
          referrerPolicy="no-referrer"
          onError={() => setFailedImageUrl(imageUrl)}
        />
      ) : initials ? (
        <span>{initials}</span>
      ) : (
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <circle cx="12" cy="8" r="3.5" />
          <path d="M5.5 20a6.5 6.5 0 0 1 13 0" />
        </svg>
      )}
    </span>
  );
}

function OutForDeliveryToast({ notification, onDismiss }) {
  return (
    <aside className="delivery-status-toast" role="status" aria-live="polite">
      <span className="delivery-status-toast-icon" aria-hidden="true">
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M3 6h11v11H3z" />
          <path d="M14 10h4l3 3v4h-7z" />
          <circle cx="7.5" cy="18" r="1.5" />
          <circle cx="17.5" cy="18" r="1.5" />
        </svg>
      </span>
      <div className="delivery-status-toast-copy">
        <span>OUT FOR DELIVERY</span>
        <strong>Your order is on the way</strong>
        <p>{notification.message}</p>
        <small>Order {notification.orderId}</small>
      </div>
      <button
        type="button"
        className="delivery-status-toast-dismiss"
        aria-label={`Dismiss delivery update for order ${notification.orderId}`}
        onClick={() => onDismiss(notification.key)}
      >
        ×
      </button>
    </aside>
  );
}

function Navigation() {
  const [openMenuPath, setOpenMenuPath] = useState(null);
  const [openAccountMenuPath, setOpenAccountMenuPath] = useState(null);
  const [isCartOpen, setIsCartOpen] = useState(false);
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const [logoutError, setLogoutError] = useState("");
  const [unreadNotifications, setUnreadNotifications] = useState({
    userId: null,
    order: null,
    reservation: null,
  });
  const [deliveryToasts, setDeliveryToasts] = useState([]);
  const accountMenuRef = useRef(null);
  const accountTriggerRef = useRef(null);
  const mobileAccountTriggerRef = useRef(null);
  const cartButtonRef = useRef(null);
  const notificationAudioContextRef = useRef(null);
  const notificationSoundUnlockedRef = useRef(false);
  const seenDeliveryNotificationsRef = useRef(new Set());
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const { user, role, loading, roleError } = useAuth();
  const userId = user?.uid;
  const homePath = user ? "/customer" : "/";
  const { cart, totalItems, cartChangeKey } = useCart();
  const [previousPath, setPreviousPath] = useState(pathname);

  if (previousPath !== pathname) {
    setPreviousPath(pathname);
    setOpenMenuPath(null);
    setOpenAccountMenuPath(null);
  }

  const isMenuOpen = openMenuPath === pathname;
  const isAccountMenuOpen = openAccountMenuPath === pathname;
  const hasUnreadOrderNotifications =
    role === "customer"
    && unreadNotifications.userId === userId
    && Boolean(unreadNotifications.order);
  const hasUnreadReservationNotifications =
    role === "customer"
    && unreadNotifications.userId === userId
    && Boolean(unreadNotifications.reservation);
  const profileNotificationTone =
    hasUnreadOrderNotifications || hasUnreadReservationNotifications
      ? unreadNotifications.order === "negative"
        || unreadNotifications.reservation === "negative"
        ? "negative"
        : "positive"
      : null;

  const playNotificationChime = useCallback(() => {
    const audioContext = notificationAudioContextRef.current;
    if (
      !window.matchMedia("(max-width: 767px)").matches
      || !notificationSoundUnlockedRef.current
      || audioContext?.state !== "running"
    ) {
      return;
    }

    const notes = [
      { frequency: 880, startOffset: 0 },
      { frequency: 1174.66, startOffset: 0.11 },
    ];

    notes.forEach(({ frequency, startOffset }) => {
      const startAt = audioContext.currentTime + startOffset;
      const oscillator = audioContext.createOscillator();
      const gain = audioContext.createGain();
      oscillator.type = "sine";
      oscillator.frequency.setValueAtTime(frequency, startAt);
      gain.gain.setValueAtTime(0.0001, startAt);
      gain.gain.exponentialRampToValueAtTime(0.035, startAt + 0.025);
      gain.gain.exponentialRampToValueAtTime(0.0001, startAt + 0.19);
      oscillator.connect(gain);
      gain.connect(audioContext.destination);
      oscillator.start(startAt);
      oscillator.stop(startAt + 0.2);
    });
  }, []);

  useEffect(() => {
    if (loading || role !== "customer" || !userId) return undefined;

    let active = true;
    const unlockNotificationSound = () => {
      if (!window.matchMedia("(max-width: 767px)").matches) return;

      const AudioContextConstructor =
        window.AudioContext || window.webkitAudioContext;
      if (!AudioContextConstructor) return;

      let audioContext;
      try {
        audioContext = notificationAudioContextRef.current;
        if (!audioContext || audioContext.state === "closed") {
          audioContext = new AudioContextConstructor();
          notificationAudioContextRef.current = audioContext;
        }

        if (audioContext.state === "running") {
          notificationSoundUnlockedRef.current = true;
          return;
        }

        audioContext.resume().then(() => {
          if (active && audioContext.state === "running") {
            notificationSoundUnlockedRef.current = true;
          }
        }).catch((audioError) => {
          console.warn("Unable to enable notification sound:", audioError);
        });
      } catch (audioError) {
        console.warn("Unable to enable notification sound:", audioError);
      }
    };

    document.addEventListener("pointerdown", unlockNotificationSound);
    document.addEventListener("keydown", unlockNotificationSound);

    return () => {
      active = false;
      document.removeEventListener("pointerdown", unlockNotificationSound);
      document.removeEventListener("keydown", unlockNotificationSound);
    };
  }, [loading, role, userId]);

  useEffect(() => {
    if (loading || role !== "customer" || !userId) {
      return undefined;
    }

    const unreadNotificationsQuery = query(
      collection(db, "notifications"),
      where("userId", "==", userId),
      where("isRead", "==", false),
    );
    let hasInitialServerSnapshot = false;
    const observedNotificationIds = new Set();

    return onSnapshot(
      unreadNotificationsQuery,
      { includeMetadataChanges: true },
      (snapshot) => {
        const unreadTypes = { order: null, reservation: null };

        snapshot.forEach((notification) => {
          const data = notification.data();
          const type = data.type;
          if (type === "order" || type === "reservation") {
            const tone = getNotificationTone(data);
            unreadTypes[type] =
              unreadTypes[type] === "negative" || tone === "negative"
                ? "negative"
                : "positive";
          }
        });

        setUnreadNotifications({ userId, ...unreadTypes });

        snapshot.docChanges().forEach((change) => {
          if (change.type !== "added") return;

          const notification = change.doc.data();
          if (hasInitialServerSnapshot) {
            if (!observedNotificationIds.has(change.doc.id)) {
              observedNotificationIds.add(change.doc.id);
              if (notification.type === "order" || notification.type === "reservation") {
                playNotificationChime();
              }
            }
          } else {
            observedNotificationIds.add(change.doc.id);
          }

          if (
            notification.type !== "order"
            || notification.title !== "Order status updated"
            || typeof notification.itemId !== "string"
            || !notification.itemId
            || typeof notification.message !== "string"
            || !notification.message.startsWith(
              "Your delivery order is on the way.",
            )
          ) {
            return;
          }

          const toastKey =
            `${userId}:${notification.itemId}:Out for Delivery`;
          const storageKey = `cactus-cafe:delivery-toast:${toastKey}`;
          let alreadySeen =
            seenDeliveryNotificationsRef.current.has(storageKey);

          try {
            alreadySeen = alreadySeen
              || window.sessionStorage.getItem(storageKey) === "shown";
          } catch (storageError) {
            console.error(
              "Unable to read delivery notification session state:",
              storageError,
            );
          }
          if (alreadySeen) return;

          seenDeliveryNotificationsRef.current.add(storageKey);
          try {
            window.sessionStorage.setItem(storageKey, "shown");
          } catch (storageError) {
            console.error(
              "Unable to save delivery notification session state:",
              storageError,
            );
          }

          setDeliveryToasts((currentToasts) => (
            currentToasts.some((toast) => toast.key === toastKey)
              ? currentToasts
              : [
                ...currentToasts,
                {
                  key: toastKey,
                  userId,
                  orderId: notification.itemId,
                  message: notification.message,
                },
              ]
          ));
        });

        if (!snapshot.metadata.fromCache && !hasInitialServerSnapshot) {
          snapshot.docs.forEach((notification) => {
            observedNotificationIds.add(notification.id);
          });
          hasInitialServerSnapshot = true;
        }
      },
      (error) => {
        console.error("Error listening for unread notifications:", error);
        setUnreadNotifications({
          userId,
          order: null,
          reservation: null,
        });
      },
    );
  }, [loading, role, userId, playNotificationChime]);

  const closeCart = useCallback(() => {
    setIsCartOpen(false);
    cartButtonRef.current?.focus();
  }, []);

  const proceedToCheckout = () => {
    setIsCartOpen(false);
    navigate("/checkout", { state: { cart } });
  };

  const continueShopping = () => {
    closeCart();
    navigate("/menu");
  };

  useEffect(() => {
    if (!isAccountMenuOpen) return undefined;

    const closeOnOutsideClick = (event) => {
      if (!accountMenuRef.current?.contains(event.target)) {
        setOpenAccountMenuPath(null);
      }
    };
    const closeOnEscape = (event) => {
      if (event.key === "Escape") {
        setOpenAccountMenuPath(null);
        const trigger = window.matchMedia("(max-width: 767px)").matches
          ? mobileAccountTriggerRef.current
          : accountTriggerRef.current;
        trigger?.focus();
      }
    };

    document.addEventListener("pointerdown", closeOnOutsideClick);
    document.addEventListener("keydown", closeOnEscape);

    return () => {
      document.removeEventListener("pointerdown", closeOnOutsideClick);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [isAccountMenuOpen]);

  const navLinkClass = ({ isActive }) =>
    isActive ? "navbar-link active" : "navbar-link";
  const accountLinkClass = ({ isActive }) =>
    `navbar-account-link${isActive ? " active" : ""}`;

  const links = !user
    ? guestLinks
    : role === "customer"
      ? customerLinks
      : role === "admin"
        ? adminLinks
        : role === "staff"
          ? staffLinks
          : [];

  const handleLogout = async () => {
    if (isLoggingOut) return;

    setLogoutError("");
    setIsLoggingOut(true);

    try {
      await logout();
      setOpenMenuPath(null);
      setOpenAccountMenuPath(null);
      navigate("/", { replace: true });
    } catch (error) {
      console.error("Logout error:", error);
      setLogoutError("Unable to log out. Please try again.");
    } finally {
      setIsLoggingOut(false);
    }
  };

  return (
    <>
      <nav
        className={`navbar${role === "customer" ? " is-customer" : ""}`}
        aria-label="Main navigation"
      >
        <div className="navbar-container">
          <NavLink
            to={homePath}
            className="navbar-logo"
            aria-label="Cactus Cafe home"
            onClick={() => {
              setOpenMenuPath(null);
              setOpenAccountMenuPath(null);
            }}
          >
            <span className="navbar-monogram" aria-hidden="true">
              C
            </span>
            <span>Cactus Cafe</span>
          </NavLink>

          <div className="navbar-mobile-track">
            <div
              className={`navbar-actions${isMenuOpen ? " is-open" : ""}`}
              id="navbar-menu"
            >
              <ul className="navbar-links">
                {loading ? (
                  <li className="navbar-loading" role="status">
                    Checking account...
                  </li>
                ) : (
                  links.map((link) => (
                    <li key={link.to}>
                      <NavLink
                        to={link.to}
                        end={link.to === "/"}
                        className={navLinkClass}
                        onClick={() => setOpenMenuPath(null)}
                      >
                        {role === "customer" && (
                          <span className="navbar-link-icon" aria-hidden="true">
                            {link.to === "/menu" ? (
                              <svg
                                viewBox="0 0 24 24"
                                fill="none"
                                stroke="currentColor"
                                strokeWidth="1.8"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                              >
                                <path d="M4 6h16M4 12h16M4 18h16" />
                              </svg>
                            ) : (
                              <svg
                                viewBox="0 0 24 24"
                                fill="none"
                                stroke="currentColor"
                                strokeWidth="1.8"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                              >
                                <rect x="3" y="5" width="18" height="16" rx="2" />
                                <path d="M16 3v4M8 3v4M3 10h18" />
                              </svg>
                            )}
                          </span>
                        )}
                        <span className="navbar-link-label">{link.label}</span>
                        {role === "customer" && (
                          <span className="navbar-link-mobile-label">
                            {link.mobileLabel}
                          </span>
                        )}
                      </NavLink>
                    </li>
                  ))
                )}
              </ul>

              {!loading && !user && (
                <NavLink
                  to="/login"
                  className="login-btn"
                  onClick={() => setOpenMenuPath(null)}
                >
                  Login
                </NavLink>
              )}

              {!loading && user && ["admin", "staff"].includes(role) && (
                <button
                  type="button"
                  className="login-btn navbar-logout"
                  onClick={handleLogout}
                  disabled={isLoggingOut}
                >
                  {isLoggingOut ? "Logging out..." : "Logout"}
                </button>
              )}

              {(roleError || (logoutError && role !== "customer")) && (
                <p className="navbar-error" role="alert">
                  {logoutError || roleError}
                </p>
              )}
            </div>

            <div className="navbar-tools">
              {!loading && user && role === "customer" && (
                <button
                  ref={cartButtonRef}
                  type="button"
                  className="navbar-cart-link"
                  aria-expanded={isCartOpen}
                  aria-controls="cart-summary-panel"
                  aria-label={`My cart, ${totalItems} ${
                    totalItems === 1 ? "item" : "items"
                  }`}
                  onClick={() => setIsCartOpen(true)}
                >
                  <span
                    className="navbar-cart-announcement"
                    aria-live="polite"
                    aria-atomic="true"
                  >
                    Cart has {totalItems} {totalItems === 1 ? "item" : "items"}
                  </span>
                  <svg
                    aria-hidden="true"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <path d="M3 4h2l2.2 10.2a2 2 0 0 0 2 1.6h8.5a2 2 0 0 0 1.9-1.5L21 8H6" />
                    <circle cx="10" cy="20" r="1" />
                    <circle cx="18" cy="20" r="1" />
                  </svg>
                  {totalItems > 0 && (
                    <span
                      key={cartChangeKey}
                      className="navbar-cart-count"
                      aria-hidden="true"
                    >
                      {totalItems}
                    </span>
                  )}
                  <span className="navbar-mobile-item-label" aria-hidden="true">
                    Cart
                  </span>
                </button>
              )}

              {!loading && user && role === "customer" && (
                <NavLink
                  to="/favorites"
                  className={({ isActive }) =>
                    `navbar-favorites-link${isActive ? " active" : ""}`
                  }
                  aria-label="Favorites"
                  title="Favorites"
                  onClick={() => setOpenMenuPath(null)}
                >
                  <svg
                    aria-hidden="true"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8l1.1 1.1L12 21l7.8-7.5 1.1-1.1a5.5 5.5 0 0 0-.1-7.8Z" />
                  </svg>
                  <span className="navbar-mobile-item-label" aria-hidden="true">
                    Saved
                  </span>
                </NavLink>
              )}

              {!loading && user && role === "customer" && (
                <div className="navbar-account" ref={accountMenuRef}>
                  <button
                    ref={accountTriggerRef}
                    type="button"
                    className="navbar-account-trigger"
                    aria-label="Account menu"
                    aria-expanded={isAccountMenuOpen}
                    aria-controls="navbar-account-menu"
                    onClick={() =>
                      setOpenAccountMenuPath((openPath) =>
                        openPath === pathname ? null : pathname,
                      )
                    }
                  >
                    <AccountAvatar user={auth.currentUser} />
                  </button>
                  <div
                    className={`navbar-account-menu${isAccountMenuOpen ? " is-open" : ""}`}
                    id="navbar-account-menu"
                    role="group"
                    aria-label="Account"
                    aria-hidden={!isAccountMenuOpen}
                    inert={!isAccountMenuOpen}
                  >
                      <p className="navbar-account-heading">Your account</p>
                      <NavLink
                        to="/my-account"
                        className={accountLinkClass}
                        onClick={() => setOpenAccountMenuPath(null)}
                      >
                        <svg
                          className="navbar-account-icon"
                          aria-hidden="true"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="1.8"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        >
                          <circle cx="12" cy="8" r="3.5" />
                          <path d="M5.5 20a6.5 6.5 0 0 1 13 0" />
                        </svg>
                        My Account
                      </NavLink>
                      <NavLink
                        to="/my-orders"
                        className={accountLinkClass}
                        onClick={() => setOpenAccountMenuPath(null)}
                      >
                        <svg
                          className="navbar-account-icon"
                          aria-hidden="true"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="1.8"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        >
                          <path d="m21 8-2-5H5L3 8" />
                          <path d="M3 8h18v12H3z" />
                          <path d="M10 12h4" />
                        </svg>
                        My Orders
                        {hasUnreadOrderNotifications && (
                          <span
                            className={`navbar-unread-dot${unreadNotifications.order === "negative" ? " is-negative" : ""}`}
                            role="img"
                            aria-label={
                              unreadNotifications.order === "negative"
                                ? "Unread order update needs attention"
                                : "Unread order status update"
                            }
                          />
                        )}
                      </NavLink>
                      <NavLink
                        to="/my-reservations"
                        className={accountLinkClass}
                        onClick={() => setOpenAccountMenuPath(null)}
                      >
                        <svg
                          className="navbar-account-icon"
                          aria-hidden="true"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="1.8"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        >
                          <rect x="3" y="5" width="18" height="16" rx="2" />
                          <path d="M16 3v4M8 3v4M3 10h18" />
                        </svg>
                        My Reservations
                        {hasUnreadReservationNotifications && (
                          <span
                            className={`navbar-unread-dot${unreadNotifications.reservation === "negative" ? " is-negative" : ""}`}
                            role="img"
                            aria-label={
                              unreadNotifications.reservation === "negative"
                                ? "Unread reservation update needs attention"
                                : "Unread reservation status update"
                            }
                          />
                        )}
                      </NavLink>
                      <NavLink
                        to="/my-reviews"
                        className={accountLinkClass}
                        onClick={() => setOpenAccountMenuPath(null)}
                      >
                        <svg
                          className="navbar-account-icon"
                          aria-hidden="true"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="1.8"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        >
                          <path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2-5.6-3-5.6 3 1.1-6.2L3 9.6l6.2-.9L12 3Z" />
                        </svg>
                        My Reviews
                      </NavLink>
                      <div className="navbar-account-divider" />
                      <button
                        type="button"
                        className="navbar-account-logout"
                        onClick={handleLogout}
                        disabled={isLoggingOut}
                      >
                        <svg
                          className="navbar-account-icon"
                          aria-hidden="true"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="1.8"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        >
                          <path d="M10 17l5-5-5-5M15 12H3" />
                          <path d="M12 3h6a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-6" />
                        </svg>
                        {isLoggingOut ? "Logging out..." : "Logout"}
                      </button>
                      {logoutError && (
                        <p
                          className="navbar-error account-menu-error"
                          role="alert"
                        >
                          {logoutError}
                        </p>
                      )}
                  </div>
                  <button
                    ref={mobileAccountTriggerRef}
                    type="button"
                    className={`navbar-mobile-profile${pathname === "/my-account" || isAccountMenuOpen ? " active" : ""}`}
                    aria-label="Profile"
                    title="Profile"
                    aria-expanded={isAccountMenuOpen}
                    aria-controls="navbar-account-menu"
                    onClick={() =>
                      setOpenAccountMenuPath((openPath) =>
                        openPath === pathname ? null : pathname,
                      )
                    }
                  >
                    <AccountAvatar user={auth.currentUser} />
                    {profileNotificationTone && (
                      <span
                        className={`navbar-unread-dot navbar-profile-unread-dot${profileNotificationTone === "negative" ? " is-negative" : ""}`}
                        role="img"
                        aria-label={
                          profileNotificationTone === "negative"
                            ? "Unread account update needs attention"
                            : "Unread account status update"
                        }
                      />
                    )}
                    <span className="navbar-mobile-item-label" aria-hidden="true">
                      Profile
                    </span>
                  </button>
                </div>
              )}

              <button
                type="button"
                className="navbar-toggle"
                aria-label={
                  isMenuOpen ? "Close navigation menu" : "Open navigation menu"
                }
                aria-expanded={isMenuOpen}
                aria-controls="navbar-menu"
                onClick={() =>
                  setOpenMenuPath((openPath) =>
                    openPath === pathname ? null : pathname,
                  )
                }
              >
                <span />
                <span />
                <span />
              </button>
            </div>
          </div>
        </div>
      </nav>
      {role === "customer"
        && deliveryToasts.some((toast) => toast.userId === userId) && (
        <div className="delivery-status-toast-stack">
          {deliveryToasts
            .filter((toast) => toast.userId === userId)
            .map((notification) => (
            <OutForDeliveryToast
              key={notification.key}
              notification={notification}
              onDismiss={(toastKey) => {
                setDeliveryToasts((currentToasts) =>
                  currentToasts.filter((toast) => toast.key !== toastKey)
                );
              }}
            />
          ))}
        </div>
      )}
      <CartPanel
        isOpen={isCartOpen}
        onClose={closeCart}
        onCheckout={proceedToCheckout}
        onContinueShopping={continueShopping}
      />
    </>
  );
}

export default Navigation;