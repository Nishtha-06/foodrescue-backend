const Notification = require("../models/Notification");
const Reservation = require("../models/Reservation");

async function createNotification(details) {
  try {
    return await Notification.create(details);
  } catch (error) {
    if (error.code === 11000 && details.eventKey) return null;
    throw error;
  }
}

async function createNotifications(detailsList) {
  const results = await Promise.allSettled(detailsList.map(createNotification));
  for (const result of results) {
    if (result.status === "rejected") {
      console.error("Unable to create an in-app notification:", result.reason.message);
    }
  }
}

async function notifyListingUnavailable(listing, reason = "This listing is no longer available.") {
  try {
    const reservations = await Reservation.find({ listing: listing._id, status: "RESERVED" }).select("_id user").lean();
    await createNotifications(reservations.map((reservation) => ({
      recipient: reservation.user,
      title: "Listing unavailable",
      message: `${listing.title}: ${reason}`,
      type: "LISTING_UNAVAILABLE",
      relatedReservation: reservation._id,
      relatedListing: listing._id,
      eventKey: `listing:${listing._id}:unavailable:${reservation.user}`,
    })));
  } catch (error) {
    console.error("Unable to notify customers about unavailable listing:", error.message);
  }
}

module.exports = { createNotification, createNotifications, notifyListingUnavailable };
