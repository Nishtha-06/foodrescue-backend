// purpose: handle user registarion for foodrescue website.

const bcrypt = require("bcryptjs"); // bcrypt is a library used to securely hash passwords before storing them in the database.
const User = require("../models/User");
const jwt = require("jsonwebtoken"); // jsonwebtoken is a library used to generate and verify JSON Web Tokens (JWTs) for user authentication.

const signup = async(req,res) => {
    try{
        const { name,email,password,phone,location,role} = req.body;

        //check require fields
        if(!name || !email || !password || !phone || !location){
            return res.status(400).json({
                success:false,
                message:"Please provide all required fields"
            });
        }
        if(role && !["USER", "PROVIDER"].includes(role)){
            return res.status(400).json({
                success:false,
                message:"Invalid role"
            });
        }

        //check wherther email already exists
        const existingUser = await User.findOne({email});

        if(existingUser){
            return res.status(409).json({
                success:false,
                message:"Email already registered",
            })
        }
        // Hash password
        const hashedPassword = await bcrypt.hash(password, 10);

        //create user
        const user = await User.create({
            name,
            email,
            password:hashedPassword,
            phone,
            location,
            role:role || "USER"
        });

        res.status(201).json({
            success:true,
            message:"User registered successfully",
            user:{
                id:user._id,
                name:user.name,
                email:user.email,   
                role:user.role,
            }
        })
    }
            
    catch(error){
        console.error("Error during user registration:", error);
        res.status(500).json({
            success:false,
            message:"Internal server error",
        });
    }
    
}

const login = async(req,res) => {
    try {
        const {email,password} = req.body;
        if(!email || !password){
            return res.status(400).json({
                success : false,
                message: "Email and password are required"
            });
        }

        const user = await User.findOne({email});

        if(!user){
            return res.status(401).json({
                success:false,
                message: "Invalid email or password",
            });
        }
        const isPasswordCorrect = await bcrypt.compare(
            password,
            user.password
        );

        if(!isPasswordCorrect){
            return res.status(401).json({
                success:false,
                message:"Invalid email or password",
            })
        }
        
        //a token that the server gives to the user after successful login.
        const token = jwt.sign(  // jwt.sign() creates a JWT.
            //This is called the payload.
            {
                id:user._id,
                role:user.role,
            },
            process.env.JWT_SECRET,
            {
                expiresIn:"1d",// token is valid for 1 day
            }
        )

        res.status(200).json({
            success:true,
            message: "Login successful",
            token,
            user:{
                id: user._id,
                name:user.name,
                email:user.email,
                role:user.role,
            },
        });
        
    }
    catch(error){
        console.error("Error during user login:", error.message);

        res.status(500).json({
            success:false,
            message:"Internal server error",
        });
    }
}

//purpose: returns the currently authenticated user's information based on the JWT token provided in the request headers.

const getMe = async(req,res)=>{
    try{
        const user = await User.findById(req.user.id).select("-password"); // Exclude the password field from the returned user data.

        if(!user){
            return res.status(404).json({
                success:false,
                message: "User not found",
            })
        }
        res.status(200).json({
            success:true,
            user
        })
    }
    catch (error) {
        res.status(500).json({
            success: false,
            message: "Server error",
        });
   }
}

module.exports = {signup,login,getMe};