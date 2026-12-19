// ==========================================
// EcoFix Backend Server
// ==========================================

const express = require("express");
const cors = require("cors");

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

const notificationRoutes =
  require("./routes/notificationRoutes");

const pushDeviceRoutes =
  require("./routes/pushDeviceRoutes");

const adminRoutes =
  require("./routes/adminRoutes");

const adminReportStatusRoutes =
  require("./routes/adminReportStatusRoutes");

const adminNotificationRoutes =
  require("./routes/adminNotificationRoutes");

const adminFacilityRoutes =
  require("./routes/adminFacilityRoutes");

const adminProfileRoutes =
  require("./routes/adminProfileRoutes");

// ==========================================
// Create Express Application
// ==========================================

const app = express();

const PORT = process.env.PORT || 3000;

// ==========================================
// Web Admin CORS Configuration
// ==========================================

// Local Web Admin development origins.

const allowedAdminOrigins = new Set([
  "http://localhost:5500",
  "http://127.0.0.1:5500"
]);

// Additional Web Admin origins configured
// through environment variables.

const configuredAdminOrigins = (
  process.env.ADMIN_WEB_ORIGINS || ""
)
  .split(",")
  .map(origin => origin.trim())
  .filter(Boolean);

// Only accept valid and exact HTTP/HTTPS origins.

for (const origin of configuredAdminOrigins) {

  try {

    const url = new URL(origin);

    if (
      ["http:", "https:"].includes(url.protocol) &&
      url.origin === origin
    ) {

      allowedAdminOrigins.add(origin);

    } else {

      console.warn(
        "Ignoring invalid ADMIN_WEB_ORIGINS entry."
      );
    }

  } catch {

    console.warn(
      "Ignoring invalid ADMIN_WEB_ORIGINS entry."
    );
  }
}

const adminCorsOptions = {

  origin: (origin, callback) => {

    // Allow non-browser requests such as Postman.
    // Authentication is still required.

    if (!origin) {
      return callback(null, true);
    }

    return callback(
      null,
      allowedAdminOrigins.has(origin)
    );
  },

  methods: [
    "GET",
    "POST",
    "PATCH",
    "PUT",
    "DELETE",
    "OPTIONS"
  ],

  allowedHeaders: [
    "Content-Type",
    "Authorization"
  ],

  credentials: false,

  optionsSuccessStatus: 204,

  maxAge: 600
};

// Apply CORS before administrator authentication.

app.use(
  "/api/admin",
  cors(adminCorsOptions)
);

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
// Resident Facilities API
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
// Resident Authentication API
// ==========================================

app.use(
  "/api/auth",
  authRoutes
);

// ==========================================
// Resident Reports API
// ==========================================

app.use(
  "/api/reports",
  reportRoutes
);

// ==========================================
// Resident Dashboard API
// ==========================================

app.use(
  "/api/dashboard",
  dashboardRoutes
);

// ==========================================
// Resident Notifications API
// ==========================================

app.use(
  "/api/notifications",
  notificationRoutes
);

// ==========================================
// Resident Push Device API
// ==========================================

app.use(
  "/api/push-devices",
  pushDeviceRoutes
);

// ==========================================
// Administrator Report Status API
// ==========================================

app.use(
  "/api/admin",
  adminReportStatusRoutes
);

// ==========================================
// Administrator Notifications API
// ==========================================

app.use(
  "/api/admin/notifications",
  adminNotificationRoutes
);

// ==========================================
// Administrator Facilities API
// ==========================================

app.use(
  "/api/admin/facilities",
  adminFacilityRoutes
);

// ==========================================
// Administrator Profile API
// ==========================================

app.use(
  "/api/admin/profile",
  adminProfileRoutes
);

// ==========================================
// General Administrator API
// ==========================================

app.use(
  "/api/admin",
  adminRoutes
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

  console.log(
    `Admin CORS origins configured: ${allowedAdminOrigins.size}`
  );
});