const FoodListing = require("../models/FoodListing");

const createListing = async(req,res) => {
    try{
        const{
            title,
            description,
            category,
            quantity,
            pickupLocation,
            expiryTime,
        } = req.body;

        if (
            !title ||
            !description ||
            !category ||
            !quantity ||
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
        const listing = await FoodListing.create({
            title,
            description,
            category,
            quantity,
            remainingQuantity: quantity,
            pickupLocation,
            expiryTime,
            provider: req.user.id,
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
            count: listings.length,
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

//returns a single food listing by its ID
const getListingById = async(req,res) => {
    try{
        const listing = await FoodListing.findById(req.params.id);
        if(!listing){
            return res.status(404).json({
                success:false,
                message:"Food listing not found",
            })
        }
        res.status(200).json({
            success:true,
            message:"Food listing fetched successfully",
            listing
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

module.exports = {
    createListing,
    getListings,
    getListingById
}