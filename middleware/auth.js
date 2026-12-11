const jwt = require("jsonwebtoken");
const User = require("../models/User");

const auth = async (req, res, next) => {
    const authHeader = req.headers.authorization;
    if (!authHeader) {
        return res.status(401).json({
            success: false,
            message: "Authorization token is required",
        });
    }

    const [scheme, token, ...extra] = authHeader.split(" ");
    if (scheme !== "Bearer" || !token || extra.length > 0) {
        return res.status(401).json({
            success: false,
            message: "Invalid authorization format. Token must be in the format 'Bearer <token>'",
        });
    }

    let decoded;
    try {
        decoded = jwt.verify(token, process.env.JWT_SECRET);
    } catch (error) {
        return res.status(401).json({
            success: false,
            message: "Invalid or expired token. Please log in again.",
        });
    }

    if (!decoded.id) {
        return res.status(401).json({
            success: false,
            message: "Invalid or expired token. Please log in again.",
        });
    }

    try {
        const user = await User.findById(decoded.id).select("role accountStatus");
        if (!user || user.role !== decoded.role) {
            return res.status(401).json({
                success: false,
                message: "The account for this token is no longer available.",
            });
        }

        if (user.accountStatus === "BLOCKED") {
            return res.status(403).json({
                success: false,
                message: "This account has been blocked. Contact FoodRescue support.",
            });
        }

        req.user = {
            id: user._id.toString(),
            role: user.role,
        };
        return next();
    } catch (error) {
        console.error("Authentication lookup error:", error.message);
        return res.status(500).json({
            success: false,
            message: "Unable to authenticate this request",
        });
    }
};

module.exports = auth;
