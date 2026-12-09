
const express = require("express");
const router = express.Router();

const fs = require("node:fs/promises");
const path = require("node:path");

const db = require("../config/firebase");
const verifyToken = require("../middleware/verifyToken");
const uploadImage = require("../middleware/uploadImage");

const imageStorage = require("../services/imageStorage");

// NEW: Notification service.
const {
  NOTIFICATION_TYPES,
  prepareNotification
} = require("../services/notificationService");

const { FieldValue } = require("firebase-admin/firestore");

const uploadsDir = path.join(__dirname, "..", "uploads");

const mimeTypes = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp"
};

// ==========================================
// Allowed Community Issue Categories
// ==========================================

const allowedCategories = new Set([
  "Overflowing Dustbin",
  "Illegal Dumping",
  "Blocked Drain",
  "Water Leakage",
  "Potholes",
  "Damaged Streetlights",
  "Damaged Public Facilities",
  "Fallen Trees",
  "Overgrown Vegetation",
  "Flooding",
  "Illegal Open Burning",
  "Water Pollution",
  "Noise Pollution",
  "Other Issues"
]);

const minCustomCategoryLength = 10;
const maxCustomCategoryLength = 60;

// Convert Firestore document into API JSON.
function formatReport(doc) {
  const data = doc.data();

  return {
    id: doc.id,
    userId: data.userId,
    category: data.category,
    customCategory: data.customCategory ?? null,
    description: data.description,
    latitude: data.latitude,
    longitude: data.longitude,
    imageUrl: data.imageUrl ?? null,
    status: data.status,
    createdAt: data.createdAt
      ? data.createdAt.toDate().toISOString()
      : null,
    updatedAt: data.updatedAt
      ? data.updatedAt.toDate().toISOString()
      : null
  };
}

// Handle Multer upload errors as JSON.
function receiveImage(req, res, next) {
  uploadImage.single("image")(req, res, (error) => {
    if (!error) return next();

    const tooLarge = error.code === "LIMIT_FILE_SIZE";

    return res.status(tooLarge ? 413 : 400).json({
      success: false,
      message: tooLarge
        ? "Image must be 5 MB or smaller"
        : "Invalid image upload"
    });
  });
}

// Validate Cloudinary image ID.
function isValidCloudImageId(publicId) {
  return (
    typeof publicId === "string" &&
    /^ecofix_reports\/[0-9a-f-]{36}$/.test(publicId)
  );
}

// Safely delete an unused Cloudinary image.
async function cleanupCloudImage(publicId) {
  if (!isValidCloudImageId(publicId)) return;

  try {
    const result = await imageStorage.deleteImage(publicId);

    if (
      result.result !== "ok" &&
      result.result !== "not found"
    ) {
      console.warn("Image cleanup required:", publicId);
    }
  } catch (error) {
    console.warn("Image cleanup failed:", publicId);
  }
}

// ==========================================
// POST /api/reports
// Submit community issue
// ==========================================

router.post("/", verifyToken, async (req, res) => {
  try {
    const {
      category,
      customCategory,

      // Description is optional.
      // If omitted, store an empty string.
      description = "",

      latitude,
      longitude
    } = req.body || {};

    // Validate the selected category.
    if (
      typeof category !== "string" ||
      !allowedCategories.has(category.trim())
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid report category"
      });
    }

    const normalizedCategory = category.trim();

    let normalizedCustomCategory = null;

    // ======================================
    // Custom Category Validation
    // Minimum 10, maximum 60 characters.
    // ======================================

    if (normalizedCategory === "Other Issues") {
      if (
        typeof customCategory !== "string" ||
        customCategory.trim().length <
          minCustomCategoryLength ||
        customCategory.trim().length >
          maxCustomCategoryLength ||
        /[\x00-\x1F\x7F]/.test(customCategory.trim())
      ) {
        return res.status(400).json({
          success: false,
          message:
            `Specify the issue using ${minCustomCategoryLength} ` +
            `to ${maxCustomCategoryLength} characters on one line`
        });
      }

      normalizedCustomCategory =
        customCategory.trim();

    } else if (customCategory != null) {
      return res.status(400).json({
        success: false,
        message:
          "Custom category is only allowed for Other Issues"
      });
    }

    // ======================================
    // Optional Description Validation
    // No minimum character requirement.
    // ======================================

    if (
      typeof description !== "string" ||
      description.trim().length > 1000
    ) {
      return res.status(400).json({
        success: false,
        message:
          "Description must be text and must not exceed 1000 characters"
      });
    }

    const normalizedDescription =
      description.trim();

    // Validate GPS coordinates.
    if (
      !Number.isFinite(latitude) ||
      !Number.isFinite(longitude) ||
      latitude < -90 ||
      latitude > 90 ||
      longitude < -180 ||
      longitude > 180
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid GPS coordinates"
      });
    }

    // ======================================
    // Generate Report ID
    // ======================================

    // Reserve a Firestore document ID before
    // creating the report and its notification.
    const reportRef = db
      .collection("reports")
      .doc();

    // ======================================
    // NEW: Prepare Report Submitted Notification
    // ======================================

    const notification = prepareNotification({
      uid: req.user.uid,
      type: NOTIFICATION_TYPES.REPORT_SUBMITTED,
      reportId: reportRef.id
    });

    // ======================================
    // NEW: Atomic Report and Notification Write
    // ======================================

    // Create both documents using a Firestore
    // batch so neither is partially committed.
    const batch = db.batch();

    batch.create(reportRef, {
      userId: req.user.uid,
      category: normalizedCategory,
      customCategory: normalizedCustomCategory,

      // May be an empty string.
      description: normalizedDescription,

      latitude,
      longitude,
      imageUrl: null,
      status: "Pending",
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp()
    });

    // Save the report submitted notification.
    batch.create(
      notification.ref,
      notification.data
    );

    // Commit both documents atomically.
    await batch.commit();

    // ======================================
    // Successful Report Submission
    // ======================================

    return res.status(201).json({
      success: true,
      message: "Report submitted successfully",
      reportId: reportRef.id,
      status: "Pending"
    });

  } catch (error) {
    console.error("Submit report error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to submit report"
    });
  }
});

// ==========================================
// GET /api/reports/my
// Get current user's reports
// ==========================================

router.get("/my", verifyToken, async (req, res) => {
  try {
    const snapshot = await db
      .collection("reports")
      .where("userId", "==", req.user.uid)
      .limit(50)
      .get();

    const reports = snapshot.docs.map(formatReport);

    return res.status(200).json({
      success: true,
      count: reports.length,
      reports
    });

  } catch (error) {
    console.error("Get reports error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve reports"
    });
  }
});

// ==========================================
// POST /api/reports/:id/image
// Upload image to Cloudinary
// ==========================================

router.post(
  "/:id/image",
  verifyToken,
  receiveImage,
  async (req, res) => {
    let uploadedImage = null;

    try {
      const reportId = req.params.id;

      const reportRef = db
        .collection("reports")
        .doc(reportId);

      const reportDoc = await reportRef.get();

      // Verify report ownership.
      if (
        !reportDoc.exists ||
        reportDoc.data().userId !== req.user.uid
      ) {
        return res.status(404).json({
          success: false,
          message: "Report not found"
        });
      }

      if (!req.file) {
        return res.status(400).json({
          success: false,
          message: "Image file is required"
        });
      }

      // Detect actual file format.
      const { fileTypeFromBuffer } = await import("file-type");

      const detected = await fileTypeFromBuffer(
        req.file.buffer
      );

      const allowedTypes = [
        "image/jpeg",
        "image/png",
        "image/webp"
      ];

      if (
        !detected ||
        !allowedTypes.includes(detected.mime)
      ) {
        return res.status(400).json({
          success: false,
          message: "Unsupported image format"
        });
      }

      // ======================================
      // Upload Protected Cloudinary Image
      // ======================================

      uploadedImage = await imageStorage.uploadImage(
        req.file.buffer
      );

      const publicId = uploadedImage.publicId;
      const format = uploadedImage.format;

      if (
        !isValidCloudImageId(publicId) ||
        !Object.hasOwn(mimeTypes, format)
      ) {
        await cleanupCloudImage(publicId);
        uploadedImage = null;

        throw new Error("Invalid Cloudinary image metadata");
      }

      const imageUrl = `/api/reports/${reportId}/image`;

      // ======================================
      // NEW: Prepare Photo Uploaded Notification
      // ======================================

      const notification = prepareNotification({
        uid: req.user.uid,
        type: NOTIFICATION_TYPES.PHOTO_UPLOADED,
        reportId
      });

      // ======================================
      // Update Image Metadata and Notification
      // Using a Firestore Transaction
      // ======================================

      const updateResult = await db.runTransaction(
        async (transaction) => {
          const latestDoc = await transaction.get(reportRef);

          // Verify ownership again inside the
          // transaction before making changes.
          if (
            !latestDoc.exists ||
            latestDoc.data().userId !== req.user.uid
          ) {
            return null;
          }

          // ==================================
          // NEW: Check Existing Notification
          // ==================================

          // Complete all reads before writing.
          const notificationDoc =
            await transaction.get(notification.ref);

          const previousData = latestDoc.data();

          // ==================================
          // Update Report Image Metadata
          // ==================================

          transaction.update(reportRef, {
            imageStorage: "cloudinary",
            imagePublicId: publicId,
            imageFormat: format,
            imageMime: mimeTypes[format],
            imageUrl,
            imageFile: FieldValue.delete(),
            updatedAt: FieldValue.serverTimestamp()
          });

          // ==================================
          // NEW: Prevent Duplicate Notifications
          // ==================================

          // Create the photo uploaded notification
          // only if it does not already exist.
          //
          // Replacing or uploading a photo again
          // must not reset the existing notification
          // timestamp or read status.
          if (!notificationDoc.exists) {
            transaction.create(
              notification.ref,
              notification.data
            );
          }

          return {
            previousPublicId:
              previousData.imagePublicId ?? null
          };
        }
      );

      // ======================================
      // Report No Longer Exists
      // ======================================

      if (!updateResult) {
        await cleanupCloudImage(publicId);

        return res.status(404).json({
          success: false,
          message: "Report not found"
        });
      }

      // ======================================
      // Remove Previous Cloudinary Image
      // ======================================

      const previousPublicId =
        updateResult.previousPublicId;

      if (
        previousPublicId &&
        previousPublicId !== publicId
      ) {
        await cleanupCloudImage(previousPublicId);
      }

      // ======================================
      // Successful Image Upload
      // ======================================

      return res.status(200).json({
        success: true,
        message: "Image uploaded successfully",
        reportId,
        imageUrl
      });

    } catch (error) {
      console.error(
        "Upload image error:",
        error.http_code || error.code || "unknown"
      );

      // Preserve the uploaded image if the
      // database update result is uncertain.
      //
      // Do not delete the image automatically
      // because Firestore may already reference it.
      if (uploadedImage) {
        console.warn(
          "Check uploaded image metadata:",
          uploadedImage.publicId
        );
      }

      return res.status(500).json({
        success: false,
        message: "Failed to upload image"
      });
    }
  }
);

// ==========================================
// GET /api/reports/:id/image
// Read protected cloud or legacy local image
// ==========================================

router.get("/:id/image", verifyToken, async (req, res) => {
  try {
    const reportDoc = await db
      .collection("reports")
      .doc(req.params.id)
      .get();

    // Verify report ownership.
    if (
      !reportDoc.exists ||
      reportDoc.data().userId !== req.user.uid
    ) {
      return res.status(404).json({
        success: false,
        message: "Report not found"
      });
    }

    const data = reportDoc.data();

    let imageBuffer;
    let imageMime;

    // ======================================
    // Cloudinary Image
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
      // ======================================
      // Legacy Local Image
      // ======================================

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

      const filePath = path.join(uploadsDir, fileName);

      try {
        imageBuffer = await fs.readFile(filePath);
      } catch (error) {
        if (error.code === "ENOENT") {
          return res.status(404).json({
            success: false,
            message: "Report image not found"
          });
        }

        throw error;
      }

      const extension = path.extname(fileName).slice(1);

      imageMime = mimeTypes[extension];
    }

    // ======================================
    // Validate Image Buffer
    // ======================================

    if (!imageBuffer || !imageBuffer.length) {
      return res.status(404).json({
        success: false,
        message: "Report image not found"
      });
    }

    // ======================================
    // Secure Image Response
    // ======================================

    res.set("Content-Type", imageMime);
    res.set("Cache-Control", "private, no-store");
    res.set("X-Content-Type-Options", "nosniff");

    return res.status(200).send(imageBuffer);

  } catch (error) {
    console.error(
      "Get image error:",
      error.http_code || error.code || "unknown"
    );

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve image"
    });
  }
});

// ==========================================
// GET /api/reports/:id
// Get individual report details
// ==========================================

router.get("/:id", verifyToken, async (req, res) => {
  try {
    const reportDoc = await db
      .collection("reports")
      .doc(req.params.id)
      .get();

    // Verify report ownership.
    if (
      !reportDoc.exists ||
      reportDoc.data().userId !== req.user.uid
    ) {
      return res.status(404).json({
        success: false,
        message: "Report not found"
      });
    }

    return res.status(200).json({
      success: true,
      report: formatReport(reportDoc)
    });

  } catch (error) {
    console.error("Get report details error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve report details"
    });
  }
});

// ==========================================
// Export Router
// ==========================================

module.exports = router;
