const mongoose = require("mongoose");

const userSchema = new mongoose.Schema(
    {
        name:{
            type:String,
            required:true,
            trim:true
        },
        email:{
            type:String,
            required:true,
            trim:true,
            unique:true
        },
        password:{
            type:String,
            required:true,
        },
        phone: {
            type: String,
            required: true,
            trim: true,
        },

        location: {
            type: String,
            required: true,
            trim: true,
        },

        role: {
            type: String,
            enum: ["USER", "PROVIDER", "ADMIN"],
            default: "USER",
        },

        accountStatus: {
            type: String,
            enum: ["ACTIVE", "BLOCKED"],
            default: "ACTIVE",
        },

    },
    {
        timestamps: true,
    }
);

userSchema.index({ role: 1, createdAt: -1 });

const User = mongoose.model("User", userSchema);
module.exports = User;