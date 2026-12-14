const mongoose = require("mongoose");

const notificationSchema = new mongoose.Schema({
  recipient: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  title: { type: String, required: true, trim: true, maxlength: 120 },
  message: { type: String, required: true, trim: true, maxlength: 500 },
  type: {
    type: String,
    enum: ["RESERVATION_CONFIRMED", "RESERVATION_CANCELLED", "RESERVATION_COLLECTED", "PICKUP_REMINDER", "LISTING_EXPIRING", "LISTING_UNAVAILABLE", "NEW_REVIEW", "ADMIN_ALERT"],
    required: true,
  },
  relatedReservation: { type: mongoose.Schema.Types.ObjectId, ref: "Reservation", default: null },
  relatedListing: { type: mongoose.Schema.Types.ObjectId, ref: "FoodListing", default: null },
  eventKey: { type: String, unique: true, sparse: true, maxlength: 200 },
  isRead: { type: Boolean, default: false },
}, { timestamps: true });

notificationSchema.index({ recipient: 1, createdAt: -1 });
notificationSchema.index({ recipient: 1, isRead: 1, createdAt: -1 });

module.exports = mongoose.model("Notification", notificationSchema);
