const bcrypt = require("bcryptjs");
const mongoose = require("mongoose");
const FoodListing = require("../models/FoodListing");
const Reservation = require("../models/Reservation");
const User = require("../models/User");
const { notifyListingUnavailable } = require("../utils/notifications");

const respondWithError = (error, operation, res) => {
    if (error.statusCode) {
        return res.status(error.statusCode).json({
            success: false,
            message: error.message,
        });
    }

    console.error(`${operation} error:`, error.message);
    return res.status(500).json({
        success: false,
        message: "Unable to complete the administrator request",
    });
};

const getPagination = (query) => {
    const page = Number.parseInt(query.page, 10) || 1;
    const limit = Number.parseInt(query.limit, 10) || 20;
    if (page < 1 || limit < 1 || limit > 100) {
        const error = new Error("Page must be positive and limit must be between 1 and 100");
        error.statusCode = 400;
        throw error;
    }
    return { page, limit, skip: (page - 1) * limit };
};

const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const isValidId = (id) => mongoose.isValidObjectId(id);
const publicUser = (user) => ({
    _id: user._id,
    name: user.name,
    email: user.email,
    phone: user.phone,
    location: user.location,
    role: user.role,
    accountStatus: user.accountStatus || "ACTIVE",
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
});

const sanitizeAdminReservation = (reservation) => {
    const { pickupCode, listingProvider, ...safeReservation } = reservation;
    if (safeReservation.user && typeof safeReservation.user === "object") {
        safeReservation.user = { ...safeReservation.user };
        delete safeReservation.user.password;
    }
    if (safeReservation.listing?.provider && typeof safeReservation.listing.provider === "object") {
        safeReservation.listing = { ...safeReservation.listing };
        safeReservation.listing.provider = { ...safeReservation.listing.provider };
        delete safeReservation.listing.provider.password;
    }
    return safeReservation;
};

const getPlatformSummary = async () => {
    const [
        totalUsers,
        totalProviders,
        blockedAccounts,
        totalListings,
        activeListings,
        collectedStats,
        pendingReservations,
        cancelledReservations,
    ] = await Promise.all([
        User.countDocuments({ role: "USER" }),
        User.countDocuments({ role: "PROVIDER", accountStatus: { $ne: "BLOCKED" } }),
        User.countDocuments({ accountStatus: "BLOCKED", role: { $in: ["USER", "PROVIDER"] } }),
        FoodListing.countDocuments(),
        FoodListing.countDocuments({
            status: "AVAILABLE",
            remainingQuantity: { $gt: 0 },
            expiryTime: { $gt: new Date() },
            adminDeactivated: { $ne: true },
        }),
        Reservation.aggregate([
            { $match: { status: "COLLECTED" } },
            {
                $group: {
                    _id: null,
                    orders: { $sum: 1 },
                    rescuedQuantity: { $sum: "$quantity" },
                },
            },
        ]),
        Reservation.countDocuments({ status: "RESERVED" }),
        Reservation.countDocuments({ status: "CANCELLED" }),
    ]);

    const collected = collectedStats[0] || { orders: 0, rescuedQuantity: 0 };
    return {
        totalUsers,
        totalProviders,
        blockedAccounts,
        totalListings,
        activeListings,
        collectedOrders: collected.orders,
        rescuedQuantity: collected.rescuedQuantity,
        pendingReservations,
        cancelledReservations,
    };
};

const getMonthlyAnalytics = async () => {
    const now = new Date();
    const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 11, 1));
    const [reservationRows, accountRows] = await Promise.all([
        Reservation.aggregate([
            { $match: { createdAt: { $gte: start } } },
            {
                $group: {
                    _id: {
                        year: { $year: "$createdAt" },
                        month: { $month: "$createdAt" },
                    },
                    reservations: { $sum: 1 },
                    collectedOrders: {
                        $sum: { $cond: [{ $eq: ["$status", "COLLECTED"] }, 1, 0] },
                    },
                    cancelledOrders: {
                        $sum: { $cond: [{ $eq: ["$status", "CANCELLED"] }, 1, 0] },
                    },
                    rescuedQuantity: {
                        $sum: {
                            $cond: [{ $eq: ["$status", "COLLECTED"] }, "$quantity", 0],
                        },
                    },
                },
            },
        ]),
        User.aggregate([
            {
                $match: {
                    role: { $in: ["USER", "PROVIDER"] },
                    createdAt: { $gte: start },
                },
            },
            {
                $group: {
                    _id: {
                        year: { $year: "$createdAt" },
                        month: { $month: "$createdAt" },
                    },
                    newUsers: {
                        $sum: { $cond: [{ $eq: ["$role", "USER"] }, 1, 0] },
                    },
                    newProviders: {
                        $sum: { $cond: [{ $eq: ["$role", "PROVIDER"] }, 1, 0] },
                    },
                },
            },
        ]),
    ]);

    const reservationsByMonth = new Map(
        reservationRows.map((row) => [`${row._id.year}-${row._id.month}`, row])
    );
    const accountsByMonth = new Map(
        accountRows.map((row) => [`${row._id.year}-${row._id.month}`, row])
    );

    return Array.from({ length: 12 }, (_, index) => {
        const date = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 11 + index, 1));
        const key = `${date.getUTCFullYear()}-${date.getUTCMonth() + 1}`;
        const reservations = reservationsByMonth.get(key) || {};
        const accounts = accountsByMonth.get(key) || {};
        return {
            month: key,
            label: date.toLocaleString("en", { month: "short", timeZone: "UTC" }),
            reservations: reservations.reservations || 0,
            collectedOrders: reservations.collectedOrders || 0,
            cancelledOrders: reservations.cancelledOrders || 0,
            rescuedQuantity: reservations.rescuedQuantity || 0,
            newUsers: accounts.newUsers || 0,
            newProviders: accounts.newProviders || 0,
        };
    });
};

const getCategoryAnalytics = async () => Reservation.aggregate([
    { $match: { status: "COLLECTED" } },
    {
        $lookup: {
            from: FoodListing.collection.name,
            localField: "listing",
            foreignField: "_id",
            as: "listing",
        },
    },
    { $unwind: "$listing" },
    {
        $group: {
            _id: { $ifNull: ["$listing.category", "Uncategorized"] },
            collectedOrders: { $sum: 1 },
            rescuedQuantity: { $sum: "$quantity" },
        },
    },
    { $sort: { rescuedQuantity: -1, _id: 1 } },
]);

const getProviderAnalytics = async () => Reservation.aggregate([
    { $match: { status: "COLLECTED" } },
    {
        $lookup: {
            from: FoodListing.collection.name,
            localField: "listing",
            foreignField: "_id",
            as: "listing",
        },
    },
    { $unwind: "$listing" },
    {
        $group: {
            _id: "$listing.provider",
            collectedOrders: { $sum: 1 },
            rescuedQuantity: { $sum: "$quantity" },
        },
    },
    {
        $lookup: {
            from: User.collection.name,
            localField: "_id",
            foreignField: "_id",
            as: "provider",
        },
    },
    { $unwind: { path: "$provider", preserveNullAndEmptyArrays: true } },
    {
        $project: {
            providerId: "$_id",
            name: { $ifNull: ["$provider.name", "Former provider"] },
            email: { $ifNull: ["$provider.email", ""] },
            collectedOrders: 1,
            rescuedQuantity: 1,
        },
    },
    { $sort: { rescuedQuantity: -1, collectedOrders: -1 } },
    { $limit: 10 },
]);

const getDashboard = async (req, res) => {
    try {
        const [summary, recentReservations, recentListings, monthly, categories] =
            await Promise.all([
                getPlatformSummary(),
                Reservation.find()
                    .select("-pickupCode")
                    .sort({ createdAt: -1 })
                    .limit(8)
                    .populate("user", "name email")
                    .populate("listing", "title category rescuePrice provider")
                    .populate({ path: "listing", populate: { path: "provider", select: "name" } })
                    .lean(),
                FoodListing.find()
                    .sort({ createdAt: -1 })
                    .limit(6)
                    .populate("provider", "name email")
                    .lean(),
                getMonthlyAnalytics(),
                getCategoryAnalytics(),
            ]);

        const reservations = recentReservations.map((reservation) => {
            const price = reservation.rescuePrice ?? reservation.listing?.rescuePrice ?? 0;

            return {
                ...reservation,
                unitRescuePrice: price,
                estimatedAmount: price * reservation.quantity,
            };
        });

        return res.status(200).json({
            success: true,
            summary,
            recentReservations: reservations,
            recentListings,
            monthly,
            categories,
            amountNote: "Reservation amounts use the listing's current rescue price; historical prices are not stored.",
        });
    } catch (error) {
        return respondWithError(error, "Get admin dashboard", res);
    }
};

const listUsers = async (req, res) => {
    try {
        const { page, limit, skip } = getPagination(req.query);
        const filter = { role: { $in: ["USER", "PROVIDER"] } };
        if (req.query.role) {
            if (!["USER", "PROVIDER"].includes(req.query.role)) {
                return res.status(400).json({ success: false, message: "Role filter must be USER or PROVIDER" });
            }
            filter.role = req.query.role;
        }
        if (req.query.status) {
            if (!["ACTIVE", "BLOCKED"].includes(req.query.status)) {
                return res.status(400).json({ success: false, message: "Status filter must be ACTIVE or BLOCKED" });
            }
            filter.accountStatus = req.query.status === "ACTIVE"
                ? { $ne: "BLOCKED" }
                : "BLOCKED";
        }
        if (req.query.search?.trim()) {
            const search = new RegExp(escapeRegex(req.query.search.trim()), "i");
            filter.$or = [{ name: search }, { email: search }, { phone: search }, { location: search }];
        }

        const [users, total] = await Promise.all([
            User.find(filter)
                .select("name email phone location role accountStatus createdAt updatedAt")
                .sort({ createdAt: -1 })
                .skip(skip)
                .limit(limit)
                .lean(),
            User.countDocuments(filter),
        ]);
        return res.status(200).json({
            success: true,
            users: users.map(publicUser),
            pagination: { page, limit, total, pages: Math.ceil(total / limit) },
        });
    } catch (error) {
        return respondWithError(error, "List admin users", res);
    }
};

const getUser = async (req, res) => {
    try {
        if (!isValidId(req.params.id)) {
            return res.status(404).json({ success: false, message: "Account not found" });
        }
        const user = await User.findById(req.params.id)
            .select("name email phone location role accountStatus createdAt updatedAt")
            .lean();
        if (!user || !["USER", "PROVIDER"].includes(user.role)) {
            return res.status(404).json({ success: false, message: "Account not found" });
        }
        return res.status(200).json({ success: true, user: publicUser(user) });
    } catch (error) {
        return respondWithError(error, "Get admin user", res);
    }
};

const updateAccountStatus = async (req, res) => {
    try {
        const { accountStatus } = req.body;
        if (!["ACTIVE", "BLOCKED"].includes(accountStatus)) {
            return res.status(400).json({
                success: false,
                message: "Account status must be ACTIVE or BLOCKED",
            });
        }
        if (!isValidId(req.params.id)) {
            return res.status(404).json({ success: false, message: "Account not found" });
        }
        if (req.params.id === req.user.id) {
            return res.status(400).json({ success: false, message: "Administrators cannot block their own account" });
        }

        const user = await User.findOne({
            _id: req.params.id,
            role: { $in: ["USER", "PROVIDER"] },
        });
        if (!user) {
            return res.status(404).json({ success: false, message: "Account not found" });
        }
        user.accountStatus = accountStatus;
        await user.save();
        return res.status(200).json({
            success: true,
            message: accountStatus === "BLOCKED" ? "Account blocked successfully" : "Account reactivated successfully",
            user: publicUser(user),
        });
    } catch (error) {
        return respondWithError(error, "Update account status", res);
    }
};

const getProviderListingStats = async (providerIds) => {
    const listings = await FoodListing.find({ provider: { $in: providerIds } })
        .select("_id provider")
        .lean();
    const listingIdsByProvider = new Map(providerIds.map((id) => [id.toString(), []]));
    for (const listing of listings) {
        listingIdsByProvider.get(listing.provider.toString())?.push(listing._id);
    }
    const listingIds = listings.map((listing) => listing._id);
    const reservationStats = listingIds.length
        ? await Reservation.aggregate([
            { $match: { listing: { $in: listingIds } } },
            {
                $group: {
                    _id: "$listing",
                    total: { $sum: 1 },
                    collected: { $sum: { $cond: [{ $eq: ["$status", "COLLECTED"] }, 1, 0] } },
                },
            },
        ])
        : [];
    const reservationsByListing = new Map(reservationStats.map((row) => [row._id.toString(), row]));
    return providerIds.map((id) => {
        const providerListingIds = listingIdsByProvider.get(id.toString()) || [];
        return {
            providerId: id.toString(),
            listingCount: providerListingIds.length,
            reservationsCount: providerListingIds.reduce(
                (sum, listingId) => sum + (reservationsByListing.get(listingId.toString())?.total || 0),
                0
            ),
            collectedOrders: providerListingIds.reduce(
                (sum, listingId) => sum + (reservationsByListing.get(listingId.toString())?.collected || 0),
                0
            ),
        };
    });
};

const listProviders = async (req, res) => {
    try {
        const { page, limit, skip } = getPagination(req.query);
        const filter = { role: "PROVIDER" };
        if (req.query.status) {
            if (!["ACTIVE", "BLOCKED"].includes(req.query.status)) {
                return res.status(400).json({ success: false, message: "Status filter must be ACTIVE or BLOCKED" });
            }
            filter.accountStatus = req.query.status === "ACTIVE"
                ? { $ne: "BLOCKED" }
                : "BLOCKED";
        }
        if (req.query.search?.trim()) {
            const search = new RegExp(escapeRegex(req.query.search.trim()), "i");
            filter.$or = [{ name: search }, { email: search }, { phone: search }, { location: search }];
        }

        const [providers, total] = await Promise.all([
            User.find(filter)
                .select("name email phone location role accountStatus createdAt updatedAt")
                .sort({ createdAt: -1 })
                .skip(skip)
                .limit(limit)
                .lean(),
            User.countDocuments(filter),
        ]);
        const stats = await getProviderListingStats(providers.map((provider) => provider._id));
        const statsById = new Map(stats.map((item) => [item.providerId, item]));
        return res.status(200).json({
            success: true,
            providers: providers.map((provider) => ({
                ...publicUser(provider),
                listingCount: statsById.get(provider._id.toString())?.listingCount || 0,
                reservationsCount: statsById.get(provider._id.toString())?.reservationsCount || 0,
                collectedOrders: statsById.get(provider._id.toString())?.collectedOrders || 0,
            })),
            pagination: { page, limit, total, pages: Math.ceil(total / limit) },
        });
    } catch (error) {
        return respondWithError(error, "List providers", res);
    }
};

const getProvider = async (req, res) => {
    try {
        if (!isValidId(req.params.id)) {
            return res.status(404).json({ success: false, message: "Provider not found" });
        }
        const provider = await User.findOne({ _id: req.params.id, role: "PROVIDER" })
            .select("name email phone location role accountStatus createdAt updatedAt")
            .lean();
        if (!provider) {
            return res.status(404).json({ success: false, message: "Provider not found" });
        }
        const listings = await FoodListing.find({ provider: provider._id }).sort({ createdAt: -1 }).lean();
        const stats = await getProviderListingStats([provider._id]);
        const listingIds = listings.map((listing) => listing._id);
        const reservations = listingIds.length
            ? await Reservation.find({ listing: { $in: listingIds } })
                .select("-pickupCode")
                .sort({ createdAt: -1 })
                .limit(50)
                .populate("user", "name email")
                .populate("listing", "title category rescuePrice")
                .lean()
            : [];
        return res.status(200).json({
            success: true,
            provider: {
                ...publicUser(provider),
                ...(stats[0] || { listingCount: 0, reservationsCount: 0, collectedOrders: 0 }),
                listings,
                reservations: reservations.map((reservation) => {
                    const price = reservation.rescuePrice ?? reservation.listing?.rescuePrice ?? 0;

                    return {
                        ...reservation,
                        unitRescuePrice: price,
                        estimatedAmount: price * reservation.quantity,
                    };
                }),
            },
        });
    } catch (error) {
        return respondWithError(error, "Get provider details", res);
    }
};

const listListings = async (req, res) => {
    try {
        const { page, limit, skip } = getPagination(req.query);
        const conditions = [];
        if (req.query.search?.trim()) {
            const search = new RegExp(escapeRegex(req.query.search.trim()), "i");
            conditions.push({ $or: [{ title: search }, { description: search }, { category: search }] });
        }
        if (req.query.category) conditions.push({ category: req.query.category });
        if (req.query.providerId) {
            if (!isValidId(req.query.providerId)) {
                return res.status(400).json({ success: false, message: "Provider filter is invalid" });
            }
            conditions.push({ provider: new mongoose.Types.ObjectId(req.query.providerId) });
        }
        const availability = req.query.availability;
        const now = new Date();
        if (availability === "ACTIVE") {
            conditions.push({
                status: "AVAILABLE",
                remainingQuantity: { $gt: 0 },
                expiryTime: { $gt: now },
                adminDeactivated: { $ne: true },
            });
        } else if (availability === "EXPIRED") {
            conditions.push({
                $or: [{ status: "EXPIRED" }, { expiryTime: { $lte: now }, status: { $nin: ["CANCELLED", "COMPLETED"] } }],
            });
        } else if (availability === "INACTIVE") {
            conditions.push({
                $or: [
                    { adminDeactivated: true },
                    { status: { $in: ["CANCELLED", "COMPLETED", "FULLY_RESERVED"] } },
                    { remainingQuantity: { $lte: 0 } },
                ],
            });
        } else if (availability && availability !== "ALL") {
            return res.status(400).json({ success: false, message: "Availability filter is invalid" });
        }
        const filter = conditions.length ? { $and: conditions } : {};
        const sortOrder = req.query.sort === "oldest" ? 1 : -1;
        const [listings, total, categories] = await Promise.all([
            FoodListing.find(filter)
                .sort({ createdAt: sortOrder })
                .skip(skip)
                .limit(limit)
                .populate("provider", "name email")
                .lean(),
            FoodListing.countDocuments(filter),
            FoodListing.distinct("category"),
        ]);
        return res.status(200).json({
            success: true,
            listings,
            categories: categories.sort((left, right) => left.localeCompare(right)),
            pagination: { page, limit, total, pages: Math.ceil(total / limit) },
        });
    } catch (error) {
        return respondWithError(error, "List admin listings", res);
    }
};

const getListing = async (req, res) => {
    try {
        if (!isValidId(req.params.id)) {
            return res.status(404).json({ success: false, message: "Listing not found" });
        }
        const listing = await FoodListing.findById(req.params.id).populate("provider", "name email phone location");
        if (!listing) {
            return res.status(404).json({ success: false, message: "Listing not found" });
        }
        const [reservationCount, collectedOrders] = await Promise.all([
            Reservation.countDocuments({ listing: listing._id }),
            Reservation.countDocuments({ listing: listing._id, status: "COLLECTED" }),
        ]);
        return res.status(200).json({
            success: true,
            listing: { ...listing.toObject(), reservationCount, collectedOrders },
        });
    } catch (error) {
        return respondWithError(error, "Get admin listing", res);
    }
};

const updateListingModeration = async (req, res) => {
    try {
        const { isActive, reason } = req.body;
        if (typeof isActive !== "boolean") {
            return res.status(400).json({ success: false, message: "isActive must be a boolean" });
        }
        const cleanReason = typeof reason === "string" ? reason.trim() : "";
        if (!isActive && !cleanReason) {
            return res.status(400).json({ success: false, message: "A reason is required to deactivate a listing" });
        }
        if (cleanReason.length > 500) {
            return res.status(400).json({ success: false, message: "Reason must be 500 characters or fewer" });
        }
        if (!isValidId(req.params.id)) {
            return res.status(404).json({ success: false, message: "Listing not found" });
        }
        const listing = await FoodListing.findById(req.params.id);
        if (!listing) {
            return res.status(404).json({ success: false, message: "Listing not found" });
        }

        listing.adminDeactivated = !isActive;
        listing.adminDeactivationReason = isActive ? "" : cleanReason;
        await listing.save();
        if (!isActive) await notifyListingUnavailable(listing, `An administrator made this listing unavailable: ${cleanReason}`);
        return res.status(200).json({
            success: true,
            message: isActive ? "Listing reactivated successfully" : "Listing deactivated successfully",
            listing,
        });
    } catch (error) {
        return respondWithError(error, "Update listing moderation", res);
    }
};

const buildReservationMatch = (query) => {
    const match = {};
    if (query.status && query.status !== "ALL") {
        if (!["RESERVED", "COLLECTED", "CANCELLED"].includes(query.status)) {
            const error = new Error("Reservation status filter is invalid");
            error.statusCode = 400;
            throw error;
        }
        match.status = query.status;
    }
    if (query.customerId) {
        if (!isValidId(query.customerId)) {
            const error = new Error("Customer filter is invalid");
            error.statusCode = 400;
            throw error;
        }
        match.user = new mongoose.Types.ObjectId(query.customerId);
    }
    if (query.startDate || query.endDate) {
        const createdAt = {};
        if (query.startDate) {
            const startDate = new Date(query.startDate);
            if (Number.isNaN(startDate.getTime())) {
                const error = new Error("Start date is invalid");
                error.statusCode = 400;
                throw error;
            }
            startDate.setUTCHours(0, 0, 0, 0);
            createdAt.$gte = startDate;
        }
        if (query.endDate) {
            const endDate = new Date(query.endDate);
            if (Number.isNaN(endDate.getTime())) {
                const error = new Error("End date is invalid");
                error.statusCode = 400;
                throw error;
            }
            endDate.setUTCHours(23, 59, 59, 999);
            createdAt.$lte = endDate;
        }
        if (createdAt.$gte && createdAt.$lte && createdAt.$gte > createdAt.$lte) {
            const error = new Error("Start date must not be after end date");
            error.statusCode = 400;
            throw error;
        }
        match.createdAt = createdAt;
    }
    return match;
};

const getReservationPipeline = (match, query) => {
    const pipeline = [
        { $match: match },
        {
            $lookup: {
                from: User.collection.name,
                localField: "user",
                foreignField: "_id",
                as: "user",
            },
        },
        { $unwind: { path: "$user", preserveNullAndEmptyArrays: true } },
        {
            $lookup: {
                from: FoodListing.collection.name,
                localField: "listing",
                foreignField: "_id",
                as: "listing",
            },
        },
        { $unwind: { path: "$listing", preserveNullAndEmptyArrays: true } },
    ];

    if (query.providerId) {
        if (!isValidId(query.providerId)) {
            const error = new Error("Provider filter is invalid");
            error.statusCode = 400;
            throw error;
        }
        pipeline.push({ $match: { "listing.provider": new mongoose.Types.ObjectId(query.providerId) } });
    }
    pipeline.push(
        {
            $lookup: {
                from: User.collection.name,
                localField: "listing.provider",
                foreignField: "_id",
                as: "listingProvider",
            },
        },
        { $unwind: { path: "$listingProvider", preserveNullAndEmptyArrays: true } },
        { $set: { "listing.provider": "$listingProvider" } }
    );
    if (query.search?.trim()) {
        const searchText = query.search.trim();
        const search = new RegExp(escapeRegex(searchText), "i");
        const orConditions = [
            { "user.name": search },
            { "user.email": search },
            { "listing.title": search },
        ];
        if (isValidId(searchText)) orConditions.push({ _id: new mongoose.Types.ObjectId(searchText) });
        pipeline.push({ $match: { $or: orConditions } });
    }
    pipeline.push({
        $addFields: {
            unitRescuePrice: {
                $ifNull: ["$rescuePrice", { $ifNull: ["$listing.rescuePrice", 0] }],
            },
            estimatedAmount: {
                $multiply: [
                    "$quantity",
                    { $ifNull: ["$rescuePrice", { $ifNull: ["$listing.rescuePrice", 0] }] },
                ],
            },
        },
    });
    return pipeline;
};

const listReservations = async (req, res) => {
    try {
        const { page, limit, skip } = getPagination(req.query);
        const match = buildReservationMatch(req.query);
        const basePipeline = getReservationPipeline(match, req.query);
        const direction = req.query.sort === "oldest" ? 1 : -1;
        const [result] = await Reservation.aggregate([
            ...basePipeline,
            {
                $facet: {
                    reservations: [
                        { $sort: { createdAt: direction } },
                        { $skip: skip },
                        { $limit: limit },
                        {
                            $project: {
                                pickupCode: 0,
                                "user.password": 0,
                                "listing.provider.password": 0,
                                listingProvider: 0,
                            },
                        },
                    ],
                    total: [{ $count: "count" }],
                },
            },
        ]);
        const total = result?.total?.[0]?.count || 0;
        return res.status(200).json({
            success: true,
            reservations: (result?.reservations || []).map(sanitizeAdminReservation),
            amountNote: "Reservation amounts use the listing's current rescue price; historical prices are not stored.",
            pagination: { page, limit, total, pages: Math.ceil(total / limit) },
        });
    } catch (error) {
        return respondWithError(error, "List admin reservations", res);
    }
};

const getReservation = async (req, res) => {
    try {
        if (!isValidId(req.params.id)) {
            return res.status(404).json({ success: false, message: "Reservation not found" });
        }
        const reservation = await Reservation.findById(req.params.id)
            .select("-pickupCode")
            .populate("user", "name email phone location")
            .populate({
                path: "listing",
                select: "title category quantity rescuePrice pickupLocation expiryTime provider",
                populate: { path: "provider", select: "name email phone location" },
            })
            .lean();
        if (!reservation) {
            return res.status(404).json({ success: false, message: "Reservation not found" });
        }
        const unitRescuePrice =
            reservation.rescuePrice ?? reservation.listing?.rescuePrice ?? 0;

        return res.status(200).json({
            success: true,
            reservation: {
                ...reservation,
                unitRescuePrice,
                estimatedAmount: unitRescuePrice * reservation.quantity,
            },
            amountNote: "Reservation amount uses the saved rescue price at booking time. Older reservations without a saved price use the listing's current rescue price.",
        });
    } catch (error) {
        return respondWithError(error, "Get admin reservation", res);
    }
};

const getAnalyticsOverview = async (req, res) => {
    try {
        const summary = await getPlatformSummary();
        return res.status(200).json({ success: true, summary });
    } catch (error) {
        return respondWithError(error, "Get analytics overview", res);
    }
};

const getAnalyticsMonthly = async (req, res) => {
    try {
        return res.status(200).json({ success: true, months: await getMonthlyAnalytics() });
    } catch (error) {
        return respondWithError(error, "Get monthly analytics", res);
    }
};

const getAnalyticsCategories = async (req, res) => {
    try {
        return res.status(200).json({ success: true, categories: await getCategoryAnalytics() });
    } catch (error) {
        return respondWithError(error, "Get category analytics", res);
    }
};

const getAnalyticsProviders = async (req, res) => {
    try {
        return res.status(200).json({ success: true, providers: await getProviderAnalytics() });
    } catch (error) {
        return respondWithError(error, "Get provider analytics", res);
    }
};

const getProfile = async (req, res) => {
    try {
        const user = await User.findOne({ _id: req.user.id, role: "ADMIN" })
            .select("name email phone location role accountStatus createdAt")
            .lean();
        if (!user) {
            return res.status(404).json({ success: false, message: "Administrator account not found" });
        }
        return res.status(200).json({ success: true, profile: publicUser(user) });
    } catch (error) {
        return respondWithError(error, "Get admin profile", res);
    }
};

const updateProfile = async (req, res) => {
    try {
        const allowed = ["name", "email", "phone", "location"];
        const fields = Object.keys(req.body || {});
        if (!fields.length || fields.some((field) => !allowed.includes(field))) {
            return res.status(400).json({
                success: false,
                message: "Only name, email, phone, and location can be updated",
            });
        }
        for (const field of fields) {
            if (typeof req.body[field] !== "string" || !req.body[field].trim()) {
                return res.status(400).json({ success: false, message: `${field} must be a non-empty string` });
            }
        }

        const user = await User.findOne({ _id: req.user.id, role: "ADMIN" });
        if (!user) {
            return res.status(404).json({ success: false, message: "Administrator account not found" });
        }
        for (const field of fields) user[field] = req.body[field].trim();
        if (fields.includes("email")) user.email = user.email.toLowerCase();
        await user.save();
        return res.status(200).json({
            success: true,
            message: "Profile updated successfully",
            profile: publicUser(user),
        });
    } catch (error) {
        if (error.code === 11000) {
            return res.status(409).json({ success: false, message: "That email address is already in use" });
        }
        return respondWithError(error, "Update admin profile", res);
    }
};

const updatePassword = async (req, res) => {
    try {
        const { currentPassword, newPassword } = req.body || {};
        if (typeof currentPassword !== "string" || !currentPassword) {
            return res.status(400).json({ success: false, message: "Current password is required" });
        }
        if (typeof newPassword !== "string" || newPassword.length < 12) {
            return res.status(400).json({ success: false, message: "New password must be at least 12 characters" });
        }
        if (currentPassword === newPassword) {
            return res.status(400).json({ success: false, message: "New password must differ from the current password" });
        }
        const user = await User.findOne({ _id: req.user.id, role: "ADMIN" });
        if (!user) {
            return res.status(404).json({ success: false, message: "Administrator account not found" });
        }
        const validPassword = await bcrypt.compare(currentPassword, user.password);
        if (!validPassword) {
            return res.status(401).json({ success: false, message: "Current password is incorrect" });
        }
        user.password = await bcrypt.hash(newPassword, 12);
        await user.save();
        return res.status(200).json({ success: true, message: "Password updated successfully" });
    } catch (error) {
        return respondWithError(error, "Update admin password", res);
    }
};

module.exports = {
    getDashboard,
    listUsers,
    getUser,
    updateAccountStatus,
    listProviders,
    getProvider,
    listListings,
    getListing,
    updateListingModeration,
    listReservations,
    getReservation,
    getAnalyticsOverview,
    getAnalyticsMonthly,
    getAnalyticsCategories,
    getAnalyticsProviders,
    getProfile,
    updateProfile,
    updatePassword,
};
