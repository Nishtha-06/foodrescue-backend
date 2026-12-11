const requireAdmin = (req, res, next) => {
    if (req.user?.role !== "ADMIN") {
        return res.status(403).json({
            success: false,
            message: "Only administrators can access this resource",
        });
    }

    return next();
};

module.exports = requireAdmin;
