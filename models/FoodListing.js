// Purpose: Defines the FoodListing schema for surplus food posted by providers.

const mongoose = require("mongoose");

const foodListingSchema = new mongoose.Schema(
    {
        title: {
            type: String,
            required: true,
            trim: true,
        },

        description: {
            type: String,
            required: true,
            trim: true,
        },

        category: {
            type: String,
            required: true,
            trim: true,
        },

        quantity: {
            type: Number,
            required: true,
            min: 1,
        },

        remainingQuantity: {
            type: Number,
            required: true,
            min: 0,
        },

        pickupLocation: {
            type: String,
            required: true,
            trim: true,
        },

        expiryTime: {
            type: Date,
            required: true,
        },

        provider: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true,
        },

        status: {
            type: String,
            enum: ["AVAILABLE", "FULLY_RESERVED", "EXPIRED", "COMPLETED"],
            default: "AVAILABLE",
        },
    },
    {
        timestamps: true,
    }
);

const FoodListing = mongoose.model("FoodListing", foodListingSchema);

module.exports = FoodListing;