
const express = require("express");
require("dotenv").config();

// ==========================================
// Import Routes
// ==========================================

const facilityRoutes =
  require("./routes/facilityRoutes");

const authRoutes =
  require("./routes/authRoutes");

const reportRoutes =
  require("./routes/reportRoutes");

const dashboardRoutes =
  require("./routes/dashboardRoutes");

const profileImageRoutes =
  require("./routes/profileImageRoutes");

// NEW: Notification routes.
const notificationRoutes =
  require("./routes/notificationRoutes");

// ==========================================
// Create Express Application
// ==========================================

const app = express();

const PORT = process.env.PORT || 3000;

// ==========================================
// Middleware
// ==========================================

app.use(express.json());

// ==========================================
// Health Check API
// ==========================================

app.get("/api/health", (req, res) => {
  res.status(200).json({
    success: true,
    message: "EcoFix Backend is running!"
  });
});

// ==========================================
// Facilities API
// ==========================================

app.use(
  "/api/facilities",
  facilityRoutes
);

// ==========================================
// Profile Picture API
// ==========================================

app.use(
  "/api/auth/profile/image",
  profileImageRoutes
);

// ==========================================
// Authentication API
// ==========================================

app.use(
  "/api/auth",
  authRoutes
);

// ==========================================
// Reports API
// ==========================================

app.use(
  "/api/reports",
  reportRoutes
);

// ==========================================
// Dashboard Statistics API
// ==========================================

app.use(
  "/api/dashboard",
  dashboardRoutes
);

// ==========================================
// Notifications API (NEW)
// ==========================================

app.use(
  "/api/notifications",
  notificationRoutes
);

// ==========================================
// Handle Unknown API Routes
// ==========================================

app.use((req, res) => {
  res.status(404).json({
    success: false,
    message: "API endpoint not found"
  });
});

// ==========================================
// Start Backend Server
// ==========================================

app.listen(PORT, () => {
  console.log(
    `EcoFix Backend running on port ${PORT}`
  );
});
