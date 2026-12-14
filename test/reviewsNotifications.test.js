const test = require("node:test");
const assert = require("node:assert/strict");
const Review = require("../models/Review");
const Reservation = require("../models/Reservation");
const Notification = require("../models/Notification");
const reviewController = require("../controllers/reviewController");
const notificationController = require("../controllers/notificationController");

const makeResponse = () => ({
  statusCode: null,
  payload: null,
  status(code) { this.statusCode = code; return this; },
  json(payload) { this.payload = payload; return this; },
});

async function withMocks(changes, run) {
  const originals = new Map();
  for (const [object, key, value] of changes) {
    originals.set(`${changes.indexOf(changes.find((entry) => entry[0] === object && entry[1] === key))}`, object[key]);
    object[key] = value;
  }
  try { await run(); }
  finally { changes.forEach(([object, key], index) => { object[key] = originals.get(String(index)); }); }
}

test("review requires a collected reservation owned by the signed-in user", async () => {
  const reservationId = "507f1f77bcf86cd799439012";
  const collectedQuery = { _id: reservationId, user: "507f1f77bcf86cd799439011", status: "COLLECTED" };
  let createCalled = false;
  await withMocks([
    [Reservation, "findOne", (filter) => { assert.deepEqual(filter, collectedQuery); return { populate: async () => null }; }],
    [Review, "create", async () => { createCalled = true; }],
  ], async () => {
    const pending = makeResponse();
    await reviewController.createReview({ user: { id: collectedQuery.user, role: "USER" }, body: { reservationId, rating: 5, comment: "Great" } }, pending);
    assert.equal(pending.statusCode, 404);
    assert.equal(createCalled, false);

    const malformed = makeResponse();
    await reviewController.createReview({ user: { id: collectedQuery.user, role: "USER" }, body: { reservationId: "not-an-id", rating: 5, comment: "Great" } }, malformed);
    assert.equal(malformed.statusCode, 400);
  });
});

test("review validates rating and comment before database access", async () => {
  const originalFindOne = Reservation.findOne;
  let lookups = 0;
  Reservation.findOne = () => { lookups += 1; throw new Error("unexpected lookup"); };
  try {
    for (const body of [
      { reservationId: "507f1f77bcf86cd799439012", rating: 0, comment: "Bad" },
      { reservationId: "507f1f77bcf86cd799439012", rating: 6, comment: "Bad" },
      { reservationId: "507f1f77bcf86cd799439012", rating: 4, comment: "  " },
      { reservationId: "507f1f77bcf86cd799439012", rating: 4, comment: "x".repeat(501) },
    ]) {
      const response = makeResponse();
      await reviewController.createReview({ user: { id: "507f1f77bcf86cd799439011", role: "USER" }, body }, response);
      assert.equal(response.statusCode, 400);
    }
    assert.equal(lookups, 0);
  } finally { Reservation.findOne = originalFindOne; }
});

test("collected reservation review is linked to its actual provider and notifies that provider", async () => {
  const originalFindOne = Reservation.findOne;
  const originalReviewCreate = Review.create;
  const originalNotificationCreate = Notification.create;
  const captured = { review: null, notification: null };
  const reservation = { _id: "507f1f77bcf86cd799439013", listing: { _id: "507f1f77bcf86cd799439014", provider: "507f1f77bcf86cd799439015", title: "Bread" } };
  Reservation.findOne = (filter) => {
    assert.equal(filter.user, "507f1f77bcf86cd799439011");
    assert.equal(filter.status, "COLLECTED");
    return { populate: async () => reservation };
  };
  Review.create = async (review) => { captured.review = review; return { _id: "507f1f77bcf86cd799439016", ...review }; };
  Notification.create = async (notification) => { captured.notification = notification; return notification; };
  try {
    const response = makeResponse();
    await reviewController.createReview({ user: { id: "507f1f77bcf86cd799439011", role: "USER" }, body: { reservationId: reservation._id, rating: 4, comment: "Very good pickup" } }, response);
    assert.equal(response.statusCode, 201);
    assert.equal(captured.review.provider, reservation.listing.provider);
    assert.equal(captured.review.reservation, reservation._id);
    assert.equal(captured.notification.recipient, reservation.listing.provider);
    assert.equal(captured.notification.type, "NEW_REVIEW");
  } finally {
    Reservation.findOne = originalFindOne;
    Review.create = originalReviewCreate;
    Notification.create = originalNotificationCreate;
  }
});

test("duplicate reservation review returns conflict", async () => {
  const originals = { reservationFindOne: Reservation.findOne, reviewCreate: Review.create };
  Reservation.findOne = () => ({ populate: async () => ({ _id: "507f1f77bcf86cd799439013", listing: { provider: "507f1f77bcf86cd799439015" } }) });
  Review.create = async () => { const error = new Error("duplicate"); error.code = 11000; throw error; };
  try {
    const response = makeResponse();
    await reviewController.createReview({ user: { id: "507f1f77bcf86cd799439011", role: "USER" }, body: { reservationId: "507f1f77bcf86cd799439013", rating: 3, comment: "Okay" } }, response);
    assert.equal(response.statusCode, 409);
  } finally {
    Reservation.findOne = originals.reservationFindOne;
    Review.create = originals.reviewCreate;
  }
});

test("public provider rating aggregate only counts visible reviews", async () => {
  const originals = { aggregate: Review.aggregate, find: Review.find, count: Review.countDocuments };
  const query = { populate() { return this; }, sort() { return this; }, skip() { return this; }, limit() { return this; }, select: async () => [{ rating: 5 }] };
  Review.aggregate = async ([stage]) => {
    assert.equal(stage.$match.moderationStatus, "VISIBLE");
    return [{ averageRating: 4.5, totalReviews: 2 }];
  };
  Review.find = () => query;
  Review.countDocuments = async (filter) => { assert.equal(filter.moderationStatus, "VISIBLE"); return 2; };
  try {
    const response = makeResponse();
    await reviewController.getProviderReviews({ params: { providerId: "507f1f77bcf86cd799439015" }, query: {} }, response);
    assert.equal(response.statusCode, 200);
    assert.deepEqual(response.payload.summary, { averageRating: 4.5, totalReviews: 2 });
  } finally {
    Review.aggregate = originals.aggregate;
    Review.find = originals.find;
    Review.countDocuments = originals.count;
  }
});

test("only admins can moderate reviews", async () => {
  const providerResponse = makeResponse();
  await reviewController.moderateReview({ user: { role: "PROVIDER" }, params: { reviewId: "507f1f77bcf86cd799439016" }, body: { status: "HIDDEN" } }, providerResponse);
  assert.equal(providerResponse.statusCode, 403);
});

test("notification read and delete operations are scoped to their recipient", async () => {
  const originalRead = Notification.findOneAndUpdate;
  const originalDelete = Notification.findOneAndDelete;
  const ownerId = "507f1f77bcf86cd799439011";
  Notification.findOneAndUpdate = async (filter) => { assert.equal(filter.recipient, ownerId); return null; };
  Notification.findOneAndDelete = async (filter) => { assert.equal(filter.recipient, ownerId); return null; };
  try {
    const read = makeResponse();
    await notificationController.markRead({ user: { id: ownerId, role: "USER" }, params: { notificationId: "507f1f77bcf86cd799439017" } }, read);
    assert.equal(read.statusCode, 404);
    const deleted = makeResponse();
    await notificationController.deleteNotification({ user: { id: ownerId, role: "USER" }, params: { notificationId: "507f1f77bcf86cd799439017" } }, deleted);
    assert.equal(deleted.statusCode, 404);
  } finally {
    Notification.findOneAndUpdate = originalRead;
    Notification.findOneAndDelete = originalDelete;
  }
});
