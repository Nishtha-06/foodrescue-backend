const mongoose = require("mongoose");
const Review = require("../models/Review");
const Reservation = require("../models/Reservation");
const { createNotification } = require("../utils/notifications");

const pageParams = (query) => ({
  page: Math.max(1, Number.parseInt(query.page, 10) || 1),
  limit: Math.min(50, Math.max(1, Number.parseInt(query.limit, 10) || 10)),
});

function validateReviewBody(body) {
  const rating = Number(body?.rating);
  const comment = typeof body?.comment === "string" ? body.comment.trim() : "";
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) return { error: "Rating must be a whole number from 1 to 5." };
  if (!comment) return { error: "Review cannot be empty." };
  if (comment.length > 500) return { error: "Review cannot exceed 500 characters." };
  return { rating, comment };
}

const createReview = async (req, res) => {
  try {
    if (req.user.role !== "USER") return res.status(403).json({ success: false, message: "Only users can submit reviews." });
    const { reservationId } = req.body || {};
    if (!mongoose.isValidObjectId(reservationId)) return res.status(400).json({ success: false, message: "A valid reservationId is required." });
    const validated = validateReviewBody(req.body);
    if (validated.error) return res.status(400).json({ success: false, message: validated.error });

    const reservation = await Reservation.findOne({ _id: reservationId, user: req.user.id, status: "COLLECTED" }).populate("listing", "provider title");
    if (!reservation) return res.status(404).json({ success: false, message: "Collected reservation not found for this account." });
    const provider = reservation.listing?.provider;
    const providerId = provider?._id || provider;
    if (!providerId) return res.status(400).json({ success: false, message: "The reservation does not have an associated provider." });

    const review = await Review.create({
      user: req.user.id,
      provider: providerId,
      reservation: reservation._id,
      rating: validated.rating,
      comment: validated.comment,
    });
    await createNotification({
      recipient: providerId,
      title: "New customer review",
      message: `A customer left a ${validated.rating}-star review for ${reservation.listing?.title || "your listing"}.`,
      type: "NEW_REVIEW",
      relatedReservation: reservation._id,
      relatedListing: reservation.listing?._id,
      eventKey: `review:${review._id}:provider`,
    }).catch((error) => console.error("Unable to notify provider about review:", error.message));

    return res.status(201).json({ success: true, message: "Review submitted successfully.", review });
  } catch (error) {
    if (error.code === 11000) return res.status(409).json({ success: false, message: "This reservation already has a review." });
    if (error.name === "ValidationError") return res.status(400).json({ success: false, message: "Review details are invalid." });
    console.error("Create review error:", error.message);
    return res.status(500).json({ success: false, message: "Unable to submit review right now." });
  }
};

const getProviderReviews = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.providerId)) return res.status(400).json({ success: false, message: "Invalid provider ID." });
    const providerId = new mongoose.Types.ObjectId(req.params.providerId);
    const { page, limit } = pageParams(req.query);
    const filter = { provider: providerId, moderationStatus: "VISIBLE" };
    const [summaryRows, reviews, total] = await Promise.all([
      Review.aggregate([{ $match: filter }, { $group: { _id: null, averageRating: { $avg: "$rating" }, totalReviews: { $sum: 1 } } }]),
      Review.find(filter).populate("user", "name").sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).select("rating comment createdAt user provider reservation"),
      Review.countDocuments(filter),
    ]);
    const summary = summaryRows[0] || { averageRating: 0, totalReviews: 0 };
    return res.status(200).json({
      success: true,
      summary: { averageRating: Math.round(summary.averageRating * 10) / 10, totalReviews: summary.totalReviews },
      reviews,
      pagination: { page, limit, total, pages: Math.ceil(total / limit) },
    });
  } catch (error) {
    console.error("Get provider reviews error:", error.message);
    return res.status(500).json({ success: false, message: "Unable to load provider reviews." });
  }
};

const getMyReviews = async (req, res) => {
  try {
    if (req.user.role !== "USER") return res.status(403).json({ success: false, message: "Only users can view customer reviews." });
    const { page, limit } = pageParams(req.query);
    const filter = { user: req.user.id };
    const [reviews, total] = await Promise.all([
      Review.find(filter).populate("provider", "name").populate({ path: "reservation", select: "listing createdAt", populate: { path: "listing", select: "title" } }).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit),
      Review.countDocuments(filter),
    ]);
    return res.status(200).json({ success: true, reviews, pagination: { page, limit, total, pages: Math.ceil(total / limit) } });
  } catch (error) {
    console.error("Get my reviews error:", error.message);
    return res.status(500).json({ success: false, message: "Unable to load your reviews." });
  }
};

const updateMyReview = async (req, res) => {
  try {
    if (req.user.role !== "USER") return res.status(403).json({ success: false, message: "Only users can edit customer reviews." });
    if (!mongoose.isValidObjectId(req.params.reviewId)) return res.status(400).json({ success: false, message: "Invalid review ID." });
    const validated = validateReviewBody(req.body);
    if (validated.error) return res.status(400).json({ success: false, message: validated.error });
    const review = await Review.findOneAndUpdate(
      { _id: req.params.reviewId, user: req.user.id },
      { $set: { rating: validated.rating, comment: validated.comment } },
      { returnDocument: 'after', runValidators: true }
    );
    if (!review) return res.status(404).json({ success: false, message: "Review not found." });
    return res.status(200).json({ success: true, message: "Review updated successfully.", review });
  }
  catch (error) {
    if (error.name === "ValidationError") {
        return res.status(400).json({
            success: false,
            message: "Review details are invalid.",
        });
    }

    console.error("Update review error:", error.message);
      return res.status(500).json({
          success: false,
          message: "Unable to update review.",
      });
  }
};

const deleteMyReview = async (req, res) => {
  try {
    if (req.user.role !== "USER") return res.status(403).json({ success: false, message: "Only users can delete customer reviews." });
    if (!mongoose.isValidObjectId(req.params.reviewId)) return res.status(400).json({ success: false, message: "Invalid review ID." });
    const review = await Review.findOneAndDelete({ _id: req.params.reviewId, user: req.user.id });
    if (!review) return res.status(404).json({ success: false, message: "Review not found." });
    return res.status(200).json({ success: true, message: "Review deleted successfully." });
  } catch (error) {
    console.error("Delete review error:", error.message);
    return res.status(500).json({ success: false, message: "Unable to delete review." });
  }
};

const listAdminReviews = async (req, res) => {
  try {
    if (req.user?.role !== "ADMIN") return res.status(403).json({ success: false, message: "Only administrators can review content moderation." });
    const { page, limit } = pageParams(req.query);
    const status = req.query.status || "ALL";
    if (!["ALL", "VISIBLE", "HIDDEN"].includes(status)) return res.status(400).json({ success: false, message: "Invalid moderation status." });
    const filter = status === "ALL" ? {} : { moderationStatus: status };
    const [reviews, total] = await Promise.all([
      Review.find(filter).populate("user", "name").populate("provider", "name").populate({ path: "reservation", select: "listing", populate: { path: "listing", select: "title" } }).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit),
      Review.countDocuments(filter),
    ]);
    return res.status(200).json({ success: true, reviews, pagination: { page, limit, total, pages: Math.ceil(total / limit) } });
  } catch (error) {
    console.error("List reviews for moderation error:", error.message);
    return res.status(500).json({ success: false, message: "Unable to load reviews for moderation." });
  }
};

const moderateReview = async (req, res) => {
  try {
    if (req.user?.role !== "ADMIN") return res.status(403).json({ success: false, message: "Only administrators can moderate reviews." });
    if (!mongoose.isValidObjectId(req.params.reviewId)) return res.status(400).json({ success: false, message: "Invalid review ID." });
    const { status } = req.body || {};
    if (!["VISIBLE", "HIDDEN"].includes(status)) return res.status(400).json({ success: false, message: "Status must be VISIBLE or HIDDEN." });
    const review = await Review.findByIdAndUpdate(req.params.reviewId, { $set: { moderationStatus: status } }, { returnDocument: 'after', runValidators: true });
    if (!review) return res.status(404).json({ success: false, message: "Review not found." });
    return res.status(200).json({ success: true, message: `Review marked ${status.toLowerCase()}.`, review });
  } catch (error) {
    console.error("Moderate review error:", error.message);
    return res.status(500).json({ success: false, message: "Unable to moderate review." });
  }
};

const deleteAdminReview = async (req, res) => {
  try {
    if (req.user?.role !== "ADMIN") return res.status(403).json({ success: false, message: "Only administrators can remove reviews." });
    if (!mongoose.isValidObjectId(req.params.reviewId)) return res.status(400).json({ success: false, message: "Invalid review ID." });
    const review = await Review.findByIdAndDelete(req.params.reviewId);
    if (!review) return res.status(404).json({ success: false, message: "Review not found." });
    return res.status(200).json({ success: true, message: "Review removed." });
  } catch (error) {
    console.error("Delete moderated review error:", error.message);
    return res.status(500).json({ success: false, message: "Unable to remove review." });
  }
};

module.exports = { createReview, getProviderReviews, getMyReviews, updateMyReview, deleteMyReview, listAdminReviews, moderateReview, deleteAdminReview };
