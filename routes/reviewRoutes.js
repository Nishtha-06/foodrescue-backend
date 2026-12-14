const express = require("express");
const auth = require("../middleware/auth");
const reviewController = require("../controllers/reviewController");

const router = express.Router();
router.get("/provider/:providerId", reviewController.getProviderReviews);
router.get("/my-reviews", auth, reviewController.getMyReviews);
router.post("/", auth, reviewController.createReview);
router.put("/:reviewId", auth, reviewController.updateMyReview);
router.delete("/:reviewId", auth, reviewController.deleteMyReview);

module.exports = router;
