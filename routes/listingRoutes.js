// Purpose: Defines food listing routes for FoodRescue.

const express = require("express");
const {
  createListing,
  getListings,
  getProviderListings,
  getListingById,
  updateListing,
  cancelListing,
  uploadImages,
} = require("../controllers/listingController");
const auth = require("../middleware/auth");
const upload = require("../middleware/uploadMiddleware");

const router = express.Router();

// Upload listing photos (max 5)
router.post("/upload-images", auth, upload.array("images", 5), uploadImages);

router.post("/", auth, createListing);
router.get("/provider", auth, getProviderListings);
router.get("/", getListings);
router.get("/:id", getListingById); // Get a single food listing by ID

// Update a provider's own food listing
router.put("/:id", auth, updateListing);

// Cancel a provider's own food listing
router.delete("/:id/cancel", auth, cancelListing);

module.exports = router;

