const path = require('path');
const express = require('express');
const cors = require('cors');//Middleware - It allows a frontend running on one port to communicate with a backend running on another port.
require('dotenv').config();

const authRoutes = require('./routes/authRoutes');
const reservationRoutes = require("./routes/reservationRoutes")
const adminRoutes = require("./routes/adminRoutes");
const listingRoutes = require('./routes/listingRoutes');

const connectDB = require("./config/db"); //establishes a connection between our Node.js backend and MongoDB.

connectDB();
const app = express();
const PORT = process.env.PORT || 5000;

app.use(cors());
app.use(express.json()); //This middleware parses incoming JSON request bodies.
app.use('/uploads', express.static(path.join(__dirname, 'uploads'))); //Serving uploaded images

//Health-check API
app.get('/api/health', (req, res) => {
  res.json({
    success: true,
    message: 'FoodRescue API is running',
  });
});

app.use('/api/auth', authRoutes);
app.use("/api/listings", listingRoutes);
app.use("/api/reservations",reservationRoutes)
app.use("/api/admin", adminRoutes);

app.use('/api', (req, res) => {
  res.status(404).json({
    success: false,
    message: 'API route not found',
  });
});

app.use((err, req, res, next) => {
  console.error(err);
  if (err.name === 'MulterError') {
    return res.status(400).json({
      success: false,
      message: err.code === 'LIMIT_FILE_SIZE'
        ? 'File too large. Maximum size is 5MB per image.'
        : err.code === 'LIMIT_FILE_COUNT'
        ? 'Too many files. Maximum 5 images allowed.'
        : `Upload error: ${err.message}`,
    });
  }
  res.status(err.status || 400).json({
    success: false,
    message: err.message || 'Internal server error',
  });
});

app.listen(PORT, () => {
  console.log(`FoodRescue API listening on port ${PORT}`);
});
