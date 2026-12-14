const test = require("node:test");
const assert = require("node:assert/strict");
const jwt = require("jsonwebtoken");
const User = require("../models/User");
const FoodListing = require("../models/FoodListing");
const Reservation = require("../models/Reservation");
const auth = require("../middleware/auth");
const requireAdmin = require("../middleware/requireAdmin");
const { getListings } = require("../controllers/listingController");
const { createReservation } = require("../controllers/reservationController");
const {
  updateAccountStatus,
  updateListingModeration,
  listReservations,
} = require("../controllers/adminController");

const makeResponse = () => ({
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
});

test("admin authorization denies non-admins and allows administrator requests", async () => {
  const denied = makeResponse();
  let nextCalled = false;
  requireAdmin({ user: { role: "PROVIDER" } }, denied, () => { nextCalled = true; });
  assert.equal(denied.statusCode, 403);
  assert.equal(nextCalled, false);

  const allowed = makeResponse();
  requireAdmin({ user: { role: "ADMIN" } }, allowed, () => { nextCalled = true; });
  assert.equal(nextCalled, true);
});

test("blocked users are denied even when their JWT remains valid", async () => {
  const originalFindById = User.findById;
  const originalSecret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = "test-admin-access-secret";
  User.findById = () => ({
    select: async () => ({ _id: "507f1f77bcf86cd799439011", role: "PROVIDER", accountStatus: "BLOCKED" }),
  });
  try {
    const token = jwt.sign({ id: "507f1f77bcf86cd799439011", role: "PROVIDER" }, process.env.JWT_SECRET);
    const response = makeResponse();
    let nextCalled = false;
    await auth({ headers: { authorization: `Bearer ${token}` } }, response, () => { nextCalled = true; });
    assert.equal(response.statusCode, 403);
    assert.equal(nextCalled, false);
  } finally {
    User.findById = originalFindById;
    if (originalSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = originalSecret;
  }
});

test("authenticated customers are denied administrator authorization", async () => {
  const originalFindById = User.findById;
  const originalSecret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = "test-admin-access-secret";
  User.findById = () => ({
    select: async () => ({ _id: "507f1f77bcf86cd799439011", role: "USER", accountStatus: "ACTIVE" }),
  });
  try {
    const token = jwt.sign({ id: "507f1f77bcf86cd799439011", role: "USER" }, process.env.JWT_SECRET);
    const authResponse = makeResponse();
    let adminCalled = false;
    let nextCalled = false;
    await auth(
      { headers: { authorization: `Bearer ${token}` } },
      authResponse,
      () => {
        adminCalled = true;
        requireAdmin({ user: { id: "507f1f77bcf86cd799439011", role: "USER" } }, makeResponse(), () => { nextCalled = true; });
      }
    );
    assert.equal(adminCalled, true);
    assert.equal(nextCalled, false);
  } finally {
    User.findById = originalFindById;
    if (originalSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = originalSecret;
  }
});

test("account management cannot block the active administrator", async () => {
  const response = makeResponse();
  await updateAccountStatus(
    {
      params: { id: "507f1f77bcf86cd799439011" },
      user: { id: "507f1f77bcf86cd799439011", role: "ADMIN" },
      body: { accountStatus: "BLOCKED" },
    },
    response
  );
  assert.equal(response.statusCode, 400);
});

test("listing deactivation requires a reason and preserves reservation/listing status", async () => {
  const originalFindById = FoodListing.findById;
  const originalReservationFind = Reservation.find;
  const listing = {
    _id: "507f1f77bcf86cd799439011",
    status: "FULLY_RESERVED",
    adminDeactivated: false,
    adminDeactivationReason: "",
    async save() {},
  };
  FoodListing.findById = async () => listing;
  Reservation.find = () => ({ select: () => ({ lean: async () => [] }) });
  try {
    const missingReason = makeResponse();
    await updateListingModeration(
      { params: { id: listing._id }, body: { isActive: false, reason: " " } },
      missingReason
    );
    assert.equal(missingReason.statusCode, 400);
    assert.equal(listing.adminDeactivated, false);

    const response = makeResponse();
    await updateListingModeration(
      { params: { id: listing._id }, body: { isActive: false, reason: "Policy violation" } },
      response
    );
    assert.equal(response.statusCode, 200);
    assert.equal(listing.adminDeactivated, true);
    assert.equal(listing.adminDeactivationReason, "Policy violation");
    assert.equal(listing.status, "FULLY_RESERVED");
  } finally {
    FoodListing.findById = originalFindById;
    Reservation.find = originalReservationFind;
  }
});

test("administrator reservation responses omit pickup codes and password hashes", async () => {
  const originalAggregate = Reservation.aggregate;
  const sensitiveReservation = {
    _id: "reservation-id",
    pickupCode: "FR-SECRET1",
    quantity: 2,
    user: { name: "Customer", password: "customer-hash" },
    listing: { title: "Food", provider: { name: "Provider", password: "provider-hash" } },
    listingProvider: { password: "duplicate-provider-hash" },
  };
  Reservation.aggregate = async () => [{
    reservations: [sensitiveReservation],
    total: [{ count: 1 }],
  }];
  try {
    const response = makeResponse();
    await listReservations({ query: {} }, response);
    const reservation = response.payload.reservations[0];
    assert.equal(response.statusCode, 200);
    assert.equal(reservation.pickupCode, undefined);
    assert.equal(reservation.user.password, undefined);
    assert.equal(reservation.listing.provider.password, undefined);
    assert.equal(reservation.listingProvider, undefined);
  } finally {
    Reservation.aggregate = originalAggregate;
  }
});

test("admin-deactivated listings are hidden and reject new reservations", async () => {
  const originalFind = FoodListing.find;
  const originalFindById = FoodListing.findById;
  const originalFindOneAndUpdate = FoodListing.findOneAndUpdate;
  let discoveryFilter;
  let inventoryUpdateCalled = false;
  FoodListing.find = async (filter) => {
    discoveryFilter = filter;
    return [];
  };
  FoodListing.findById = async () => ({
    adminDeactivated: true,
    status: "AVAILABLE",
    remainingQuantity: 3,
    expiryTime: new Date(Date.now() + 60_000),
  });
  FoodListing.findOneAndUpdate = async () => {
    inventoryUpdateCalled = true;
    return null;
  };
  try {
    const discoveryResponse = makeResponse();
    await getListings({ query: {} }, discoveryResponse);
    assert.equal(discoveryResponse.statusCode, 200);
    assert.deepEqual(discoveryFilter.adminDeactivated, { $ne: true });

    const reservationResponse = makeResponse();
    await createReservation(
      { user: { id: "customer-1", role: "USER" }, body: { listingId: "listing-1", quantity: 1 } },
      reservationResponse
    );
    assert.equal(reservationResponse.statusCode, 400);
    assert.equal(inventoryUpdateCalled, false);
  } finally {
    FoodListing.find = originalFind;
    FoodListing.findById = originalFindById;
    FoodListing.findOneAndUpdate = originalFindOneAndUpdate;
  }
});
