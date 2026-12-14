// Imagine your FoodRescue database is newly created and has no users.
// - A normal user can register through the signup page.
// - A Provider can register through the signup page.
// - But Admin accounts should not be created through public signup because anyone could register as Admin.

// So we create the first Admin directly using a seed script.
require("dotenv").config();

const bcrypt = require("bcryptjs");
const mongoose = require("mongoose");
const connectDB = require("../config/db");
const User = require("../models/User");

const seedAdmin = async () => {
    const config = {
        name: process.env.ADMIN_NAME?.trim(),
        email: process.env.ADMIN_EMAIL?.trim().toLowerCase(),
        password: process.env.ADMIN_PASSWORD,
        phone: process.env.ADMIN_PHONE?.trim(),
        location: process.env.ADMIN_LOCATION?.trim(),
    };
    const missing = Object.entries(config)
        .filter(([, value]) => !value)
        .map(([key]) => `ADMIN_${key.toUpperCase()}`);
    if (missing.length) {
        throw new Error(`Missing required environment variables: ${missing.join(", ")}`);
    }
    if (config.password.length < 12) {
        throw new Error("ADMIN_PASSWORD must be at least 12 characters");
    }

    await connectDB();

    const existingAdmin = await User.findOne({ role: "ADMIN" });
    if (existingAdmin) {
        if (existingAdmin.email === config.email) {
            console.log("The configured administrator account already exists; no changes made.");
            return;
        }
        throw new Error("An administrator already exists. Refusing to create another.");
    }

    const existingEmail = await User.findOne({ email: config.email });
    if (existingEmail) {
        throw new Error("ADMIN_EMAIL is already assigned to a non-administrator account.");
    }

    const password = await bcrypt.hash(config.password, 12);
    await User.create({
        ...config,
        password,
        role: "ADMIN",
        accountStatus: "ACTIVE",
    });
    console.log("Administrator account created.");
};

seedAdmin()
    .catch((error) => {
        console.error("Admin seed failed:", error.message);
        process.exitCode = 1;
    })
    .finally(async () => {
        if (mongoose.connection.readyState) await mongoose.disconnect();
    });
