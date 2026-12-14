const path = require('path');
const express = require('express');
const cors = require('cors');//Middleware - It allows a frontend running on one port to communicate with a backend running on another port.
require('dotenv').config();

const authRoutes = require('./routes/authRoutes');
const reservationRoutes = require("./routes/reservationRoutes")
const adminRoutes = require("./routes/adminRoutes");
const listingRoutes = require('./routes/listingRoutes');
const reviewRoutes = require('./routes/reviewRoutes');
const notificationRoutes = require('./routes/notificationRoutes');
const { startNotificationScheduler } = require('./utils/notificationScheduler');

const connectDB = require("./config/db"); //establishes a connection between our Node.js backend and MongoDB.


const app = express();
const PORT = process.env.PORT || 5000;

const allowedOrigins = [
  "http://localhost:5173",
  "https://foodrescue-frontend-vercel.vercel.app",
];

app.use(
  cors({
    origin: (origin, callback) => {
      // Allow requests without an Origin header (e.g. server-to-server).
      if (!origin || allowedOrigins.includes(origin)) {
        return callback(null, true);
      }

      return callback(new Error("Not allowed by CORS"));
    },
  })
);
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
app.use("/api/reviews", reviewRoutes);
app.use("/api/notifications", notificationRoutes);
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

// Start the backend only after MongoDB connects successfully.
const startServer = async () => {
  await connectDB();

  app.listen(PORT, () => {
    console.log(`FoodRescue API listening on port ${PORT}`);
    startNotificationScheduler();
  });
};

startServer();