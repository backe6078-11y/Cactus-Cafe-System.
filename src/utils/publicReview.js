import { maskCustomerName } from "./maskCustomerName.js";

export function toPublicReview(review) {
  const rating = Number(review?.rating ?? review?.stars);
  const rawComment = review?.comment || review?.review || review?.message;
  const comment = typeof rawComment === "string" ? rawComment.trim() : "";

  if (
    !Number.isInteger(rating)
    || rating < 1
    || rating > 5
    || !comment
    || comment.length > 500
    || typeof review?.createdAt?.toDate !== "function"
  ) {
    return null;
  }

  const publicReview = {
    rating,
    comment,
    createdAt: review.createdAt,
    displayName: maskCustomerName(
      review.customerName || review.name,
      review.customerEmail || review.email,
    ),
  };
  if (
    typeof review.photoURL === "string"
    && review.photoURL.length <= 500
  ) {
    publicReview.photoURL = review.photoURL;
  }

  return publicReview;
}
