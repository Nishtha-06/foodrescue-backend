// Purpose: Defines authentication-related API routes for FoodRescue.

const express = require("express");
const { signup,signupProvider,login,getMe } = require("../controllers/authController");
const auth = require("../middleware/auth"); 

const router = express.Router();

router.post("/signup", signup);
router.post("/signup/provider", signupProvider);
router.post("/login", login);
router.get("/me",auth,getMe);

module.exports = router;