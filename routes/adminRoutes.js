const express = require("express");
const adminController = require("../controllers/adminController");
const auth = require("../middleware/auth");
const requireAdmin = require("../middleware/requireAdmin");
const reviewController = require("../controllers/reviewController");

const router = express.Router();
router.use(auth, requireAdmin);

router.get("/dashboard", adminController.getDashboard);

router.get("/users", adminController.listUsers);
router.get("/users/:id", adminController.getUser);
router.patch("/users/:id/status", adminController.updateAccountStatus);

router.get("/providers", adminController.listProviders);
router.get("/providers/:id", adminController.getProvider);

router.get("/listings", adminController.listListings);
router.get("/listings/:id", adminController.getListing);
router.patch("/listings/:id/moderation", adminController.updateListingModeration);

router.get("/reviews", reviewController.listAdminReviews);
router.patch("/reviews/:reviewId/moderation", reviewController.moderateReview);
router.delete("/reviews/:reviewId", reviewController.deleteAdminReview);

router.get("/reservations", adminController.listReservations);
router.get("/reservations/:id", adminController.getReservation);

router.get("/analytics/overview", adminController.getAnalyticsOverview);
router.get("/analytics/monthly", adminController.getAnalyticsMonthly);
router.get("/analytics/categories", adminController.getAnalyticsCategories);
router.get("/analytics/providers", adminController.getAnalyticsProviders);

router.get("/profile", adminController.getProfile);
router.patch("/profile", adminController.updateProfile);
router.patch("/profile/password", adminController.updatePassword);

module.exports = router;
