// purpose: verify the jwt token and protects authenticated routes
const jwt = require("jsonwebtoken");
const auth = (req,res,next) => {
    try{
        const authHeader = req.headers.authorization;
        if(!authHeader) {
            return res.status(401).json({
                success: false,
                message: "Authorization token is required",
            });
        }
        const token = authHeader.startsWith("Bearer ") ? authHeader.split(" ")[1] : null;

        if(!token) {
            return res.status(401).json({
                success: false,
                message: "Invalid authorization format. Token must be in the format 'Bearer <token>'",
            });
        }

        const decoded = jwt.verify(token,process.env.JWT_SECRET);

        req.user = decoded;
        next(); // Continue to the next middleware/route.
    }
    catch(error){
        return res.status(401).json({
            success:false,
            message:"Invalid or expired token. Please log in again.",
        })
    }

}

module.exports = auth;