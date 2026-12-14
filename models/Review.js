const mongoose = require("mongoose");

const reviewSchema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  provider: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  reservation: { type: mongoose.Schema.Types.ObjectId, ref: "Reservation", required: true, unique: true },
  rating: { type: Number, required: true, min: 1, max: 5, validate: Number.isInteger },
  comment: { type: String, required: true, trim: true, minlength: 1, maxlength: 500 },
  moderationStatus: { type: String, enum: ["VISIBLE", "HIDDEN"], default: "VISIBLE", required: true },
}, { timestamps: true });

reviewSchema.index({ provider: 1, moderationStatus: 1, createdAt: -1 });
reviewSchema.index({ user: 1, createdAt: -1 });

module.exports = mongoose.model("Review", reviewSchema);
