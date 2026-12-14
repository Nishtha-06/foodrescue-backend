const FoodListing = require("../models/FoodListing");
const { uploadImageBuffer } = require("../utils/cloudinary");
const { notifyListingUnavailable } = require("../utils/notifications");

const createListing = async(req,res) => {
    try{
        const{
            title,
            description,
            category,
            quantity,
            originalPrice,
            rescuePrice,
            pickupLocation,
            expiryTime,
            mainImage,
            galleryImages,
        } = req.body;

        if (
            !title ||
            !description ||
            !category ||
            !quantity ||
            originalPrice === undefined ||
            rescuePrice === undefined ||
            !pickupLocation ||
            !expiryTime
        ){
            return res.status(400).json({
                success: false,
                message: "All fields are required",
            });
        }
        if(req.user.role != "PROVIDER"){
            return res.status(403).json({
                success:false,
                message:"Only providers can create food listing. ",
            });
        }
        
        if(Number(originalPrice) < 0 || Number(rescuePrice) < 0){
            return res.status(400).json({
                success: false,
                message: "Prices cannot be negative",
            });
        }
        if (Number(rescuePrice) > Number(originalPrice)) {
            return res.status(400).json({
                success: false,
                message: "Rescue price cannot be greater than original price",
            });
        }

        const safeMainImage = typeof mainImage === "string" ? mainImage.trim() : "";
        const safeGallery = Array.isArray(galleryImages)
            ? galleryImages.filter((img) => typeof img === "string" && img.trim())
            : [];
        const finalMainImage = safeMainImage || (safeGallery.length > 0 ? safeGallery[0] : "");

        const listing = await FoodListing.create({
            title,
            description,
            category,
            quantity: Number(quantity),
            remainingQuantity: Number(quantity),
            originalPrice: Number(originalPrice),
            rescuePrice: Number(rescuePrice),
            pickupLocation,
            expiryTime: new Date(expiryTime),
            provider: req.user.id,
            mainImage: finalMainImage,
            galleryImages: safeGallery,
        });

        res.status(201).json({
            success: true,
            message: "Food listing created successfully",
            listing
        });
    }
    catch(error){
        console.error("Create listing error:", error.message);
        res.status(500).json({
            success: false,
            message: "Server error",
        });
    }
}

//returns all currently available food listings.
const getListings = async(req,res) => {
    try{
        const { search, category } = req.query;
        const filter = {
            status: "AVAILABLE",
            remainingQuantity: { $gt: 0 },// greater than 0
            expiryTime: { $gt: new Date() },// not expired till current time
            adminDeactivated: { $ne: true },
        };

        //seach by title or description
        if(search){
            filter.$or = [
                { title: { $regex: search, $options: "i"}}, // i for case-insensitive search 
                { description: { $regex: search, $options: "i"}}, 
            ];
        }

        if(category){ //If the user selected a category, add a category filter.
            filter.category = category; 
        }

        const listings = await FoodListing.find(filter);
        
        const listingsWithPriority = listings.map((listing) => ({
            ...listing.toObject(),
            rescuePriority: calculateResucePriority(
                listing.expiryTime,
                listing.remainingQuantity
            )
        }))

        res.status(200).json({
            success: true,
            listings : listingsWithPriority,
            count: listingsWithPriority.length
        })
    }
    catch(error){
        console.error("Get listings error:", error.message);
        res.status(500).json({
            success: false,
            message: "Server error",
        });
    }
}

// Returns all listings owned by the authenticated provider, including unavailable listings.
const getProviderListings = async(req,res) => {
    try{
        if(req.user.role !== "PROVIDER"){
            return res.status(403).json({
                success: false,
                message: "Only providers can view their listings",
            });
        }

        const listings = await FoodListing.find({ provider: req.user.id })
            .sort({ createdAt: -1 });
        const listingsWithPriority = listings.map((listing) => ({
            ...listing.toObject(),
            rescuePriority: calculateResucePriority(
                listing.expiryTime,
                listing.remainingQuantity
            ),
        }));

        return res.status(200).json({
            success: true,
            count: listingsWithPriority.length,
            listings: listingsWithPriority,
        });
    } catch(error){
        console.error("Get provider listings error:", error.message);
        return res.status(500).json({
            success: false,
            message: "Server error",
        });
    }
}

//returns a single food listing by its ID
const getListingById = async(req,res) => {
    try{
        const listing = await FoodListing.findOne({
            _id: req.params.id,
            adminDeactivated: { $ne: true },
        }).populate("provider", "name phone location");
        if(!listing){
            return res.status(404).json({
                success:false,
                message:"Food listing not found",
            })
        }

        const listingObj = listing.toObject();
        listingObj.rescuePriority = calculateResucePriority(
            listing.expiryTime,
            listing.remainingQuantity
        );

        res.status(200).json({
            success:true,
            message:"Food listing fetched successfully",
            listing: listingObj
        });
    }
    catch(error){
        console.error("Get listing by ID error:", error.message);
        res.status(500).json({
            success: false,
            message: "Server error",
        });
    }
}

const updateListing = async(req,res) => {
    try{
        //only provider can update listings.
        if(req.user.role !== "PROVIDER"){
            return res.status(403).json({
                success: false,
                message: "Only provider can update food listings",
            })
        }

        const {
            title,
            description,
            category,
            quantity,
            originalPrice,
            rescuePrice,
            pickupLocation,
            expiryTime,
            mainImage,
            galleryImages,
        } = req.body;

        //find the listing and make sure it belongs tot his provider
        const listing = await FoodListing.findOne({
            _id: req.params.id,
            provider:req.user.id
        })

        if(!listing){
            return res.status(404).json({
                success: false,
                message: "Food listing not found"
            })
        }

        // do not allow editing a completed/cancelled listing
        if(
            listing.status === "CANCELLED" ||
            listing.status === "COMPLETED" ||
            listing.status === "COLLECTED"
        ){
            return res.status(400).json({
                success: false,
                message: "This listing cannot be updated"
            })
        }

        //Update only the fields that were provided
        if(title !== undefined){
            if(!title.trim()){
                return res.status(400).json({
                    success: false,
                    message: "Title cannot be empty"
                })
            }
            listing.title = title.trim()
        }

        if(description !== undefined){
            if(!description.trim()){
                return res.status(400).json({
                    success: false,
                    message: "Description cannot be empty",
                })
            }
            listing.description = description.trim()
        }

        if(category !== undefined){
            listing.category = category;
        }
        if (pickupLocation !== undefined) {
            if (!pickupLocation.trim()) {
                return res.status(400).json({
                    success: false,
                    message: "Pickup location cannot be empty",
                });
            }
            listing.pickupLocation = pickupLocation.trim();
        }
        if (originalPrice !== undefined) {
            if (Number(originalPrice) < 0) {
                return res.status(400).json({
                    success: false,
                    message: "Original price cannot be negative",
                });
            }

            listing.originalPrice = Number(originalPrice);
        }
        if (rescuePrice !== undefined) {
            if (Number(rescuePrice) < 0) {
                return res.status(400).json({
                    success: false,
                    message: "Rescue price cannot be negative",
                });
            }

            listing.rescuePrice = Number(rescuePrice);
        }

        if(listing.rescuePrice > listing.originalPrice){
            return res.status(400).json({
                success: false,
                message: "Rescue price cannot be greater than original price",
            })
        }

        if (mainImage !== undefined) {
            listing.mainImage = typeof mainImage === "string" ? mainImage.trim() : "";
        }

        if (galleryImages !== undefined) {
            listing.galleryImages = Array.isArray(galleryImages)
                ? galleryImages.filter((img) => typeof img === "string" && img.trim())
                : [];

            if (!listing.mainImage && listing.galleryImages.length > 0) {
                listing.mainImage = listing.galleryImages[0];
            }
        }

        // Handle quantity carefully because some quantity may already be reserved.
        if(quantity !== undefined){
            const newQuantity = Number(quantity);

            if(!Number.isInteger(newQuantity) || newQuantity <= 0){
                return res.status(400).json({
                    success: false,
                    message: "Quantity must be a positive whole number."
                })
            }

            const reservedQuantity =
                listing.quantity - listing.remainingQuantity;

            if (newQuantity < reservedQuantity) {
                return res.status(400).json({
                    success: false,
                    message:
                        "Quantity cannot be less than the quantity already reserved",
                });
            }

            listing.quantity = newQuantity;

            // Preserve already-reserved quantity.
            listing.remainingQuantity =
                newQuantity - reservedQuantity;

            if (listing.remainingQuantity > 0) {
                listing.status = "AVAILABLE";
            } else {
                listing.status = "FULLY_RESERVED";
            }
        }

        if(expiryTime !== undefined){
            const newExpiryTime = new Date(expiryTime)

            if(Number.isNaN(newExpiryTime.getTime())){
                return res.status(400).json({
                    success: false,
                    message: "Invalid expiry time"
                })
            }

            if(newExpiryTime <= new Date()){
                return res.status(400).json({
                    success: false,
                    message: "Expiry time must be in the future."
                })
            }

            listing.expiryTime = newExpiryTime;
        }
        await listing.save();

        return res.status(200).json({
            success: true,
            message: "Food listing updated successfully",
            listing,
        });
        

    }
    catch (error) {
        console.error("Update listing error:", error.message);

        return res.status(500).json({
            success: false,
            message: "Server error",
        });
    }
}

const cancelListing = async(req,res) => {
    try{
        //only providers can cancel listings.
        if(req.user.role !== "PROVIDER"){
            return res.status(403).json({
                success: false,
                message: "Only providers can cancel food listings",
            });
        }

        // Find only a listing owned by this provider.
        const listing = await FoodListing.findOne({
            _id: req.params.id,
            provider: req.user.id,
        });

        if (!listing) {
            return res.status(404).json({
                success: false,
                message: "Food listing not found",
            });
        }

        //prevent cancelling an already cancalled listing.
        if (listing.status === "CANCELLED") {
            return res.status(400).json({
                success: false,
                message: "Food listing is already cancelled",
            });
        }

        // Do not allow cancellation after everything has already been collected/completed.
        if (listing.status === "COLLECTED" || listing.status === "COMPLETED") {
            return res.status(400).json({
                success: false,
                message: "Completed listings cannot be cancelled",
            });
        }

        listing.status = "CANCELLED"

        await listing.save();
        await notifyListingUnavailable(listing, "The provider cancelled this listing.");

        return res.status(200).json({
            success: true,
            message: "Food listing cancelled successfully",
            listing,
        });

    }
    catch (error) {
        console.error("Cancel listing error:", error.message);

        return res.status(500).json({
            success: false,
            message: "Server error",
        });
    }

}

//calculate how urgently a food listing needs to be rescued.
const calculateResucePriority = (expiryTime,remainingQuantity) => {
    const now = new Date();
    const expiry = new Date(expiryTime);

    const hoursLeft = (expiry - now)/(1000*60*60);

    let score = 0;
    if (hoursLeft <= 2) {
        score += 2;
    } else if (hoursLeft <= 6) {
        score += 1;
    }
    // More remaining food means more food needs to be rescued.
    if (remainingQuantity >= 10) {
        score += 2;
    } else if (remainingQuantity >= 5) {
        score += 1;
    }

    if (score >= 3) {
        return "HIGH";
    }

    if (score >= 1) {
        return "MEDIUM";
    }
    return "LOW";
}

// Upload food listing images (Cloudinary with local fallback)
const uploadImages = async (req, res) => {
    try {
        if (req.user.role !== "PROVIDER") {
            return res.status(403).json({
                success: false,
                message: "Only providers can upload food listing images",
            });
        }

        if (!req.files || req.files.length === 0) {
            return res.status(400).json({
                success: false,
                message: "Please choose at least one image file to upload",
            });
        }

        const uploadPromises = req.files.map((file) =>
            uploadImageBuffer(file.buffer, file.originalname)
        );

        const urls = await Promise.all(uploadPromises);

        return res.status(200).json({
            success: true,
            message: "Images uploaded successfully",
            urls,
            images: urls.map((url) => ({ url })),
            count: urls.length,
        });
    } catch (error) {
        console.error("Image upload error:", error);
        return res.status(500).json({
            success: false,
            message: error.message || "Failed to upload images",
        });
    }
};

module.exports = {
    createListing,
    getListings,
    getProviderListings,
    getListingById,
    updateListing,
    cancelListing,
    uploadImages,
}
