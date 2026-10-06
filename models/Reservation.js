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
    },
    {timestamps: true}
);

const Reservation = mongoose.model("Reservation", reservationSchema);

module.exports = Reservation;