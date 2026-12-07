import {
  BrowserRouter,
  Navigate,
  Routes,
  Route,
  useLocation,
  useNavigate,
} from "react-router-dom";
import { useEffect, useLayoutEffect, useState } from "react";

import HomePage from "../pages/HomePage";
import MenuPage from "../pages/MenuPage";
import AboutPage from "../pages/AboutPage";
import Login from "../pages/login";
import Register from "../pages/Register";
import Terms from "../pages/Terms";
import PrivacyPolicy from "../pages/PrivacyPolicy";
import Navigation from "../components/Navigation";
import RiderNavbar from "../components/RiderNavbar";
import SiteFooter from "../components/SiteFooter";
import { useAuth } from "../context/Authcontext";
import CheckoutPage from "../pages/CheckoutPage";
import MyOrders from "../pages/MyOrders";
import Favorites from "../pages/Favorites";
import ReservationsPage from "../pages/ReservationsPage";
import MyReservations from "../pages/MyReservations";
import MyReviews from "../pages/MyReviews";
import MyAccount from "../pages/MyAccount";
import AdminOrders from "../pages/AdminOrders";
import AdminReservations from "../pages/AdminReservations";
import AdminReviews from "../pages/AdminReviews";
import AdminMonthlyRecords from "../pages/AdminMonthlyRecords";
import AdminMenu from "../pages/AdminMenu";
import AdminUsers from "../pages/AdminUsers";
import AdminPayments from "../pages/AdminPayments";
import AdminOrderingStatus from "../pages/AdminOrderingStatus";
import RiderDashboard from "../pages/RiderDashboard";
import {
  getSafeCustomerReturnTo,
  savePendingEmailVerificationReturnTo,
} from "../utils/emailVerificationFlow";
import { refreshMobileData } from "../utils/mobileRefresh";

const getWorkspaceHome = (role) => (
  role === "rider"
    ? "/rider"
    : role === "admin"
      ? "/admin/ordering-status"
      : role === "staff"
        ? "/admin/orders"
        : "/menu"
);

function WorkspaceRoute({
  children,
  staffOnly = false,
}) {
  const { user, role, loading, roleError } = useAuth();

  if (loading) {
    return null;
  }

  if (!user || roleError || !role) {
    return <Navigate to="/login" replace />;
  }

  if (
    (staffOnly && role === "staff")
    || (!staffOnly && role === "admin")
  ) {
    return children;
  }

  return <Navigate to={getWorkspaceHome(role)} replace />;
}

function WorkspaceIndexRoute() {
  const { user, role, loading, roleError } = useAuth();

  if (loading) {
    return null;
  }

  if (!user || roleError || !role) {
    return <Navigate to="/login" replace />;
  }

  return <Navigate to={getWorkspaceHome(role)} replace />;
}

function RiderRoute({ children }) {
  const { user, role, loading, roleError } = useAuth();

  if (loading) {
    return null;
  }

  if (!user || roleError || !role) {
    return <Navigate to="/login" replace />;
  }

  if (role === "rider") {
    return children;
  }

  return <Navigate to={getWorkspaceHome(role)} replace />;
}

function HomeRoute() {
  const { user, role, loading } = useAuth();

  if (loading) {
    return null;
  }

  if (user && ["admin", "staff", "rider"].includes(role)) {
    return <Navigate to={getWorkspaceHome(role)} replace />;
  }

  return <HomePage />;
}

function EmailVerificationRedirect({ user, returnTo }) {
  const navigate = useNavigate();
  const safeReturnTo = getSafeCustomerReturnTo(returnTo);

  useEffect(() => {
    savePendingEmailVerificationReturnTo(user.uid, safeReturnTo);
    navigate("/register", {
      replace: true,
      state: {
        emailVerification: {
          uid: user.uid,
          returnTo: safeReturnTo,
        },
      },
    });
  }, [navigate, safeReturnTo, user.uid]);

  return null;
}

function MobilePullToRefresh() {
  const [pullDistance, setPullDistance] = useState(0);
  const [isRefreshing, setIsRefreshing] = useState(false);

  useEffect(() => {
    let startY = 0;
    let lastDelta = 0;
    let tracking = false;
    let refreshing = false;
    let active = true;
    let refreshTimeout;
    const threshold = 68;
    const ignoredTargets = [
      "form",
      "input",
      "textarea",
      "select",
      "button",
      "a",
      "[contenteditable='true']",
      "[role='button']",
      "[data-no-pull-refresh]",
      ".featured-hero-carousel",
      ".category-tabs",
    ].join(", ");

    const handleTouchStart = (event) => {
      if (
        refreshing
        || !window.matchMedia("(max-width: 767px)").matches
        || window.scrollY > 2
        || event.touches.length !== 1
        || !(event.target instanceof Element)
        || event.target.closest(ignoredTargets)
      ) {
        tracking = false;
        return;
      }

      startY = event.touches[0].clientY;
      lastDelta = 0;
      tracking = true;
    };

    const handleTouchMove = (event) => {
      if (!tracking) return;
      if (event.touches.length !== 1) {
        resetPull();
        return;
      }

      const delta = event.touches[0].clientY - startY;
      if (delta <= 0) {
        lastDelta = 0;
        setPullDistance(0);
        return;
      }

      if (window.scrollY > 2) {
        tracking = false;
        setPullDistance(0);
        return;
      }

      lastDelta = delta;
      setPullDistance(Math.min(delta, threshold));
      if (event.cancelable) event.preventDefault();
    };

    const resetPull = () => {
      tracking = false;
      lastDelta = 0;
      setPullDistance(0);
    };

    const handleTouchEnd = () => {
      if (!tracking) return;
      tracking = false;

      if (lastDelta >= threshold) {
        refreshing = true;
        setPullDistance(threshold);
        setIsRefreshing(true);
        const refreshStartedAt = Date.now();
        refreshMobileData()
          .catch((refreshError) => {
            console.error("Unable to refresh mobile page data:", refreshError);
          })
          .finally(() => {
            if (!active) return;
            const remainingFeedbackTime = Math.max(
              0,
              1000 - (Date.now() - refreshStartedAt),
            );
            refreshTimeout = window.setTimeout(() => {
              refreshing = false;
              setIsRefreshing(false);
              setPullDistance(0);
            }, remainingFeedbackTime);
          });
        return;
      }

      setPullDistance(0);
    };

    document.addEventListener("touchstart", handleTouchStart, { passive: true });
    document.addEventListener("touchmove", handleTouchMove, { passive: false });
    document.addEventListener("touchend", handleTouchEnd, { passive: true });
    document.addEventListener("touchcancel", resetPull, { passive: true });

    return () => {
      active = false;
      window.clearTimeout(refreshTimeout);
      document.removeEventListener("touchstart", handleTouchStart);
      document.removeEventListener("touchmove", handleTouchMove);
      document.removeEventListener("touchend", handleTouchEnd);
      document.removeEventListener("touchcancel", resetPull);
    };
  }, []);

  return (
    <div
      className={`mobile-pull-refresh${pullDistance > 0 ? " is-pulling" : ""}${isRefreshing ? " is-refreshing" : ""}`}
      style={{ "--pull-offset": `${pullDistance}px` }}
      role="status"
      aria-live="polite"
      aria-hidden={pullDistance === 0 && !isRefreshing}
      aria-label={isRefreshing ? "Refreshing page" : "Pull to refresh"}
    >
      <span className="mobile-pull-refresh-spinner" aria-hidden="true" />
    </div>
  );
}

/**
 * AppRoutes Component
 * 
 * This component sets up all the routes for the Cactus Cafe website.
 * It shows the navigation bar on all pages except login and routes users
 * to the appropriate page based on the URL.
 * 
 * Routes:
 * - / (home) -> HomePage
 * - /menu -> MenuPage
 * - /about -> AboutPage
 * - /login -> Login page (no navigation bar)
 */
function AppRoutesContent() {
  const location = useLocation();
  const {
    user,
    role,
    loading: authLoading,
    roleError,
  } = useAuth();
  const isAuthPage = ["/login", "/log%20in", "/register"].includes(
    location.pathname,
  );
  const emailVerificationExemptPaths = [
    "/",
    "/about",
    "/login",
    "/log%20in",
    "/register",
    "/terms",
    "/privacy",
    "/my-account",
  ];
  const isEmailVerificationExempt =
    emailVerificationExemptPaths.includes(location.pathname);
  const isCustomerDataRoute =
    ["/my-orders", "/my-reservations"].includes(location.pathname);
  const waitingForProfile =
    authLoading
    && !isEmailVerificationExempt
    && !isCustomerDataRoute;
  const mustVerifyEmail = !authLoading
    && Boolean(user)
    && !isEmailVerificationExempt
    && (
      (role === "customer" && user.emailOtpVerified !== true)
      || (!isCustomerDataRoute && !role && Boolean(roleError))
    );
  const hasAdminSidebar = [
    "/admin",
    "/admin/dashboard",
    "/admin/ordering-status",
    "/admin/delivery-settings",
    "/admin/menu",
    "/admin/orders",
    "/admin/reservations",
    "/admin/reviews",
    "/admin/monthly-records",
    "/admin/payments",
    "/admin/users",
  ].includes(location.pathname);
  const isRiderWorkspace = location.pathname === "/rider";

  useLayoutEffect(() => {
    window.scrollTo(0, 0);
    document.getElementById("App")?.classList.remove("is-logging-out");
  }, [location.pathname]);

  if (waitingForProfile) return null;

  if (role === "rider" && !isRiderWorkspace) {
    return <Navigate to="/rider" replace />;
  }

  if (user && role && role !== "rider" && isRiderWorkspace) {
    return <Navigate to={getWorkspaceHome(role)} replace />;
  }

  return (
    <>
      <MobilePullToRefresh />
      {!isAuthPage && !hasAdminSidebar && (
        role === "rider" ? <RiderNavbar /> : <Navigation />
      )}

      <div
        key={location.pathname}
        className="route-page-transition"
      >
        {mustVerifyEmail ? (
          <EmailVerificationRedirect
            user={user}
            returnTo={`${location.pathname}${location.search}${location.hash}`}
          />
        ) : (
      <Routes>
        <Route path="/" element={<HomeRoute />} />
        <Route path="/menu" element={<MenuPage />} />
        <Route path="/about" element={<AboutPage />} />
        <Route path="/login" element={<Login />} />
        <Route path="/log in" element={<Navigate to="/login" replace />} />
        <Route path="/register" element={<Register />} />
        <Route path="/terms" element={<Terms />} />
        <Route path="/privacy" element={<PrivacyPolicy />} />
        <Route
          path="/rider"
          element={
            <RiderRoute>
              <RiderDashboard key={user?.uid} />
            </RiderRoute>
          }
        />
        <Route path="/customer" element={<Navigate to="/menu" replace />} />
        <Route path="/checkout" element={<CheckoutPage />} />
        <Route path="/my-orders" element={<MyOrders />} />
        <Route path="/favorites" element={<Favorites />} />
        <Route path="/my-account" element={<MyAccount />} />
        <Route path="/reservations" element={<ReservationsPage />} />
        <Route path="/my-reservations" element={<MyReservations />} />
        <Route path="/my-reviews" element={<MyReviews />} />
        <Route
          path="/admin"
          element={<WorkspaceIndexRoute />}
        />
        <Route
          path="/admin/dashboard"
          element={<WorkspaceIndexRoute />}
        />
        <Route
          path="/admin/delivery-settings"
          element={<Navigate to="/admin/ordering-status" replace />}
        />
        <Route
          path="/admin/ordering-status"
          element={
            <WorkspaceRoute>
              <AdminOrderingStatus />
            </WorkspaceRoute>
          }
        />
        <Route
          path="/admin/orders"
          element={
            <WorkspaceRoute staffOnly>
              <AdminOrders />
            </WorkspaceRoute>
          }
        />
        <Route
          path="/admin/reservations"
          element={
            <WorkspaceRoute staffOnly>
              <AdminReservations />
            </WorkspaceRoute>
          }
        />
        <Route
          path="/admin/reviews"
          element={
            <WorkspaceRoute>
              <AdminReviews />
            </WorkspaceRoute>
          }
        />
        <Route
          path="/admin/monthly-records"
          element={
            <WorkspaceRoute>
              <AdminMonthlyRecords />
            </WorkspaceRoute>
          }
        />
        <Route
          path="/admin/menu"
          element={
            <WorkspaceRoute staffOnly>
              <AdminMenu />
            </WorkspaceRoute>
          }
        />
        <Route
          path="/admin/payments"
          element={
            <WorkspaceRoute staffOnly>
              <AdminPayments />
            </WorkspaceRoute>
          }
        />
        <Route
          path="/admin/users"
          element={
            <WorkspaceRoute>
              <AdminUsers />
            </WorkspaceRoute>
          }
        />
      </Routes>
        )}
        {!mustVerifyEmail && !isAuthPage && !hasAdminSidebar && !isRiderWorkspace && (
          <SiteFooter />
        )}
      </div>
    </>
  );
}

function AppRoutes() {
  return (
    <BrowserRouter>
      <AppRoutesContent />
    </BrowserRouter>
  );
}

export default AppRoutes;
