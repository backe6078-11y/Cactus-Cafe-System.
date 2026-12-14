import { useCallback, useEffect, useMemo, useState } from "react";
import {
  collection,
  doc,
  getDoc,
  getDocs,
} from "firebase/firestore";
import { onAuthStateChanged } from "firebase/auth";
import { NavLink, useNavigate } from "react-router-dom";

import AdminWorkspaceNavigation from "../components/AdminWorkspaceNavigation";
import AdminLoadingSkeleton from "../components/AdminLoadingSkeleton";
import { logout } from "../services/authService";
import { auth, db } from "../services/firebase";
import { getEffectiveRole, getWorkspaceRoleLabel } from "../utils/userRole";
import "../styles/AdminReviews.css";
import "../styles/AdminMonthlyRecords.css";
import "../styles/AdminSidebar.css";

const getOrderDate = (order) => {
  const value = order.createdAt;

  if (value?.toDate) {
    const date = value.toDate();
    return Number.isNaN(date.getTime()) ? null : date;
  }

  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value;
  }

  if (typeof value === "string" || typeof value === "number") {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? null : date;
  }

  return null;
};

const getMonthKey = (date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;

const getManilaDateKey = (date) => {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Manila",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const values = Object.fromEntries(
    parts
      .filter(({ type }) => type !== "literal")
      .map(({ type, value }) => [type, value]),
  );
  return `${values.year}-${values.month}-${values.day}`;
};

const getManilaMonthKey = (date) => getManilaDateKey(date).slice(0, 7);

const addDateKeyDays = (dateKey, days) => {
  const [year, month, day] = dateKey.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day + days));
  return date.toISOString().slice(0, 10);
};

const getWeekStartDateKey = (dateKey) => {
  const [year, month, day] = dateKey.split("-").map(Number);
  const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  return addDateKeyDays(dateKey, -((weekday + 6) % 7));
};

const formatDateKey = (dateKey, options) => {
  const [year, month, day] = dateKey.split("-").map(Number);
  return new Intl.DateTimeFormat("en-PH", {
    timeZone: "Asia/Manila",
    ...options,
  }).format(new Date(Date.UTC(year, month - 1, day, 12)));
};

const formatWeekRange = (startDateKey, endDateKey) => {
  const startMonth = startDateKey.slice(0, 7);
  const start = formatDateKey(startDateKey, { month: "short", day: "numeric" });
  const end = formatDateKey(
    endDateKey,
    startMonth === endDateKey.slice(0, 7)
      ? { day: "numeric" }
      : { month: "short", day: "numeric" },
  );
  return `${start}–${end}`;
};

const formatWeekPrintRange = (startDateKey, endDateKey) => {
  const startOptions = startDateKey.slice(0, 4) === endDateKey.slice(0, 4)
    ? { month: "short", day: "numeric" }
    : { month: "short", day: "numeric", year: "numeric" };
  const start = formatDateKey(startDateKey, startOptions);
  const end = formatDateKey(
    endDateKey,
    { month: "short", day: "numeric", year: "numeric" },
  );
  return `${start} – ${end} • Asia/Manila`;
};

const getOrderItems = (order) =>
  Array.isArray(order.items) ? order.items : [];

const getItemName = (item) =>
  item.name || item.itemName || item.title || "Menu item";

const getItemQuantity = (item) =>
  Math.max(0, Number(item.quantity) || 0);

const getItemRevenue = (item) => {
  const quantity = getItemQuantity(item);
  const subtotal = Number(item.subtotal);

  if (item.subtotal !== undefined && item.subtotal !== null && Number.isFinite(subtotal)) {
    return subtotal;
  }

  return (Number(item.price ?? item.unitPrice) || 0) * quantity;
};

const getOrderTotal = (order) => {
  const total = Number(order.totalPrice ?? order.total);

  if (Number.isFinite(total)) {
    return total;
  }

  return getOrderItems(order).reduce(
    (sum, item) => sum + getItemRevenue(item),
    0,
  );
};

const isValidOrder = (order) => {
  const status = String(order.status || "").trim().toLowerCase();
  return !["rejected", "cancelled", "canceled"].includes(status);
};

const formatCurrency = (amount) =>
  new Intl.NumberFormat("en-PH", {
    style: "currency",
    currency: "PHP",
  }).format(amount);

const formatOrderDate = (date) =>
  date
    ? date.toLocaleDateString("en-PH", { dateStyle: "medium" })
    : "Date unavailable";

const formatOrderType = (orderType) => {
  const type = String(orderType || "").trim().toLowerCase();

  if (type === "delivery") return "Delivery";
  if (type === "dine-in" || type === "dinein") return "Dine-in";
  if (type === "takeout" || type === "pickup") return "Takeout";
  return "Not specified";
};

const getMonthLabel = (monthKey) => {
  const [year, month] = monthKey.split("-").map(Number);
  return new Date(year, month - 1, 1).toLocaleDateString("en-PH", {
    month: "long",
    year: "numeric",
  });
};

const buildOrderReport = (orders) => {
  const itemSales = new Map();
  const fulfillment = {
    "Dine-in": 0,
    Takeout: 0,
    Delivery: 0,
  };
  let revenue = 0;

  orders.forEach((order) => {
    revenue += getOrderTotal(order);
    const orderType = formatOrderType(order.orderType);
    if (Object.hasOwn(fulfillment, orderType)) {
      fulfillment[orderType] += 1;
    }

    getOrderItems(order).forEach((item) => {
      const name = getItemName(item);
      const current = itemSales.get(name) || { quantity: 0, revenue: 0 };
      current.quantity += getItemQuantity(item);
      current.revenue += getItemRevenue(item);
      itemSales.set(name, current);
    });
  });

  const topItems = [...itemSales.entries()]
    .map(([name, values]) => ({ name, ...values }))
    .sort(
      (first, second) =>
        second.quantity - first.quantity || first.name.localeCompare(second.name),
    )
    .slice(0, 5);

  return {
    orderCount: orders.length,
    revenue,
    averageOrderValue: orders.length > 0 ? revenue / orders.length : 0,
    fulfillment,
    topItems,
  };
};

function AnimatedMetric({ value, currency = false, animationKey = 0 }) {
  const target = Number.isFinite(Number(value)) ? Number(value) : 0;
  const [displayValue, setDisplayValue] = useState(() => (
    currency ? 0 : target >= 1 ? 1 : 0
  ));

  useEffect(() => {
    const startValue = currency ? 0 : target >= 1 ? 1 : 0;
    const prefersReducedMotion = window.matchMedia
      && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (prefersReducedMotion || target === 0) {
      const animationFrame = window.requestAnimationFrame(() => {
        setDisplayValue(target);
      });
      return () => window.cancelAnimationFrame(animationFrame);
    }

    let animationFrame;
    let startTime;

    const animate = (timestamp) => {
      if (startTime === undefined) startTime = timestamp;
      const progress = Math.min((timestamp - startTime) / 600, 1);
      const easedProgress = 1 - ((1 - progress) ** 3);
      setDisplayValue(startValue + (target - startValue) * easedProgress);

      if (progress < 1) {
        animationFrame = window.requestAnimationFrame(animate);
      }
    };

    animationFrame = window.requestAnimationFrame(animate);
    return () => window.cancelAnimationFrame(animationFrame);
  }, [animationKey, currency, target]);

  const formattedScreenValue = currency
    ? formatCurrency(displayValue)
    : Math.round(displayValue).toLocaleString("en-PH");
  const formattedPrintValue = currency
    ? formatCurrency(target)
    : Math.round(target).toLocaleString("en-PH");

  return (
    <>
      <span className="monthly-records-animated-screen">
        {formattedScreenValue}
      </span>
      <span className="monthly-records-animated-print">
        {formattedPrintValue}
      </span>
    </>
  );
}

function RecordsTrendChart({ data, isWeekly, animationKey }) {
  const maxRevenue = Math.max(0, ...data.map(({ revenue }) => revenue));

  return (
    <article
      className={`monthly-records-panel monthly-records-trend ${
        isWeekly ? "is-weekly-trend" : ""
      }`}
    >
      <div className="monthly-records-panel-heading">
        <div>
          <p className="admin-reviews-eyebrow">
            {isWeekly ? "WEEKLY PERFORMANCE" : "MONTHLY PERFORMANCE"}
          </p>
          <h2>Daily Sales &amp; Orders Trend</h2>
        </div>
        <div className="monthly-records-chart-legend">
          <span><i aria-hidden="true" /> Revenue</span>
          <small>Hover a bar for orders and sales</small>
        </div>
      </div>
      <div className="monthly-records-chart-scroll">
        <div
          className={`monthly-records-chart-plot ${
            isWeekly ? "is-weekly" : "is-monthly"
          }`}
          key={animationKey}
          aria-label={`Daily sales and order trend for ${
            isWeekly ? "the selected week" : "the selected month"
          }`}
        >
          {data.map(({ label, orderCount, revenue }, index) => {
            const height = maxRevenue > 0
              ? Math.max((revenue / maxRevenue) * 100, revenue > 0 ? 4 : 0)
              : 0;
            return (
              <div
                className="monthly-records-chart-column"
                key={`${label}-${index}`}
                title={`${label}: ${orderCount} ${
                  orderCount === 1 ? "order" : "orders"
                } · ${formatCurrency(revenue)}`}
              >
                <span className="monthly-records-chart-count">
                  {orderCount}
                </span>
                <div className="monthly-records-chart-bar-track">
                  <span
                    className="monthly-records-chart-bar"
                    style={{ height: `${height}%` }}
                  />
                </div>
                <span className="monthly-records-chart-label">{label}</span>
              </div>
            );
          })}
        </div>
      </div>
    </article>
  );
}

function AdminMonthlyRecords() {
  const navigate = useNavigate();
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [mobileNavigationOpen, setMobileNavigationOpen] = useState(false);
  const [verifiedRole, setVerifiedRole] = useState(null);
  const [profileName, setProfileName] = useState("");
  const [error, setError] = useState("");
  const [selectedMonth, setSelectedMonth] = useState(() =>
    getMonthKey(new Date()),
  );
  const [recordView, setRecordView] = useState("monthly");
  const [printTimestamp, setPrintTimestamp] = useState(() => new Date());
  const [selectedWeekKey, setSelectedWeekKey] = useState(() =>
    getWeekStartDateKey(getManilaDateKey(new Date())),
  );
  const [metricAnimationKey, setMetricAnimationKey] = useState(0);

  const loadOrders = useCallback(async () => {
    try {
      setError("");
      const snapshot = await getDocs(collection(db, "orders"));
      setOrders(
        snapshot.docs.map((orderDoc) => ({
          id: orderDoc.id,
          ...orderDoc.data(),
        })),
      );
    } catch (loadError) {
      console.error("Error loading monthly order records:", loadError);
      setError("Unable to load monthly order records. Please try again.");
    }
  }, []);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (currentUser) => {
      setVerifiedRole(null);
      setProfileName("");
      if (!currentUser) {
        navigate("/login", { replace: true });
        return;
      }

      try {
        setLoading(true);
        const userSnapshot = await getDoc(doc(db, "users", currentUser.uid));

        if (!userSnapshot.exists()) {
          alert("User profile not found.");
          navigate("/login", { replace: true });
          return;
        }

        const userData = userSnapshot.data();
        const userRole = getEffectiveRole(userData);
        setVerifiedRole(userRole);
        const currentProfileName = [
          userData.fullName,
          userData.name,
          currentUser.displayName,
          currentUser.email,
        ].find((name) => typeof name === "string" && name.trim()) || "";
        setProfileName(currentProfileName.trim());

        if (userRole !== "admin") {
          alert("Access denied. Admin account required.");
          navigate(
            userRole === "staff" ? "/admin/orders" : "/menu",
            { replace: true },
          );
          return;
        }

        await loadOrders();
      } catch (accessError) {
        console.error("Error checking admin access:", accessError);
        setError("Unable to verify administrator access.");
      } finally {
        setLoading(false);
      }
    });

    return () => unsubscribe();
  }, [loadOrders, navigate]);

  const validOrders = useMemo(
    () => orders.filter(isValidOrder),
    [orders],
  );

  const monthOptions = useMemo(() => {
    const monthKeys = new Set([getMonthKey(new Date())]);

    validOrders.forEach((order) => {
      const date = getOrderDate(order);
      if (date) monthKeys.add(getMonthKey(date));
    });

    return [...monthKeys].sort((first, second) =>
      second.localeCompare(first),
    );
  }, [validOrders]);

  const weekOptions = useMemo(() => {
    const [year, month] = selectedMonth.split("-").map(Number);
    const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
    const weekStarts = new Set();

    for (let day = 1; day <= daysInMonth; day += 1) {
      const dateKey = `${selectedMonth}-${String(day).padStart(2, "0")}`;
      weekStarts.add(getWeekStartDateKey(dateKey));
    }

    return [...weekStarts]
      .sort()
      .map((startDateKey, index) => {
        const endDateKey = addDateKeyDays(startDateKey, 6);
        return {
          startDateKey,
          endDateKey,
          label: `Week ${index + 1} · ${formatWeekRange(startDateKey, endDateKey)}`,
        };
      });
  }, [selectedMonth]);

  const selectedOrders = useMemo(
    () =>
      validOrders
        .filter((order) => {
          const date = getOrderDate(order);
          return date && getMonthKey(date) === selectedMonth;
        })
        .sort((first, second) => getOrderDate(first) - getOrderDate(second)),
    [selectedMonth, validOrders],
  );

  const currentWeekStart = getWeekStartDateKey(getManilaDateKey(new Date()));
  const selectedWeek = weekOptions.find(
    ({ startDateKey }) => startDateKey === selectedWeekKey,
  ) || (
    selectedMonth === getManilaMonthKey(new Date())
      ? weekOptions.find(({ startDateKey }) =>
        startDateKey === currentWeekStart,
      )
      : null
  ) || weekOptions[0];
  const selectedWeekOrders = useMemo(() => {
    if (!selectedWeek) return [];
    return validOrders.filter((order) => {
      const date = getOrderDate(order);
      if (!date) return false;
      const dateKey = getManilaDateKey(date);
      return dateKey >= selectedWeek.startDateKey
        && dateKey <= selectedWeek.endDateKey;
    });
  }, [selectedWeek, validOrders]);
  const report = useMemo(() => buildOrderReport(selectedOrders), [selectedOrders]);
  const weeklyReport = useMemo(
    () => buildOrderReport(selectedWeekOrders),
    [selectedWeekOrders],
  );

  const monthlyDailyTrend = useMemo(() => {
    const [year, month] = selectedMonth.split("-").map(Number);
    const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
    const dailyValues = Array.from({ length: daysInMonth }, (_, index) => ({
      label: String(index + 1),
      orderCount: 0,
      revenue: 0,
    }));

    selectedOrders.forEach((order) => {
      const date = getOrderDate(order);
      if (!date) return;
      const dayIndex = date.getDate() - 1;
      if (!dailyValues[dayIndex]) return;
      dailyValues[dayIndex].orderCount += 1;
      dailyValues[dayIndex].revenue += getOrderTotal(order);
    });
    return dailyValues;
  }, [selectedMonth, selectedOrders]);

  const weeklyDailyTrend = useMemo(() => {
    if (!selectedWeek) return [];
    return Array.from({ length: 7 }, (_, index) => {
      const dateKey = addDateKeyDays(selectedWeek.startDateKey, index);
      const dayOrders = selectedWeekOrders.filter((order) => {
        const date = getOrderDate(order);
        return date && getManilaDateKey(date) === dateKey;
      });
      return {
        label: new Intl.DateTimeFormat("en-US", {
          timeZone: "Asia/Manila",
          weekday: "short",
        }).format(new Date(`${dateKey}T12:00:00.000Z`)),
        orderCount: dayOrders.length,
        revenue: dayOrders.reduce((sum, order) => sum + getOrderTotal(order), 0),
      };
    });
  }, [selectedWeek, selectedWeekOrders]);
  const handleRefresh = async () => {
    setRefreshing(true);
    setMetricAnimationKey((current) => current + 1);
    try {
      await loadOrders();
    } finally {
      setRefreshing(false);
    }
  };

  const handleMonthChange = (event) => {
    setSelectedMonth(event.target.value);
    setSelectedWeekKey("");
    setMetricAnimationKey((current) => current + 1);
  };

  const handleRecordViewChange = (view) => {
    if (view === recordView) {
      setMetricAnimationKey((current) => current + 1);
      return;
    }
    setRecordView(view);
    setMetricAnimationKey((current) => current + 1);
  };

  const handleWeekChange = (event) => {
    setSelectedWeekKey(event.target.value);
    setMetricAnimationKey((current) => current + 1);
  };

  const handlePrint = () => {
    setPrintTimestamp(new Date());
    window.requestAnimationFrame(() => window.print());
  };

  const handleLogout = async () => {
    if (loggingOut) return;

    try {
      setLoggingOut(true);
      await logout();
      navigate("/login");
    } catch (logoutError) {
      console.error("Logout error:", logoutError);
      setError("Unable to log out. Please try again.");
      setLoggingOut(false);
    }
  };

  const monthLabel = getMonthLabel(selectedMonth);
  const profileRoleLabel = getWorkspaceRoleLabel(verifiedRole)
    || (loading ? "Verifying..." : "Role unavailable");
  const displayProfileName = profileName
    || auth.currentUser?.displayName
    || auth.currentUser?.email
    || "";
  const weeklyPrintRange = selectedWeek
    ? formatWeekPrintRange(
      selectedWeek.startDateKey,
      selectedWeek.endDateKey,
    )
    : "Week unavailable • Asia/Manila";
  const formattedPrintTimestamp = printTimestamp.toLocaleString("en-PH", {
    timeZone: "Asia/Manila",
    dateStyle: "medium",
    timeStyle: "short",
  });

  return (
    <main
      className={`admin-reviews-page admin-monthly-records-page ${
        recordView === "weekly" ? "is-weekly-view" : ""
      }`}
    >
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
        aria-label={`${getWorkspaceRoleLabel(verifiedRole) || "Café Owner"} navigation`}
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
            <small>
              {(getWorkspaceRoleLabel(verifiedRole) || "Café Owner").toUpperCase()} WORKSPACE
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
            <p>Every great visit starts with a warm welcome.</p>
          </div>
          <button
            type="button"
            className="admin-reviews-logout"
            onClick={handleLogout}
            disabled={loggingOut}
          >
            <span className="admin-reviews-nav-icon" aria-hidden="true">
              ↪
            </span>
            <span>{loggingOut ? "Signing out..." : "Log out"}</span>
          </button>
        </div>
      </aside>

      <div className="admin-reviews-main">
        <div className="admin-reviews-container monthly-records-container">
          <header className="admin-reviews-header monthly-records-screen-header">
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
              <p className="admin-reviews-eyebrow">SALES REPORTING</p>
              <h1>Monthly &amp; Weekly Records</h1>
              <p>Explore order activity and sales across reporting periods.</p>
            </div>
            <div className="admin-reviews-profile">
              <span className="admin-reviews-profile-avatar" aria-hidden="true">
                {displayProfileName.slice(0, 1).toUpperCase()}
              </span>
              <span className="admin-reviews-profile-copy">
                <strong>{displayProfileName}</strong>
                <small>{profileRoleLabel}</small>
              </span>
            </div>
          </header>

          {loading ? (
            <AdminLoadingSkeleton label="Loading monthly records" stats={4} rows={6} />
          ) : (
            <>
          <header className="monthly-records-print-header monthly-print-header">
            <p>CACTUS CAFÉ</p>
            <h1>Monthly Sales Report</h1>
            <div>
              <strong>{monthLabel}</strong>
              <span>
                Date Printed:{" "}
                {formattedPrintTimestamp}
              </span>
              <span>
                Prepared by: {displayProfileName} ({profileRoleLabel})
              </span>
            </div>
          </header>

          <header className="monthly-records-print-header weekly-print-header">
            <p>CACTUS CAFÉ</p>
            <h1>Weekly Sales &amp; Operations Report</h1>
            <div>
              <strong>{weeklyPrintRange}</strong>
              <span>Generated: {formattedPrintTimestamp}</span>
              <span>
                Prepared by: {displayProfileName} ({profileRoleLabel})
              </span>
            </div>
          </header>

          <section className="monthly-records-toolbar monthly-screen-controls">
            <div>
              <p className="admin-reviews-eyebrow">
                {recordView === "weekly" ? "WEEKLY REPORT" : "MONTHLY REPORT"}
              </p>
              <h2>
                {recordView === "weekly"
                  ? selectedWeek?.label || "Select a week"
                  : monthLabel}
              </h2>
            </div>
            <div className="monthly-records-actions">
              <label className="monthly-records-month-filter">
                <span>Month &amp; Year</span>
                <select
                  aria-label="Select report month and year"
                  value={selectedMonth}
                  onChange={handleMonthChange}
                >
                  {monthOptions.map((month) => (
                    <option key={month} value={month}>
                      {getMonthLabel(month)}
                    </option>
                  ))}
                </select>
              </label>
              <div
                className="monthly-records-view-switch"
                role="tablist"
                aria-label="Report period"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={recordView === "monthly"}
                  className={recordView === "monthly" ? "is-active" : ""}
                  onClick={() => handleRecordViewChange("monthly")}
                >
                  Monthly
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={recordView === "weekly"}
                  className={recordView === "weekly" ? "is-active" : ""}
                  onClick={() => handleRecordViewChange("weekly")}
                >
                  Weekly
                </button>
              </div>
              {recordView === "weekly" && (
                <label className="monthly-records-week-filter">
                  <span>Week</span>
                  <select
                    aria-label="Select report week"
                    value={selectedWeek?.startDateKey || ""}
                    onChange={handleWeekChange}
                  >
                    {weekOptions.map((week) => (
                      <option
                        key={week.startDateKey}
                        value={week.startDateKey}
                      >
                        {week.label}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <button
                type="button"
                className="monthly-records-refresh-button"
                onClick={handleRefresh}
                disabled={refreshing}
              >
                <svg
                  viewBox="0 0 20 20"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className={refreshing ? "is-refreshing" : ""}
                  aria-hidden="true"
                >
                  <path d="M16.5 8A6.7 6.7 0 0 0 4.7 5.4L3.5 7" />
                  <path d="M3.5 3.5V7h3.5M3.5 12a6.7 6.7 0 0 0 11.8 2.6l1.2-1.6" />
                  <path d="M16.5 16.5V13H13" />
                </svg>
                {refreshing ? "Refreshing..." : "Refresh"}
              </button>
              <button
                type="button"
                className="monthly-records-print-button"
                onClick={handlePrint}
              >
                Print / Save PDF
              </button>
            </div>
          </section>

          {error && (
            <div className="monthly-records-error" role="alert">
              <span>{error}</span>
              <button type="button" onClick={loadOrders}>
                Try again
              </button>
            </div>
          )}

          <section
            className="monthly-records-summary"
            aria-label="Monthly summary"
          >
            <article className="monthly-records-card">
              <span className="monthly-records-card-icon">▤</span>
              <div>
                <p>Total Monthly Orders</p>
                <strong>
                  <AnimatedMetric
                    value={report.orderCount}
                    animationKey={metricAnimationKey}
                  />
                </strong>
              </div>
            </article>
            <article className="monthly-records-card">
              <span className="monthly-records-card-icon revenue">₱</span>
              <div>
                <p>Monthly Revenue</p>
                <strong>
                  <AnimatedMetric
                    value={report.revenue}
                    currency
                    animationKey={metricAnimationKey}
                  />
                </strong>
              </div>
            </article>
            <article className="monthly-records-card">
              <span className="monthly-records-card-icon average">↗</span>
              <div>
                <p>Average Order Value</p>
                <strong>
                  <AnimatedMetric
                    value={report.averageOrderValue}
                    currency
                    animationKey={metricAnimationKey}
                  />
                </strong>
              </div>
            </article>
            <article className="monthly-records-card">
              <span className="monthly-records-card-icon popular">☆</span>
              <div>
                <p>Most Ordered Item</p>
                <strong className="monthly-records-most-popular">
                  {report.topItems[0]
                    ? (
                      <>
                        {report.topItems[0].name} (
                        <AnimatedMetric
                          value={report.topItems[0].quantity}
                          animationKey={metricAnimationKey}
                        />{" "}
                        sold)
                      </>
                    )
                    : "No items sold"}
                </strong>
              </div>
            </article>
          </section>

          <RecordsTrendChart
            data={monthlyDailyTrend}
            isWeekly={false}
            animationKey={metricAnimationKey}
          />

          {recordView === "weekly" && (
            <>
              <section
                className="monthly-records-summary weekly-records-summary"
                aria-label="Weekly summary"
              >
                <article className="monthly-records-card">
                  <span className="monthly-records-card-icon">▤</span>
                  <div>
                    <p>Total Weekly Orders</p>
                    <strong>
                      <AnimatedMetric
                        value={weeklyReport.orderCount}
                        animationKey={metricAnimationKey}
                      />
                    </strong>
                  </div>
                </article>
                <article className="monthly-records-card">
                  <span className="monthly-records-card-icon revenue">₱</span>
                  <div>
                    <p>Weekly Revenue</p>
                    <strong>
                      <AnimatedMetric
                        value={weeklyReport.revenue}
                        currency
                        animationKey={metricAnimationKey}
                      />
                    </strong>
                  </div>
                </article>
                <article className="monthly-records-card">
                  <span className="monthly-records-card-icon average">↗</span>
                  <div>
                    <p>Weekly Average Order Value</p>
                    <strong>
                      <AnimatedMetric
                        value={weeklyReport.averageOrderValue}
                        currency
                        animationKey={metricAnimationKey}
                      />
                    </strong>
                  </div>
                </article>
                <article className="monthly-records-card">
                  <span className="monthly-records-card-icon popular">☆</span>
                  <div>
                    <p>Most Ordered Item</p>
                    <strong className="monthly-records-most-popular">
                      {weeklyReport.topItems[0]
                        ? (
                          <>
                            {weeklyReport.topItems[0].name} (
                            <AnimatedMetric
                              value={weeklyReport.topItems[0].quantity}
                              animationKey={metricAnimationKey}
                            />{" "}
                            sold)
                          </>
                        )
                        : "No items sold"}
                    </strong>
                  </div>
                </article>
              </section>

              <RecordsTrendChart
                data={weeklyDailyTrend}
                isWeekly
                animationKey={metricAnimationKey}
              />

              <section className="monthly-records-panel weekly-daily-print-table">
                <div className="monthly-records-panel-heading">
                  <div>
                    <p className="admin-reviews-eyebrow">7-DAY BREAKDOWN</p>
                    <h2>Daily Orders &amp; Revenue</h2>
                  </div>
                </div>
                <table className="monthly-records-table">
                  <thead>
                    <tr>
                      <th>Day</th>
                      <th>Orders</th>
                      <th>Revenue</th>
                    </tr>
                  </thead>
                  <tbody>
                    {weeklyDailyTrend.map((day) => (
                      <tr key={day.label}>
                        <td>{day.label}</td>
                        <td>{day.orderCount}</td>
                        <td>{formatCurrency(day.revenue)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </section>

              <section className="monthly-records-insights weekly-records-insights">
                <article className="monthly-records-panel">
                  <div className="monthly-records-panel-heading">
                    <div>
                      <p className="admin-reviews-eyebrow">WEEKLY ITEM PERFORMANCE</p>
                      <h2>Top 5 Most Ordered Items</h2>
                    </div>
                  </div>
                  {weeklyReport.topItems.length > 0 ? (
                    <div className="monthly-records-table-wrap">
                      <table className="monthly-records-table compact-table">
                        <thead>
                          <tr>
                            <th>Item Name</th>
                            <th>Quantity Sold</th>
                            <th>Item Revenue</th>
                          </tr>
                        </thead>
                        <tbody>
                          {weeklyReport.topItems.map((item) => (
                            <tr key={item.name}>
                              <td>{item.name}</td>
                              <td>
                                <AnimatedMetric
                                  value={item.quantity}
                                  animationKey={metricAnimationKey}
                                />
                              </td>
                              <td>
                                <AnimatedMetric
                                  value={item.revenue}
                                  currency
                                  animationKey={metricAnimationKey}
                                />
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <p className="monthly-records-empty">
                      No item sales for this week.
                    </p>
                  )}
                </article>

                <article className="monthly-records-panel monthly-records-fulfillment">
                  <div className="monthly-records-panel-heading">
                    <div>
                      <p className="admin-reviews-eyebrow">WEEKLY ORDER MIX</p>
                      <h2>Weekly Fulfillment Breakdown</h2>
                    </div>
                  </div>
                  {Object.entries(weeklyReport.fulfillment).map(([label, count]) => {
                    const percentage = weeklyReport.orderCount > 0
                      ? (count / weeklyReport.orderCount) * 100
                      : 0;
                    return (
                      <div className="monthly-records-fulfillment-row" key={label}>
                        <span>{label}</span>
                        <span className="monthly-records-fulfillment-value">
                          <span className="monthly-records-fulfillment-track">
                            <span style={{ width: `${percentage}%` }} />
                          </span>
                          <strong>
                            <AnimatedMetric
                              value={count}
                              animationKey={metricAnimationKey}
                            />
                          </strong>
                        </span>
                      </div>
                    );
                  })}
                </article>
              </section>
            </>
          )}

          <section className="monthly-records-insights">
            <article className="monthly-records-panel">
              <div className="monthly-records-panel-heading">
                <div>
                  <p className="admin-reviews-eyebrow">ITEM PERFORMANCE</p>
                  <h2>Top 5 Most Ordered Items</h2>
                </div>
              </div>
              {report.topItems.length > 0 ? (
                <div className="monthly-records-table-wrap">
                  <table className="monthly-records-table compact-table">
                    <thead>
                      <tr>
                        <th>Item Name</th>
                        <th>Quantity Sold</th>
                        <th>Item Revenue</th>
                      </tr>
                    </thead>
                    <tbody>
                      {report.topItems.map((item) => (
                        <tr key={item.name}>
                          <td>{item.name}</td>
                          <td>
                            <AnimatedMetric
                              value={item.quantity}
                              animationKey={metricAnimationKey}
                            />
                          </td>
                          <td>
                            <AnimatedMetric
                              value={item.revenue}
                              currency
                              animationKey={metricAnimationKey}
                            />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="monthly-records-empty">No item sales for this month.</p>
              )}
            </article>

            <article className="monthly-records-panel monthly-records-fulfillment">
              <div className="monthly-records-panel-heading">
                <div>
                  <p className="admin-reviews-eyebrow">ORDER MIX</p>
                  <h2>Fulfillment Breakdown</h2>
                </div>
              </div>
              {Object.entries(report.fulfillment).map(([label, count]) => (
                <div className="monthly-records-fulfillment-row" key={label}>
                  <span>{label}</span>
                  <span className="monthly-records-fulfillment-value">
                    <span className="monthly-records-fulfillment-track">
                      <span
                        style={{
                          width: `${
                            report.orderCount > 0
                              ? (count / report.orderCount) * 100
                              : 0
                          }%`,
                        }}
                      />
                    </span>
                    <strong>
                      <AnimatedMetric
                        value={count}
                        animationKey={metricAnimationKey}
                      />
                    </strong>
                  </span>
                </div>
              ))}
            </article>
          </section>

          <section className="monthly-records-ledger">
            <div className="monthly-records-panel-heading ledger-heading">
              <div>
                <p className="admin-reviews-eyebrow">ORDER LEDGER</p>
                <h2>Monthly Orders</h2>
              </div>
              <span>{selectedOrders.length} orders</span>
            </div>
            <div className="monthly-records-table-wrap">
              <table className="monthly-records-table ledger-table">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Order ID</th>
                    <th>Customer</th>
                    <th>Fulfillment</th>
                    <th>Items</th>
                    <th>Total (₱)</th>
                  </tr>
                </thead>
                <tbody>
                  {selectedOrders.map((order) => {
                    const orderDate = getOrderDate(order);
                    return (
                      <tr key={order.id}>
                        <td>{formatOrderDate(orderDate)}</td>
                        <td>{order.orderId || order.id}</td>
                        <td>{order.customerName || "Customer"}</td>
                        <td>{formatOrderType(order.orderType)}</td>
                        <td>
                          {getOrderItems(order).length > 0
                            ? getOrderItems(order)
                                .map(
                                  (item) =>
                                    `${getItemName(item)} × ${getItemQuantity(item)}`,
                                )
                                .join(", ")
                            : "No item details"}
                        </td>
                        <td>{formatCurrency(getOrderTotal(order))}</td>
                      </tr>
                    );
                  })}
                  {selectedOrders.length === 0 && (
                    <tr>
                      <td colSpan="6" className="monthly-records-empty-row">
                        No valid orders for {monthLabel}.
                      </td>
                    </tr>
                  )}
                </tbody>
                <tfoot>
                  <tr>
                    <th colSpan="5">Total Revenue</th>
                    <th>{formatCurrency(report.revenue)}</th>
                  </tr>
                </tfoot>
              </table>
            </div>
            <div className="monthly-records-signature">
              <span>Prepared by</span>
              <span className="monthly-records-signature-line" />
              <small>Authorized signature</small>
            </div>
          </section>
            </>
          )}
        </div>
      </div>
    </main>
  );
}

export default AdminMonthlyRecords;
