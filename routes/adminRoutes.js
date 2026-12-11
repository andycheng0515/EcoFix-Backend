
const express = require("express");
const router = express.Router();

const fs = require("node:fs/promises");
const path = require("node:path");

const db = require("../config/firebase");

const verifyAdmin =
  require("../middleware/verifyAdmin");

const imageStorage =
  require("../services/imageStorage");

const {
  FieldPath
} = require("firebase-admin/firestore");

// ==========================================
// Configuration
// ==========================================

const uploadsDir = path.join(
  __dirname,
  "..",
  "uploads"
);

const defaultPageSize = 25;
const maxPageSize = 100;

const malaysiaOffset =
  8 * 60 * 60 * 1000;

const oneDay =
  24 * 60 * 60 * 1000;

const mimeTypes = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp"
};

// ==========================================
// Protect All Administrator Routes
// ==========================================

router.use(verifyAdmin);

router.use((req, res, next) => {
  res.set("Cache-Control", "private, no-store");
  next();
});

// ==========================================
// Helper: Validate Report ID
// ==========================================

function isValidReportId(id) {
  return (
    typeof id === "string" &&
    /^[A-Za-z0-9_-]{1,128}$/.test(id)
  );
}

// ==========================================
// Helper: Format Firestore Timestamp
// ==========================================

function formatTimestamp(value) {

  if (!value || typeof value.toDate !== "function") {
    return null;
  }

  const date = value.toDate();

  return Number.isFinite(date.getTime())
    ? date.toISOString()
    : null;
}

// ==========================================
// Helper: Malaysia Date
// ==========================================

function malaysiaDateKey(date) {

  return new Date(
    date.getTime() + malaysiaOffset
  )
    .toISOString()
    .slice(0, 10);
}

// ==========================================
// Helper: Validate Cloudinary Image ID
// ==========================================

function isValidCloudImageId(publicId) {

  return (
    typeof publicId === "string" &&
    /^ecofix_reports\/[0-9a-f-]{36}$/.test(publicId)
  );
}

// ==========================================
// Helper: Format Administrator Report
// ==========================================

function formatAdminReport(doc) {

  const data = doc.data();

  const hasCloudImage =
    data.imageStorage === "cloudinary" &&
    isValidCloudImageId(data.imagePublicId) &&
    Object.hasOwn(mimeTypes, data.imageFormat);

  const hasLocalImage =
    data.imageStorage !== "cloudinary" &&
    typeof data.imageFile === "string" &&
    /^[0-9a-f-]{36}\.(jpg|png|webp)$/.test(
      data.imageFile
    );

  const hasImage =
    hasCloudImage || hasLocalImage;

  return {
    id: doc.id,

    userId: data.userId ?? null,

    category: data.category ?? "Other Issues",

    customCategory:
      data.customCategory ?? null,

    description:
      data.description ?? "",

    latitude:
      Number.isFinite(data.latitude)
        ? data.latitude
        : null,

    longitude:
      Number.isFinite(data.longitude)
        ? data.longitude
        : null,

    status: data.status ?? null,

    hasImage,

    imageUrl: hasImage
      ? `/api/admin/reports/${encodeURIComponent(doc.id)}/image`
      : null,

    createdAt:
      formatTimestamp(data.createdAt),

    updatedAt:
      formatTimestamp(data.updatedAt)
  };
}

// ==========================================
// GET /api/admin/me
// Verify Administrator Authentication
// ==========================================

router.get("/me", (req, res) => {

  return res.status(200).json({
    success: true,

    message: "Authenticated administrator",

    user: {
      uid: req.user.uid,
      email: req.user.email,
      role: "admin",
      admin: true
    }
  });
});

// ==========================================
// GET /api/admin/dashboard/stats
// Get Statistics for All Reports
// ==========================================

router.get("/dashboard/stats", async (req, res) => {

  try {

    // Only retrieve fields required for statistics.
    const snapshot = await db
      .collection("reports")
      .select(
        "status",
        "category",
        "createdAt"
      )
      .get();

    const statistics = {
      totalReports: snapshot.size,
      pending: 0,
      inProgress: 0,
      resolved: 0,
      otherStatus: 0
    };

    const categoryCounts = new Map();

    // ======================================
    // Last Seven Days Activity
    // Malaysia Time (UTC+8)
    // ======================================

    const now = new Date();

    const dailyCounts = new Map();

    for (let i = 6; i >= 0; i--) {

      const date = new Date(
        now.getTime() - i * oneDay
      );

      dailyCounts.set(
        malaysiaDateKey(date),
        0
      );
    }

    // ======================================
    // Calculate Statistics
    // ======================================

    snapshot.forEach((doc) => {

      const data = doc.data();

      // Status statistics.
      switch (data.status) {

        case "Pending":
          statistics.pending++;
          break;

        case "In Progress":
          statistics.inProgress++;
          break;

        case "Resolved":
          statistics.resolved++;
          break;

        default:
          statistics.otherStatus++;
      }

      // Category statistics.
      const category =
        typeof data.category === "string" &&
        data.category.trim()
          ? data.category.trim()
          : "Other Issues";

      categoryCounts.set(
        category,
        (categoryCounts.get(category) || 0) + 1
      );

      // Daily report submission statistics.
      const createdAt =
        formatTimestamp(data.createdAt);

      if (createdAt) {

        const dateKey = malaysiaDateKey(
          new Date(createdAt)
        );

        if (dailyCounts.has(dateKey)) {

          dailyCounts.set(
            dateKey,
            dailyCounts.get(dateKey) + 1
          );
        }
      }
    });

    const categoryBreakdown = Array.from(
      categoryCounts,
      ([category, count]) => ({
        category,
        count
      })
    ).sort((a, b) =>
      b.count - a.count ||
      a.category.localeCompare(b.category)
    );

    const dailyActivity = Array.from(
      dailyCounts,
      ([date, count]) => ({
        date,
        count
      })
    );

    const resolutionRate =
      statistics.totalReports === 0
        ? 0
        : Number(
            (
              statistics.resolved /
              statistics.totalReports *
              100
            ).toFixed(2)
          );

    return res.status(200).json({
      success: true,

      statistics: {
        ...statistics,
        resolutionRate
      },

      categoryBreakdown,

      dailyActivity,

      timezone: "Asia/Kuala_Lumpur",

      generatedAt: new Date().toISOString()
    });

  } catch (error) {

    console.error(
      "Admin dashboard statistics error:",
      error.code || "unknown"
    );

    return res.status(500).json({
      success: false,

      message:
        "Failed to retrieve administrator statistics"
    });
  }
});

// ==========================================
// GET /api/admin/reports
// Get All Reports with Pagination
// ==========================================

router.get("/reports", async (req, res) => {

  try {

    const rawLimit =
      req.query.limit ?? String(defaultPageSize);

    const cursor = req.query.cursor;

    // ======================================
    // Validate Pagination Limit
    // ======================================

    if (
      typeof rawLimit !== "string" ||
      !/^\d{1,3}$/.test(rawLimit)
    ) {

      return res.status(400).json({
        success: false,
        message: "Invalid pagination limit"
      });
    }

    const limit = Number(rawLimit);

    if (
      !Number.isInteger(limit) ||
      limit < 1 ||
      limit > maxPageSize
    ) {

      return res.status(400).json({
        success: false,

        message:
          `Limit must be between 1 and ${maxPageSize}`
      });
    }

    // ======================================
    // Validate Pagination Cursor
    // ======================================

    if (
      cursor !== undefined &&
      !isValidReportId(cursor)
    ) {

      return res.status(400).json({
        success: false,
        message: "Invalid pagination cursor"
      });
    }

    // ======================================
    // Query Reports
    // Newest Reports First
    // ======================================

    let query = db
      .collection("reports")
      .orderBy("createdAt", "desc")
      .orderBy(FieldPath.documentId(), "desc");

    if (cursor !== undefined) {

      const cursorDoc = await db
        .collection("reports")
        .doc(cursor)
        .get();

      if (
        !cursorDoc.exists ||
        !formatTimestamp(
          cursorDoc.data().createdAt
        )
      ) {

        return res.status(400).json({
          success: false,
          message: "Invalid pagination cursor"
        });
      }

      query = query.startAfter(cursorDoc);
    }

    // Retrieve one additional document to
    // determine whether another page exists.
    const snapshot = await query
      .limit(limit + 1)
      .get();

    const hasMore =
      snapshot.docs.length > limit;

    const pageDocs =
      snapshot.docs.slice(0, limit);

    const reports =
      pageDocs.map(formatAdminReport);

    const nextCursor =
      hasMore && pageDocs.length > 0
        ? pageDocs[pageDocs.length - 1].id
        : null;

    return res.status(200).json({
      success: true,

      count: reports.length,

      reports,

      hasMore,

      nextCursor
    });

  } catch (error) {

    console.error(
      "Admin get reports error:",
      error.code || "unknown"
    );

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve reports"
    });
  }
});

// ==========================================
// GET /api/admin/reports/:id/image
// Read Protected Report Image
// ==========================================

router.get("/reports/:id/image", async (req, res) => {

  try {

    const reportId = req.params.id;

    if (!isValidReportId(reportId)) {

      return res.status(400).json({
        success: false,
        message: "Invalid report ID"
      });
    }

    const reportDoc = await db
      .collection("reports")
      .doc(reportId)
      .get();

    if (!reportDoc.exists) {

      return res.status(404).json({
        success: false,
        message: "Report not found"
      });
    }

    const data = reportDoc.data();

    let imageBuffer;
    let imageMime;

    // ======================================
    // Cloudinary Protected Image
    // ======================================

    if (data.imageStorage === "cloudinary") {

      const publicId = data.imagePublicId;
      const format = data.imageFormat;

      if (
        !isValidCloudImageId(publicId) ||
        !Object.hasOwn(mimeTypes, format)
      ) {

        return res.status(404).json({
          success: false,
          message: "Report image not found"
        });
      }

      imageBuffer = await imageStorage.getImage(
        publicId,
        format
      );

      imageMime = mimeTypes[format];

    } else {

      // ====================================
      // Legacy Local Image
      // ====================================

      const fileName = data.imageFile;

      if (
        typeof fileName !== "string" ||
        !/^[0-9a-f-]{36}\.(jpg|png|webp)$/.test(fileName)
      ) {

        return res.status(404).json({
          success: false,
          message: "Report image not found"
        });
      }

      const filePath = path.join(
        uploadsDir,
        fileName
      );

      try {

        imageBuffer = await fs.readFile(
          filePath
        );

      } catch (error) {

        if (error.code === "ENOENT") {

          return res.status(404).json({
            success: false,
            message: "Report image not found"
          });
        }

        throw error;
      }

      const extension = path
        .extname(fileName)
        .slice(1);

      imageMime = mimeTypes[extension];
    }

    // ======================================
    // Validate Image Buffer
    // ======================================

    if (
      !Buffer.isBuffer(imageBuffer) ||
      imageBuffer.length === 0
    ) {

      return res.status(404).json({
        success: false,
        message: "Report image not found"
      });
    }

    // ======================================
    // Secure Image Response
    // ======================================

    res.set("Content-Type", imageMime);

    res.set(
      "Cache-Control",
      "private, no-store"
    );

    res.set(
      "X-Content-Type-Options",
      "nosniff"
    );

    return res.status(200).send(imageBuffer);

  } catch (error) {

    console.error(
      "Admin get report image error:",
      error.http_code ||
      error.code ||
      "unknown"
    );

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve report image"
    });
  }
});

// ==========================================
// GET /api/admin/reports/:id
// Get Individual Report Details
// ==========================================

router.get("/reports/:id", async (req, res) => {

  try {

    const reportId = req.params.id;

    if (!isValidReportId(reportId)) {

      return res.status(400).json({
        success: false,
        message: "Invalid report ID"
      });
    }

    const reportDoc = await db
      .collection("reports")
      .doc(reportId)
      .get();

    if (!reportDoc.exists) {

      return res.status(404).json({
        success: false,
        message: "Report not found"
      });
    }

    return res.status(200).json({
      success: true,

      report: formatAdminReport(reportDoc)
    });

  } catch (error) {

    console.error(
      "Admin get report details error:",
      error.code || "unknown"
    );

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve report details"
    });
  }
});

// ==========================================
// Future Administrator APIs
// ==========================================

// Update Report Status
// Manage Facilities
// Admin Notifications
// Admin Profile
// Export Reports

module.exports = router;
