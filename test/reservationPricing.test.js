
const mongoose = require("mongoose");
const test = require("node:test");
const assert = require("node:assert/strict");

const Reservation = require("../models/Reservation");
const FoodListing = require("../models/FoodListing");
const Notification = require("../models/Notification");

const { createReservation } = require("../controllers/reservationController");

test("reservation saves the listing rescue price at booking time", async () => {
    const originalFindById = FoodListing.findById;
    const originalFindOneAndUpdate = FoodListing.findOneAndUpdate;
    const originalFindByIdAndUpdate = FoodListing.findByIdAndUpdate;
    const originalReservationFindOne = Reservation.findOne;
    const originalReservationCreate = Reservation.create;
    const originalNotificationCreate = Notification.create;

    const listingId = new mongoose.Types.ObjectId();
    const userId = new mongoose.Types.ObjectId();
    const providerId = new mongoose.Types.ObjectId();

    let savedReservation;

    const listing = {
        _id: listingId,
        title: "Fresh Food",
        provider: providerId,
        rescuePrice: 50,
        expiryTime: new Date(Date.now() + 60_000),
        status: "AVAILABLE",
        remainingQuantity: 5,
        adminDeactivated: false,
    };

    try {
        FoodListing.findById = async () => listing;

        FoodListing.findOneAndUpdate = async () => ({
            ...listing,
            remainingQuantity: 3,
            status: "AVAILABLE",
        });

        FoodListing.findByIdAndUpdate = async () => ({});

        Reservation.findOne = async () => null;

        Reservation.create = async (data) => {
            savedReservation = {
                ...data,
                _id: new mongoose.Types.ObjectId(),
            };
            return savedReservation;
        };

        // Prevent actual notification database operations during this test.
        Notification.create = async (details) => details;

        const req = {
            user: { id: userId.toString(), role: "USER" },
            body: {
                listingId: listingId.toString(),
                quantity: 2,
            },
        };

        const res = {
            statusCode: null,
            payload: null,

            status(code) {
                this.statusCode = code;
                return this;
            },

            json(payload) {
                this.payload = payload;
                return this;
            },
        };

        await createReservation(req, res);

        assert.equal(res.statusCode, 201);
        assert.equal(savedReservation.rescuePrice, 50);
        assert.equal(savedReservation.quantity, 2);

        // Historical amount = saved price × reserved quantity.
        assert.equal(
            savedReservation.rescuePrice * savedReservation.quantity,
            100
        );
    } finally {
        FoodListing.findById = originalFindById;
        FoodListing.findOneAndUpdate = originalFindOneAndUpdate;
        FoodListing.findByIdAndUpdate = originalFindByIdAndUpdate;
        Reservation.findOne = originalReservationFindOne;
        Reservation.create = originalReservationCreate;
        Notification.create = originalNotificationCreate;
    }
});
