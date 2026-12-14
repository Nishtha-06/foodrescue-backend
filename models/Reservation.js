// purpose: defines the Reservation model for users reserving surplus food items.

const mongoose = require("mongoose");

const reservationSchema = new mongoose.Schema(
    {
        user: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true,
        },

        listing: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "FoodListing",
            required: true,
        },

        quantity: {
            type: Number,
            required: true,
            min: 1,
        },
        rescuePrice: {
            type: Number,
            required: true,
            min: 0,
        },
        pickupCode: {
            type: String,
            required: true,
            unique: true,
        },

        status: {
            type: String,
            enum: ["RESERVED", "COLLECTED", "CANCELLED"],
            default: "RESERVED",
        },

        pickupVerifiedAt: {
            type: Date,
            default: null,
        },
    },
    {timestamps: true}
);

reservationSchema.index({ status: 1, createdAt: -1 });
reservationSchema.index({ user: 1, createdAt: -1 });
reservationSchema.index({ listing: 1, status: 1 });

const Reservation = mongoose.model("Reservation", reservationSchema);

module.exports = Reservation;