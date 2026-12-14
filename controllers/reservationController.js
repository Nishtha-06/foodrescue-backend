// handle creating and managing food reservations.

const crypto = require("crypto");
const Reservation = require("../models/Reservation");
const FoodListing = require("../models/FoodListing");
const { createNotifications } = require("../utils/notifications");

const createReservation = async (req, res) => {
    try {
      const { listingId, quantity } = req.body;
      
      //validate input
      if(!listingId || quantity === undefined || quantity === null){
        return res.status(400).json({
            success: false,
            message: "listingId and quantity are required",
        });
      }

      // only normal users can reserve food
      if (req.user.role !== "USER") {
        return res.status(403).json({
            success : false,
            message : "Only users can reserve food",
        });
      }

      const reserveQty = Number(quantity);
      if(!Number.isInteger(reserveQty) || reserveQty <= 0){
        return res.status(400).json({
            success: false,
            message: "Quantity must be a positive whole number",
        });
      }

      // Check current listing state first to provide helpful error messages
      const existingListing = await FoodListing.findById(listingId);
      if(!existingListing){
        return res.status(404).json({
            success : false,
            message: "Food listing not found"
        });
      }

      if (existingListing.adminDeactivated) {
        return res.status(400).json({
          success: false,
          message: "This food listing is currently unavailable",
        });
      }

      if (existingListing.status === "CANCELLED") {
        return res.status(400).json({
            success: false,
            message: "This food listing has been cancelled",
        });
      }

      if (existingListing.status === "COMPLETED") {
        return res.status(400).json({
            success: false,
            message: "This food listing is completed",
        });
      }

      if (new Date(existingListing.expiryTime) <= new Date()) {
        return res.status(400).json({
            success: false,
            message: "This food listing has expired and cannot be reserved",
        });
      }

      if(existingListing.status !== "AVAILABLE" || existingListing.remainingQuantity <= 0){
        return res.status(400).json({
            success: false,
            message: "Food is no longer available"
        });
      }

      if(reserveQty > existingListing.remainingQuantity){
        return res.status(400).json({
            success: false,
            message: "Requested quantity is not available",
        });
      }

      // Atomically decrement remainingQuantity to prevent race conditions
      const updatedListing = await FoodListing.findOneAndUpdate(
        {
          _id: listingId,
          status: "AVAILABLE",
          adminDeactivated: { $ne: true },
          remainingQuantity: { $gte: reserveQty },
          expiryTime: { $gt: new Date() },
        },
        {
          $inc: { remainingQuantity: -reserveQty },
        },
        { returnDocument: 'after' }
      );

      if (!updatedListing) {
        return res.status(400).json({
          success: false,
          message: "Requested quantity is not available or listing has expired",
        });
      }

      if (updatedListing.remainingQuantity === 0) {
        updatedListing.status = "FULLY_RESERVED";
        await updatedListing.save();
      }

      // Generate collision-safe pickup code
      let pickupCode;
      let isUnique = false;
      let attempts = 0;
      while (!isUnique && attempts < 10) {
        pickupCode = `FR-${crypto.randomInt(36 ** 6).toString(36).padStart(6, "0").toUpperCase()}`;
        const existing = await Reservation.findOne({ pickupCode });
        if (!existing) isUnique = true;
        attempts++;
      }
      if (!isUnique) {
        await FoodListing.findByIdAndUpdate(listingId, {
          $inc: { remainingQuantity: reserveQty },
          $set: { status: "AVAILABLE" },
        });
        return res.status(500).json({
          success: false,
          message: "Unable to generate a unique pickup code. Please try again.",
        });
      }

      // Create reservation with rollback on failure
      let reservation;
      try {
        reservation = await Reservation.create({
          user: req.user.id,
          listing: listingId,
          quantity: reserveQty,
          rescuePrice: updatedListing.rescuePrice,
          pickupCode,
        });
      } catch (createError) {
        // Rollback listing remaining quantity
        await FoodListing.findByIdAndUpdate(listingId, {
          $inc: { remainingQuantity: reserveQty },
          $set: { status: "AVAILABLE" },
        });
        throw createError;
      }

      await createNotifications([
        {
          recipient: req.user.id,
          title: "Reservation confirmed",
          message: `Your reservation for ${existingListing.title} is confirmed. Check your reservation details for pickup information.`,
          type: "RESERVATION_CONFIRMED",
          relatedReservation: reservation._id,
          relatedListing: existingListing._id,
          eventKey: `reservation:${reservation._id}:confirmed:user`,
        },
        {
          recipient: existingListing.provider,
          title: "New food reservation",
          message: `A customer reserved ${reserveQty} portion${reserveQty === 1 ? "" : "s"} of ${existingListing.title}.`,
          type: "RESERVATION_CONFIRMED",
          relatedReservation: reservation._id,
          relatedListing: existingListing._id,
          eventKey: `reservation:${reservation._id}:confirmed:provider`,
        },
      ]);

      res.status(201).json({
        success: true,
        message: "Food reserved successfully",
        reservation,
      });
    }
    catch(error){
        console.error("Create reservation error:", error.message);

        res.status(500).json({
            success: false,
            message: error.message || "Server error",
        });
    }
}

// Returns all reservations made by the logged in user.
const getMyReservations = async(req,res) => {
  try{
    const reservation = await Reservation.find({
      user:req.user.id,
    }).populate({
      path: "listing",
      populate: { path: "provider", select: "name phone location" },
    })
    .sort({createdAt: -1});

    res.status(200).json({
      success:true,
      count:reservation.length,
      reservation,
    });
  }
  catch(error){
    console.log("Get reservation error: ",error.message);

    res.status(500).json({
      success:false,
      message:"Server error",
    })
  }
}

// Cancels a user's active reservation and returns its quantity to the listing.
const cancelReservation = async (req, res) => {
  try {
    if (req.user.role !== "USER") {
      return res.status(403).json({ success: false, message: "Only users can cancel reservations" });
    }

    const existingReservation = await Reservation.findOne({
      _id: req.params.reservationId,
      user: req.user.id,
    });

    if (!existingReservation) {
      return res.status(404).json({ success: false, message: "Reservation not found" });
    }

    if (existingReservation.status === "COLLECTED") {
      return res.status(400).json({ success: false, message: "Collected reservations cannot be cancelled" });
    }

    if (existingReservation.status === "CANCELLED") {
      return res.status(400).json({ success: false, message: "Reservation is already cancelled" });
    }

    const reservation = await Reservation.findOneAndUpdate(
      { _id: req.params.reservationId, user: req.user.id, status: "RESERVED" },
      { $set: { status: "CANCELLED" } },
      { returnDocument: 'after' }
    );

    if (!reservation) {
      return res.status(400).json({ success: false, message: "Active reservation could not be cancelled" });
    }

    // Restore listing quantity safely:
    // 1. Do not exceed original quantity
    // 2. Only restore status to AVAILABLE if listing is not expired and not cancelled
    const listing = await FoodListing.findById(reservation.listing);
    if (listing) {
      const restoredRemaining = Math.min(listing.quantity, listing.remainingQuantity + reservation.quantity);
      const isExpired = new Date(listing.expiryTime) <= new Date();
      const isCancelled = listing.status === "CANCELLED";

      listing.remainingQuantity = restoredRemaining;
      if (!isExpired && !isCancelled && restoredRemaining > 0) {
        listing.status = "AVAILABLE";
      }
      await listing.save();
    }

    const cancellationNotifications = [{
      recipient: req.user.id,
      title: "Reservation cancelled",
      message: `Your reservation${listing?.title ? ` for ${listing.title}` : ""} was cancelled.`,
      type: "RESERVATION_CANCELLED",
      relatedReservation: reservation._id,
      relatedListing: listing?._id || reservation.listing,
      eventKey: `reservation:${reservation._id}:cancelled:user`,
    }];
    if (listing?.provider) cancellationNotifications.push({
      recipient: listing.provider,
      title: "Reservation cancelled",
      message: `A customer cancelled a reservation${listing.title ? ` for ${listing.title}` : ""}.`,
      type: "RESERVATION_CANCELLED",
      relatedReservation: reservation._id,
      relatedListing: listing._id,
      eventKey: `reservation:${reservation._id}:cancelled:provider`,
    });
    await createNotifications(cancellationNotifications);

    return res.status(200).json({ success: true, message: "Reservation cancelled successfully", reservation });
  } catch (error) {
    console.error("Cancel reservation error:", error.message);
    return res.status(500).json({ success: false, message: "Server error" });
  }
};
// Returns reservations for food listings created by the logged-in provider.
const getProviderReservations = async(req,res) => {
  try{
    // only provider can see their reservation
    if(req.user.role !== "PROVIDER"){
      return res.status(403).json({
        success: false,
        message: "Only providers can view provider reservations",
      })
    }

    //Find the provider's food listings
    const listings = await FoodListing.find({
      provider: req.user.id,
    }).select("_id");

    const listingIds = listings.map((listing) =>listing._id)//"Go through every listing and take only its _id.

    // find reservations for those listings
    const reservations = await Reservation.find({
      listing: {$in: listingIds},
    }).select("-pickupCode").populate("listing")
    .populate("user", "name email phone")
    .sort({ createdAt: -1 });

    res.status(200).json({
      success: true,
      count: reservations.length,
      reservations
    })
  }
  catch (error) {
    console.error("Get provider reservations error:", error.message);

    res.status(500).json({
        success: false,
        message: "Server error",
    });
  }
}

// Verifies a pickup code and marks the reservation as collected.
const verifyPickup = async(req,res) => {
  try{
    //only provider can verify pickups
    if (req.user.role !== "PROVIDER") {
        return res.status(403).json({
            success: false,
            message: "Only providers can verify pickups",
        });
    }

    const pickupCode = typeof req.body?.pickupCode === "string"
      ? req.body.pickupCode.trim().toUpperCase()
      : "";

    if(!pickupCode){
      return res.status(400).json({
          success: false,
          message: "Pickup code is required",
      });
    }

    // Find the reservation using the customer-provided code.
    const reservation = await Reservation.findOne({
      pickupCode,
    }).populate("listing");

    if (!reservation) {
      return res.status(404).json({
          success: false,
          message: "Invalid pickup code",
      });
    }

    //check whether the provider owns this food listing
    if(!reservation.listing || reservation.listing.provider.toString() !== req.user.id){
      return res.status(403).json({
        success: false,
        message: "You cannot verify this reservation",
      });
    }

    const storedCode = Buffer.from(reservation.pickupCode, "utf8");
    const submittedCode = Buffer.from(pickupCode, "utf8");
    if (
      storedCode.length !== submittedCode.length ||
      !crypto.timingSafeEqual(storedCode, submittedCode)
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid pickup code",
      });
    }

    //check reservation status
    if (reservation.status === "COLLECTED") {
        return res.status(400).json({
            success: false,
            message: "This reservation has already been collected",
        });
    }

    if (reservation.status === "CANCELLED") {
        return res.status(400).json({
            success: false,
            message: "This reservation was cancelled and cannot be collected",
        });
    }

    if (reservation.status !== "RESERVED") {
        return res.status(400).json({
            success: false,
            message: "Reservation is not available for pickup",
        });
    }

    const listingExpired = !reservation.listing.expiryTime ||
      new Date(reservation.listing.expiryTime).getTime() <= Date.now();
    if (
      listingExpired ||
      ["CANCELLED", "EXPIRED", "COMPLETED"].includes(reservation.listing.status)
    ) {
      return res.status(400).json({
        success: false,
        message: "This reservation has expired or its listing is no longer available for pickup",
      });
    }

    // Atomically transition only a still-reserved pickup to prevent duplicate verification.
    const collectedReservation = await Reservation.findOneAndUpdate(
      { _id: reservation._id, pickupCode, status: "RESERVED" },
      { $set: { status: "COLLECTED", pickupVerifiedAt: new Date() } },
      // { new: true }
      { returnDocument: 'after' }
    ).select("-pickupCode").populate("listing").populate("user", "name email phone");

    if (!collectedReservation) {
      return res.status(400).json({
        success: false,
        message: "Reservation is not available for pickup",
      });
    }

    // If remainingQuantity is 0 and all reservations are COLLECTED, mark listing COMPLETED
    if (reservation.listing) {
      const activeUncollected = await Reservation.countDocuments({
        listing: reservation.listing._id,
        status: "RESERVED",
      });
      const listingDoc = await FoodListing.findById(reservation.listing._id);
      if (listingDoc && listingDoc.remainingQuantity === 0 && activeUncollected === 0) {
        listingDoc.status = "COMPLETED";
        await listingDoc.save();
      }
    }

    await createNotifications([
      {
        recipient: reservation.user,
        title: "Pickup confirmed",
        message: `Your pickup for ${reservation.listing.title} has been confirmed. Thank you for rescuing food.`,
        type: "RESERVATION_COLLECTED",
        relatedReservation: reservation._id,
        relatedListing: reservation.listing._id,
        eventKey: `reservation:${reservation._id}:collected:user`,
      },
      {
        recipient: req.user.id,
        title: "Food collection completed",
        message: `A customer collected ${reservation.listing.title}.`,
        type: "RESERVATION_COLLECTED",
        relatedReservation: reservation._id,
        relatedListing: reservation.listing._id,
        eventKey: `reservation:${reservation._id}:collected:provider`,
      },
    ]);

    res.status(200).json({
        success: true,
        message: "Pickup verified successfully",
        reservation: collectedReservation,
    });
  }
  catch (error) {
    console.error("Verify pickup error:", error.message);

    res.status(500).json({
        success: false,
        message: "Server error",
    });
  }

}
module.exports = {
    createReservation,
    getMyReservations,
    cancelReservation,
    getProviderReservations,
    verifyPickup
}
