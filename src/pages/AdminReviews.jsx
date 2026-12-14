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
  serverTimestamp,
  writeBatch,
} from "firebase/firestore";
import { onAuthStateChanged } from "firebase/auth";
import { NavLink, useNavigate } from "react-router-dom";

import AdminWorkspaceNavigation from "../components/AdminWorkspaceNavigation";
import AdminLoadingSkeleton from "../components/AdminLoadingSkeleton";
import { useAuth } from "../context/Authcontext";
import { logout } from "../services/authService";
import { auth, db } from "../services/firebase";
import { getEffectiveRole, getWorkspaceRoleLabel } from "../utils/userRole";
import { maskCustomerName } from "../utils/maskCustomerName";
import { toPublicReview } from "../utils/publicReview";
import "../styles/AdminReviews.css";
import "../styles/AdminSidebar.css";

const REVIEW_RESTORE_BATCH_SIZE = 250;

const formatDate = (timestamp) => {
  if (!timestamp?.toDate) {
    return "Date unavailable";
  }

  return timestamp.toDate().toLocaleString("en-PH", {
    dateStyle: "medium",
    timeStyle: "short",
  });
};

const getRating = (review) =>
  Number(review.rating ?? review.stars ?? 0);

const getComment = (review) =>
  review.comment ||
  review.review ||
  review.message ||
  "No comment provided.";

const ReviewStatIcon = ({ name }) => {
  const icons = {
    total: (
      <>
        <path d="M7 4h10a2 2 0 0 1 2 2v13H5V6a2 2 0 0 1 2-2Z" />
        <path d="M9 8h6M9 12h6M9 16h3" />
      </>
    ),
    rating: (
      <path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2-5.6-3-5.6 3 1.1-6.2L3 9.6l6.2-.9L12 3Z" />
    ),
  };

  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      focusable="false"
      aria-hidden="true"
    >
      {icons[name]}
    </svg>
  );
};

function ReviewCustomerAvatar({ photoURL, customerName }) {
  const [failedImageUrl, setFailedImageUrl] = useState("");
  const imageUrl = typeof photoURL === "string" ? photoURL.trim() : "";
  const initial = Array.from(customerName || "")[0] || "";

  return (
    <div className="customer-avatar" aria-hidden="true">
      {imageUrl && failedImageUrl !== imageUrl ? (
        <img
          src={imageUrl}
          alt=""
          referrerPolicy="no-referrer"
          onError={() => setFailedImageUrl(imageUrl)}
        />
      ) : initial ? (
        <span>{initial.toUpperCase()}</span>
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
    </div>
  );
}

function AdminReviews() {
  const navigate = useNavigate();
  const { user: authUser } = useAuth();
  const profileName = authUser?.displayName
    || authUser?.email
    || auth.currentUser?.displayName
    || auth.currentUser?.email
    || "";

  const [reviews, setReviews] = useState([]);
  const [loading, setLoading] = useState(true);
  const [userRole, setUserRole] = useState(null);
  const [mobileNavigationOpen, setMobileNavigationOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshPulseActive, setRefreshPulseActive] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [updatingReviewIds, setUpdatingReviewIds] = useState(() => new Set());
  const [reviewUpdateErrors, setReviewUpdateErrors] = useState({});

  const [searchTerm, setSearchTerm] = useState("");
  const refreshPulseTimeoutRef = useRef(null);

  useEffect(() => () => {
    window.clearTimeout(refreshPulseTimeoutRef.current);
  }, []);

  const loadReviews = useCallback(async () => {
    try {
      setError("");
      setNotice("");

      const currentUser = auth.currentUser;
      if (!currentUser) {
        throw new Error("An administrator session is required.");
      }

      const [snapshot, publicSnapshot] = await Promise.all([
        getDocs(collection(db, "reviews")),
        getDocs(collection(db, "publicReviews")),
      ]);

      const reviewList = snapshot.docs
        .map((reviewDoc) => ({
          id: reviewDoc.id,
          ...reviewDoc.data(),
        }))
        .sort((firstReview, secondReview) => {
          const firstDate = firstReview.createdAt?.toDate
            ? firstReview.createdAt.toDate()
            : new Date(0);

          const secondDate = secondReview.createdAt?.toDate
            ? secondReview.createdAt.toDate()
            : new Date(0);

          return secondDate - firstDate;
        });

      const publicReviewsById = new Map(
        publicSnapshot.docs.map((reviewDoc) => [
          reviewDoc.id,
          reviewDoc.data(),
        ]),
      );
      const reviewsToRestore = reviewList.flatMap((review) => {
        const existingPublicReview = publicReviewsById.get(review.id);
        const isHidden =
          review.isHidden === true || existingPublicReview?.isHidden === true;
        if (isHidden || existingPublicReview) return [];

        const publicReview = toPublicReview(review);
        if (!publicReview) return [];

        return [{ review, publicReview }];
      });

      for (
        let start = 0;
        start < reviewsToRestore.length;
        start += REVIEW_RESTORE_BATCH_SIZE
      ) {
        const batch = writeBatch(db);
        const reviewBatch = reviewsToRestore.slice(
          start,
          start + REVIEW_RESTORE_BATCH_SIZE,
        );

        for (const { review, publicReview } of reviewBatch) {
          batch.set(doc(db, "publicReviews", review.id), publicReview);
        }

        await batch.commit();
      }

      const restoredPublicIds = new Set(
        reviewsToRestore.map(({ review }) => review.id),
      );
      setReviews(reviewList.map((review) => {
        const publicReview = publicReviewsById.get(review.id);
        return {
          ...review,
          isHidden:
            review.isHidden === true || publicReview?.isHidden === true,
          isPublic: publicReviewsById.has(review.id)
            || restoredPublicIds.has(review.id),
        };
      }));
      if (reviewsToRestore.length > 0) {
        setNotice(
          `${reviewsToRestore.length} missing public ${
            reviewsToRestore.length === 1 ? "review was" : "reviews were"
          } restored.`,
        );
      }
      return reviewsToRestore.length;
    } catch (loadError) {
      console.error("Error loading reviews:", loadError);
      setError("Unable to load reviews. Please try again.");
      return null;
    }
  }, []);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(
      auth,
      async (currentUser) => {
        setUserRole(null);
        setLoading(true);
        if (!currentUser) {
          navigate("/login", { replace: true });
          return;
        }

        try {
          setLoading(true);

          const userSnapshot = await getDoc(
            doc(db, "users", currentUser.uid)
          );

          if (!userSnapshot.exists()) {
            alert("User profile not found.");
            navigate("/login", { replace: true });
            return;
          }

          const userData = userSnapshot.data();

          const userRole = getEffectiveRole(userData);
          setUserRole(userRole);

          if (userRole !== "admin") {
            alert("Access denied. Admin account required.");
            navigate(
              userRole === "staff" ? "/admin/orders" : "/menu",
              { replace: true },
            );
            return;
          }

          await loadReviews();
        } catch (accessError) {
          console.error(
            "Error checking admin access:",
            accessError
          );

          setError(
            "Unable to verify administrator access."
          );
        } finally {
          setLoading(false);
        }
      }
    );

    return () => unsubscribe();
  }, [loadReviews, navigate]);

  const filteredReviews = useMemo(() => {
    const normalizedSearch = searchTerm.toLowerCase().trim();

    return reviews.filter((review) => {
      const customerName =
        review.customerName ||
        review.name ||
        "Anonymous Customer";

      const customerEmail =
        review.customerEmail ||
        review.email ||
        "No email";

      const searchableText = `
        ${customerName}
        ${customerEmail}
        ${getComment(review)}
        ${review.id}
      `.toLowerCase();

      const matchesSearch =
        normalizedSearch === "" ||
        searchableText.includes(normalizedSearch);

      return matchesSearch;
    });
  }, [reviews, searchTerm]);

  const statistics = useMemo(() => {
    const visibleReviews = reviews.filter((review) => review.isHidden !== true);
    const totalRating = visibleReviews.reduce(
      (sum, review) => sum + getRating(review),
      0
    );

    return {
      total: reviews.length,
      average:
        visibleReviews.length > 0
          ? (totalRating / visibleReviews.length).toFixed(1)
          : "0.0",
    };
  }, [reviews]);

  const handleRefresh = async () => {
    try {
      setRefreshing(true);
      setRefreshPulseActive(true);
      window.clearTimeout(refreshPulseTimeoutRef.current);
      refreshPulseTimeoutRef.current = window.setTimeout(() => {
        setRefreshPulseActive(false);
        refreshPulseTimeoutRef.current = null;
      }, 550);
      setNotice("");
      const restoredCount = await loadReviews();
      if (restoredCount !== null && restoredCount === 0) {
        setNotice("Reviews refreshed.");
      }
    } finally {
      setRefreshing(false);
    }
  };

  const handleToggleReviewVisibility = async (review) => {
    const isHidden = review.isHidden === true;
    const nextIsHidden = !isHidden;
    const publicReview = review.isPublic ? null : toPublicReview(review);

    if (!nextIsHidden && !review.isPublic && !publicReview) {
      setReviewUpdateErrors((currentErrors) => ({
        ...currentErrors,
        [review.id]: "This review cannot be shown publicly because its content is incomplete or invalid.",
      }));
      return;
    }

    setUpdatingReviewIds((currentIds) => new Set(currentIds).add(review.id));
    setReviewUpdateErrors((currentErrors) => {
      const nextErrors = { ...currentErrors };
      delete nextErrors[review.id];
      return nextErrors;
    });

    try {
      const batch = writeBatch(db);
      const updatedAt = serverTimestamp();
      const visibilityUpdate = {
        isHidden: nextIsHidden,
        updatedAt,
      };

      batch.update(doc(db, "reviews", review.id), visibilityUpdate);
      if (review.isPublic) {
        batch.update(
          doc(db, "publicReviews", review.id),
          visibilityUpdate,
        );
      } else if (!nextIsHidden) {
        batch.set(doc(db, "publicReviews", review.id), publicReview);
      }

      await batch.commit();
      setReviews((currentReviews) => currentReviews.map((currentReview) =>
        currentReview.id === review.id
          ? {
              ...currentReview,
              isHidden: nextIsHidden,
              isPublic: currentReview.isPublic || !nextIsHidden,
            }
          : currentReview
      ));
    } catch (updateError) {
      console.error("Unable to update review visibility:", updateError);
      setReviewUpdateErrors((currentErrors) => ({
        ...currentErrors,
        [review.id]: "Could not update this review's visibility. Please try again.",
      }));
    } finally {
      setUpdatingReviewIds((currentIds) => {
        const nextIds = new Set(currentIds);
        nextIds.delete(review.id);
        return nextIds;
      });
    }
  };

  const profileRoleLabel = getWorkspaceRoleLabel(userRole)
    || (loading ? "Verifying..." : "Role unavailable");

  const handleLogout = async () => {
    if (loggingOut) return;

    try {
      setLoggingOut(true);
      await logout();
      navigate("/login");
    } catch (logoutError) {
      console.error("Logout error:", logoutError);
      setNotice("Unable to log out. Please try again.");
      setLoggingOut(false);
    }
  };

  return (
    <main className="admin-reviews-page reviews-management-page">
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
        aria-label={`${getWorkspaceRoleLabel(userRole) || "Café Owner"} navigation`}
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
              {(getWorkspaceRoleLabel(userRole) || "Café Owner").toUpperCase()} WORKSPACE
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
              <p className="admin-reviews-eyebrow">
                REVIEW MANAGEMENT
              </p>
              <h1>Manage Reviews</h1>
              <p>
                Review customer feedback, ratings, and publication status in
                one place.
              </p>
            </div>

            <div className="admin-reviews-header-actions">
              <button
                type="button"
                className="admin-refresh-button"
                aria-label={refreshing ? "Refreshing reviews" : "Refresh reviews"}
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
                  className={refreshPulseActive ? "is-refreshing" : ""}
                  aria-hidden="true"
                >
                  <path d="M16.5 8A6.7 6.7 0 0 0 4.7 5.4L3.5 7" />
                  <path d="M3.5 3.5V7h3.5M3.5 12a6.7 6.7 0 0 0 11.8 2.6l1.2-1.6" />
                  <path d="M16.5 16.5V13H13" />
                </svg>
                {refreshing ? "Refreshing..." : "Refresh"}
              </button>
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
                <small>{profileRoleLabel}</small>
              </span>
            </div>
          </header>

          {loading ? (
            <AdminLoadingSkeleton label="Loading reviews" stats={2} rows={5} />
          ) : (
            <>
          <section className="reviews-overview">
            <div className="overview-stat">
              <span className="overview-stat-icon total-reviews-icon">
                <ReviewStatIcon name="total" />
              </span>
              <span className="overview-stat-copy">
                <span>Total Reviews</span>
                <strong>{statistics.total}</strong>
              </span>
            </div>

            <div className="overview-stat">
              <span className="overview-stat-icon average-reviews-icon">
                <ReviewStatIcon name="rating" />
              </span>
              <span className="overview-stat-copy">
                <span>Average Rating</span>
                <strong>
                  {statistics.average}
                  <small>/5</small>
                </strong>
              </span>
            </div>
          </section>

          {notice && (
            <div className="admin-reviews-notice" role="status">
              <span>✓</span>
              {notice}
            </div>
          )}

          {error && (
            <div className="admin-reviews-error" role="alert">
              <span>!</span>
              <p>{error}</p>

              <button
                type="button"
                className="admin-reviews-retry-button"
                onClick={loadReviews}
              >
                Try again
              </button>
            </div>
          )}

          <section className="reviews-toolbar">
            <div>
              <p className="admin-reviews-eyebrow">FEEDBACK QUEUE</p>
              <h2>Customer review history</h2>
            </div>

            <div className="reviews-toolbar-actions">
              <label className="reviews-search">
                <span aria-hidden="true">⌕</span>
                <input
                  type="search"
                  placeholder="Search customer or review"
                  value={searchTerm}
                  onChange={(event) => setSearchTerm(event.target.value)}
                />
              </label>

            </div>
          </section>

          {!error && reviews.length === 0 && (
            <section className="admin-reviews-empty">
              <div className="empty-icon">☆</div>
              <p className="admin-reviews-eyebrow">FEEDBACK QUEUE</p>
              <h2>No reviews yet</h2>
              <p>
                Customer feedback will appear here after customers submit a
                review.
              </p>
            </section>
          )}

          {!error &&
            reviews.length > 0 &&
            filteredReviews.length === 0 && (
              <section className="admin-reviews-empty compact-empty">
                <div className="empty-icon">⌕</div>
                <h2>No matching reviews</h2>
                <p>
                  Try another search term.
                </p>
              </section>
            )}

          {!error && filteredReviews.length > 0 && (
            <section className="admin-reviews-list">
              <div className="reviews-list-heading">
                <div>
                  <p className="admin-reviews-eyebrow">CUSTOMER ACTIVITY</p>
                  <h2>
                    {filteredReviews.length}{" "}
                    {filteredReviews.length === 1 ? "review" : "reviews"} shown
                  </h2>
                </div>
              </div>

              {filteredReviews.map((review) => {
                const rating = Math.min(
                  Math.max(Math.round(getRating(review)), 0),
                  5
                );

                const customerName = maskCustomerName(
                  review.customerName || review.name,
                  review.customerEmail || review.email
                );

                const customerEmail =
                  review.customerEmail ||
                  review.email ||
                  "No email";

                const isHidden = review.isHidden === true;
                const isPubliclyVisible = review.isPublic && !isHidden;

                return (
                  <article
                    className={`admin-review-card${isHidden ? " is-hidden" : ""}`}
                    key={review.id}
                  >
                    <div className="admin-review-card-header">
                      <div className="customer-profile">
                        <ReviewCustomerAvatar
                          photoURL={review.photoURL}
                          customerName={customerName}
                        />

                        <div className="customer-profile-copy">
                          <span className="review-label">CUSTOMER</span>
                          <h3>{customerName}</h3>
                          <p>{customerEmail}</p>
                        </div>
                      </div>

                      <div className="review-card-summary">
                        <span className={`review-visibility-pill ${
                          isHidden ? "is-hidden" : isPubliclyVisible ? "is-visible" : "is-unpublished"
                        }`}>
                          <span className="status-dot" />
                          {isHidden
                            ? "Hidden from customers"
                            : isPubliclyVisible
                              ? "Shown publicly"
                              : "Not currently public"}
                        </span>
                        <div className="review-rating">
                          <div className="rating-stars" aria-label={`${rating} out of 5 stars`}>
                            <span className="filled-stars">
                              {"★".repeat(rating)}
                            </span>
                            <span className="empty-stars">
                              {"★".repeat(5 - rating)}
                            </span>
                          </div>
                          <strong>{rating}/5 rating</strong>
                        </div>
                      </div>
                    </div>

                    <div className="review-feedback">
                      <span className="review-label">CUSTOMER FEEDBACK</span>
                      <p>“{getComment(review)}”</p>
                    </div>

                    <div className="admin-review-footer">
                      <span>
                        <span className="review-label">SUBMITTED</span>
                        <strong>{formatDate(review.createdAt)}</strong>
                      </span>
                      <span>
                        <span className="review-label">REVIEW ID</span>
                        <strong>#{review.id.slice(0, 8).toUpperCase()}</strong>
                      </span>
                    </div>
                    <div className="admin-review-moderation">
                      <button
                        type="button"
                        className="admin-review-visibility-button"
                        disabled={updatingReviewIds.has(review.id)}
                        aria-busy={updatingReviewIds.has(review.id)}
                        onClick={() => handleToggleReviewVisibility(review)}
                      >
                        {updatingReviewIds.has(review.id)
                          ? "Updating..."
                          : isHidden ? "Show Review" : "Hide Review"}
                      </button>
                      {reviewUpdateErrors[review.id] && (
                        <p className="admin-review-update-error" role="alert">
                          {reviewUpdateErrors[review.id]}
                        </p>
                      )}
                    </div>
                  </article>
                );
              })}
            </section>
          )}
            </>
          )}
        </div>
      </div>
    </main>
  );
}

export default AdminReviews;