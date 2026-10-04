const mongoose = require("mongoose");

const userSchema = new mongoose.Schema(
    {
        name:{
            type:String,
            require:true,
            trim:true
        },
        email:{
            type:String,
            require:true,
            trim:true,
            unique:true
        },
        password:{
            type:String,
            require:true,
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

    },
    {
        timestamps: true,
    }
);

const User = mongoose.model("User", userSchema);
module.exports = User;