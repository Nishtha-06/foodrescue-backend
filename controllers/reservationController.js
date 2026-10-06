// handle creating and managing food reservations.

const Reservation = require("../models/Reservation");
const FoodListing = require("../models/FoodListing");

const createReservation = async (req, res) => {
    try {
      console.log("Reservation body:", req.body);
      const { listingId, quantity } = req.body;
      
      //validate input
      if(!listingId || !quantity){
        return res.status(400).json({
            success: false,
            message: "listingId and quantity are required",
        });
      }

      // only normal users can reserve food
      if (req.user.role !== "USER") {
        return res.status(403).json({
            success : false,
            message : "Only users can reserver food",
        });
      }

      // Find the food listing
      const listing = await FoodListing.findById(listingId);

      if(!listing){
        return res.status(404).json({
            success : false,
            message: "Food listing not found"
        });
      }
      // check whether the food is still available 
      if(
        listing.status !== "AVAILABLE" || listing.remainingQuantity <= 0
      ){
        return res.status(400).json({
            success: false,
            message: "Food is no longer available"
        });
      }

      // check requested quantity
      if(quantity <= 0){
        return res.status(400).json({
            success: false,
            message: "Quantity must be greater than 0",
        })
      }
      if(quantity > listing.remainingQuantity){
        return res.status(400).json({
                success: false,
                message: "Requested quantity is not available",
            });
      }

      //Generate simple pickup code
      const pickupCode = 
      "FR-" + Math.random().toString(36).substring(2,8).toUpperCase();

      // decrease remaining quantity
      listing.remainingQuantity = listing.remainingQuantity - quantity;

      //mark listing fully reserved if nothing remains
      if (listing.remainingQuantity === 0) {
            listing.status = "FULLY_RESERVED";
      }

      await listing.save();

      //create reservation
      const reservation = await Reservation.create({
        user: req.user.id,
        listing:listingId,
        quantity,
        pickupCode
      })

      res.status(201).json({
        success: true,
        message: "Food reserved successfully",
        reservation,
      })
    }
    catch(error){
        console.error("Create reservation error:", error.message);

        res.status(500).json({
            success: false,
            message: "Server error",
        });
    };
    
}

// Returns all reservations made by the logged in user.
const getMyReservations = async(req,res) => {
  try{
    const reservation = await Reservation.find({
      user:req.user.id,
    }).populate("listing") // "Give the actual food listing details instead of only its ID.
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
    }).populate("listing")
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
    const {pickupCode} = req.body;

    if(!pickupCode){
      return res.status(400).json({
          success: false,
          message: "Pickup code is required",
      });
    }

    //only provider can verify pickups
    if (req.user.role !== "PROVIDER") {
        return res.status(403).json({
            success: false,
            message: "Only providers can verify pickups",
        });
    }

    //find the reservation using the pickup code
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
    if(reservation.listing.provider.toString() !== req.user.id){
      return res.status(403).json({
        success: false,
        message: "You cannot verify this reservation",
      });
    }

    //check reservation status
    if (reservation.status !== "RESERVED") {
        return res.status(400).json({
            success: false,
            message: "Reservation is not available for pickup",
        });
    }

    // Mark reservation as collected
    reservation.status = "COLLECTED";

    await reservation.save();

    res.status(200).json({
        success: true,
        message: "Pickup verified successfully",
        reservation,
    })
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
    getProviderReservations,
    verifyPickup
}