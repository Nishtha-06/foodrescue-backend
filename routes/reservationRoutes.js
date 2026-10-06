// Purpose: Defines reservation routes for FoodRescue.

const express = require("express");
const { createReservation,getMyReservations, getProviderReservations, verifyPickup } = require("../controllers/reservationController");
const auth = require("../middleware/auth");

const router = express.Router();

router.post("/", auth, createReservation);
router.get("/my",auth,getMyReservations);
router.get("/provider", auth, getProviderReservations);
router.patch("/verify", auth, verifyPickup);

module.exports = router;