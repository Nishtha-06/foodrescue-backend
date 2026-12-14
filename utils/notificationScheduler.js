const Reservation = require("../models/Reservation");
const FoodListing = require("../models/FoodListing");
const { createNotifications, notifyListingUnavailable } = require("./notifications");

const PICKUP_REMINDER_LEAD_MS = 30 * 60 * 1000;
const LISTING_EXPIRY_NOTICE_MS = 60 * 60 * 1000;
const SCHEDULE_INTERVAL_MS = 60 * 1000;
let intervalHandle = null;
let runInProgress = false;

async function notifyUpcomingPickups(now) {
  const cutoff = new Date(now.getTime() + PICKUP_REMINDER_LEAD_MS);
  const reservations = await Reservation.find({ status: "RESERVED" })
    .populate({ path: "listing", match: { expiryTime: { $gt: now, $lte: cutoff }, status: { $nin: ["CANCELLED", "COMPLETED", "EXPIRED"] } }, select: "title expiryTime" })
    .select("_id user listing")
    .lean();
  await createNotifications(reservations.filter((entry) => entry.listing).map((entry) => ({
    recipient: entry.user,
    title: "Pickup deadline approaching",
    message: `Your pickup window for ${entry.listing.title} ends within 30 minutes.`,
    type: "PICKUP_REMINDER",
    relatedReservation: entry._id,
    relatedListing: entry.listing._id,
    eventKey: `reservation:${entry._id}:pickup-reminder`,
  })));
}

async function notifyExpiringListings(now) {
  const cutoff = new Date(now.getTime() + LISTING_EXPIRY_NOTICE_MS);
  const listings = await FoodListing.find({
    status: { $in: ["AVAILABLE", "FULLY_RESERVED"] },
    adminDeactivated: { $ne: true },
    expiryTime: { $gt: now, $lte: cutoff },
  }).select("_id title provider expiryTime").lean();
  await createNotifications(listings.map((listing) => ({
    recipient: listing.provider,
    title: "Listing expiring soon",
    message: `${listing.title} reaches its pickup deadline within an hour.`,
    type: "LISTING_EXPIRING",
    relatedListing: listing._id,
    eventKey: `listing:${listing._id}:expiring`,
  })));
}

async function expireListings(now) {
  const listings = await FoodListing.find({
    status: { $in: ["AVAILABLE", "FULLY_RESERVED"] },
    expiryTime: { $lte: now },
  }).select("_id title provider status expiryTime").lean();
  for (const listing of listings) {
    try {
      const expired = await FoodListing.findOneAndUpdate(
        { _id: listing._id, status: { $in: ["AVAILABLE", "FULLY_RESERVED"] }, expiryTime: { $lte: now } },
        { $set: { status: "EXPIRED" } },
        { returnDocument: "after" }
      );
      if (!expired) continue;
      await createNotifications([{
        recipient: listing.provider,
        title: "Listing expired",
        message: `${listing.title} has reached its pickup deadline and is no longer available.`,
        type: "LISTING_UNAVAILABLE",
        relatedListing: listing._id,
        eventKey: `listing:${listing._id}:expired:provider`,
      }]);
      await notifyListingUnavailable(listing, "The pickup deadline has passed, so this reservation can no longer be collected.");
    } catch (error) {
      console.error(`Unable to process expired listing ${listing._id}:`, error.message);
    }
  }
}

async function runNotificationSchedule(now = new Date()) {
  if (runInProgress) return;
  runInProgress = true;
  try {
    await expireListings(now);
    await Promise.all([notifyUpcomingPickups(now), notifyExpiringListings(now)]);
  } catch (error) {
    console.error("Notification schedule failed:", error.message);
  } finally {
    runInProgress = false;
  }
}

function startNotificationScheduler() {
  if (intervalHandle) return intervalHandle;
  intervalHandle = setInterval(() => { runNotificationSchedule(); }, SCHEDULE_INTERVAL_MS);
  intervalHandle.unref?.();
  runNotificationSchedule();
  return intervalHandle;
}

module.exports = { startNotificationScheduler, runNotificationSchedule };
