// Purpose: Defines food listing routes for FoodRescue.

const express = require("express");
const { createListing,getListings,getListingById } = require("../controllers/listingController");
const auth = require("../middleware/auth");

const router = express.Router();

router.post("/", auth, createListing);
router.get("/",getListings);
router.get("/:id", getListingById);

module.exports = router;