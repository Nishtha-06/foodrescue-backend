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
        originalPrice: {
            type:Number,
            required:true,
            min:0,
        },
        rescuePrice:{
            type: Number,
            required: true,
            min: 0,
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

        mainImage: {
            type: String,
            default: "",
            trim: true,
        },

        galleryImages: {
            type: [String],
            default: [],
        },

        status: {
            type: String,
            enum: ["AVAILABLE", "FULLY_RESERVED", "EXPIRED", "COMPLETED", "CANCELLED"],
            default: "AVAILABLE",
        },

        adminDeactivated: {
            type: Boolean,
            default: false,
        },

        adminDeactivationReason: {
            type: String,
            default: "",
            trim: true,
        },
    },
    {
        timestamps: true,
    }
);

foodListingSchema.index({ provider: 1, createdAt: -1 });
foodListingSchema.index({ status: 1, expiryTime: 1 });

const FoodListing = mongoose.model("FoodListing", foodListingSchema);

module.exports = FoodListing;