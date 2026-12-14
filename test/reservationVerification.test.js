const test = require("node:test");
const assert = require("node:assert/strict");
const Reservation = require("../models/Reservation");
const FoodListing = require("../models/FoodListing");
const Notification = require("../models/Notification");
const { verifyPickup } = require("../controllers/reservationController");

const makeQuery = (result) => ({
  populate() {
    return this;
  },
  select(fields) {
    if (fields === "-pickupCode" && result) {
      delete result.pickupCode;
    }
    return this;
  },
  then(resolve, reject) {
    return Promise.resolve(result).then(resolve, reject);
  },
});

const makeHarness = ({ status = "RESERVED", provider = "provider-1", expiryTime = new Date(Date.now() + 60_000), listingStatus = "FULLY_RESERVED" } = {}) => {
  const reservation = {
    _id: "reservation-1",
    pickupCode: "FR-ABC123",
    status,
    pickupVerifiedAt: null,
    listing: { _id: "listing-1", provider, expiryTime, status: listingStatus },
  };
  const state = { status, pickupVerifiedAt: null, updateAttempts: 0 };
  const originalFindOne = Reservation.findOne;
  const originalFindOneAndUpdate = Reservation.findOneAndUpdate;
  const originalCountDocuments = Reservation.countDocuments;
  const originalFindById = FoodListing.findById;
  const originalNotificationCreate = Notification.create;

  Reservation.findOne = ({ pickupCode }) =>
    makeQuery(pickupCode === reservation.pickupCode
      ? { ...reservation, status: state.status, listing: { ...reservation.listing } }
      : null);
  Reservation.findOneAndUpdate = (filter, update) => {
    state.updateAttempts += 1;
    if (
      filter._id !== reservation._id ||
      filter.pickupCode !== reservation.pickupCode ||
      filter.status !== "RESERVED" ||
      state.status !== "RESERVED"
    ) {
      return makeQuery(null);
    }

    state.status = update.$set.status;
    state.pickupVerifiedAt = update.$set.pickupVerifiedAt;
    return makeQuery({
      ...reservation,
      status: state.status,
      pickupVerifiedAt: state.pickupVerifiedAt,
      listing: { ...reservation.listing },
    });
  };
  Reservation.countDocuments = async () => 1;
  FoodListing.findById = async () => ({
    remainingQuantity: 1,
    async save() {},
  });
  Notification.create = async (notification) => notification;

  return {
    state,
    async request({ role = "PROVIDER", providerId = "provider-1", pickupCode = "FR-ABC123", body = null } = {}) {
      const req = {
        user: { id: providerId, role },
        body: body === null ? { pickupCode } : body,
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
      await verifyPickup(req, res);
      return res;
    },
    restore() {
      Reservation.findOne = originalFindOne;
      Reservation.findOneAndUpdate = originalFindOneAndUpdate;
      Reservation.countDocuments = originalCountDocuments;
      FoodListing.findById = originalFindById;
      Notification.create = originalNotificationCreate;
    },
  };
};

const withHarness = async (options, callback) => {
  const harness = makeHarness(options);
  try {
    await callback(harness);
  } finally {
    harness.restore();
  }
};

test("valid pickup code collects reservation and records verification time", async () => {
  await withHarness({}, async (harness) => {
    const response = await harness.request();
    assert.equal(response.statusCode, 200);
    assert.equal(harness.state.status, "COLLECTED");
    assert.ok(harness.state.pickupVerifiedAt instanceof Date);
    assert.equal(response.payload.reservation.pickupCode, undefined);
  });
});

test("invalid or empty pickup code is rejected without changing status", async () => {
  await withHarness({}, async (harness) => {
    const invalid = await harness.request({ pickupCode: "FR-WRONG1" });
    const empty = await harness.request({ body: { pickupCode: "  " } });
    assert.equal(invalid.statusCode, 404);
    assert.equal(empty.statusCode, 400);
    assert.equal(harness.state.status, "RESERVED");
  });
});

test("collected and cancelled reservations cannot be verified", async () => {
  await withHarness({ status: "COLLECTED" }, async (harness) => {
    assert.equal((await harness.request()).statusCode, 400);
  });
  await withHarness({ status: "CANCELLED" }, async (harness) => {
    assert.equal((await harness.request()).statusCode, 400);
  });
});

test("expired and cancelled listings cannot be verified", async () => {
  await withHarness({ expiryTime: new Date(Date.now() - 60_000) }, async (harness) => {
    assert.equal((await harness.request()).statusCode, 400);
  });
  await withHarness({ listingStatus: "CANCELLED" }, async (harness) => {
    assert.equal((await harness.request()).statusCode, 400);
  });
});

test("only the owning provider can verify a reservation", async () => {
  await withHarness({}, async (harness) => {
    assert.equal((await harness.request({ providerId: "provider-2" })).statusCode, 403);
  });
});

test("customers cannot use the Provider verification endpoint", async () => {
  await withHarness({}, async (harness) => {
    assert.equal((await harness.request({ role: "USER", body: {} })).statusCode, 403);
  });
});

test("only one of two concurrent verification attempts succeeds", async () => {
  await withHarness({}, async (harness) => {
    const responses = await Promise.all([harness.request(), harness.request()]);
    assert.equal(responses.filter((response) => response.statusCode === 200).length, 1);
    assert.equal(harness.state.status, "COLLECTED");
  });
});
