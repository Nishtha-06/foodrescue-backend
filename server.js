// Starts the FoodRescue API server and provides its basic health check.
const express = require('express');
const cors = require('cors');
require('dotenv').config();

const authRoutes = require('./routes/authRoutes');
const reservationRoutes = require("./routes/reservationRoutes")
const connectDB = require("./config/db");

connectDB();
const app = express();
const PORT = process.env.PORT || 5000;
const listingRoutes = require('./routes/listingRoutes');

app.use(cors());
app.use(express.json());

app.get('/api/health', (req, res) => {
  res.json({
    success: true,
    message: 'FoodRescue API is running',
  });
});

app.use('/api/auth', authRoutes);
app.use("/api/listings", listingRoutes);
app.use("/api/reservations",reservationRoutes)

app.use('/api', (req, res) => {
  res.status(404).json({
    success: false,
    message: 'API route not found',
  });
});

app.use((err, req, res, next) => {
  console.error(err);
  res.status(err.status || 500).json({
    success: false,
    message: err.message || 'Internal server error',
  });
});

app.listen(PORT, () => {
  console.log(`FoodRescue API listening on port ${PORT}`);
});
