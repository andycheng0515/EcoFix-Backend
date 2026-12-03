
const express = require("express");
const router = express.Router();

const fs = require("node:fs/promises");
const path = require("node:path");
const { randomUUID } = require("node:crypto");

const db = require("../config/firebase");
const verifyToken = require("../middleware/verifyToken");
const uploadImage = require("../middleware/uploadImage");

const { FieldValue } = require("firebase-admin/firestore");

const uploadsDir = path.join(__dirname, "..", "uploads");

// Convert Firestore document into API JSON
function formatReport(doc) {
  const data = doc.data();

  return {
    id: doc.id,
    userId: data.userId,
    category: data.category,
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

// Handle Multer upload errors as JSON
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

// ==========================================
// POST /api/reports
// Submit environmental issue
// ==========================================

router.post("/", verifyToken, async (req, res) => {
  try {
    const {
      category,
      description,
      latitude,
      longitude
    } = req.body || {};

    if (
      typeof category !== "string" ||
      category.trim().length < 2 ||
      category.trim().length > 80
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid report category"
      });
    }

    if (
      typeof description !== "string" ||
      description.trim().length < 10 ||
      description.trim().length > 1000
    ) {
      return res.status(400).json({
        success: false,
        message: "Description must be 10 to 1000 characters"
      });
    }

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

    const reportRef = await db.collection("reports").add({
      userId: req.user.uid,
      category: category.trim(),
      description: description.trim(),
      latitude,
      longitude,
      imageUrl: null,
      status: "Pending",
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp()
    });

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
// Upload image for an existing report
// ==========================================

router.post(
  "/:id/image",
  verifyToken,
  receiveImage,
  async (req, res) => {
    try {
      const reportId = req.params.id;

      const reportRef = db.collection("reports").doc(reportId);
      const reportDoc = await reportRef.get();

      // Report must exist and belong to user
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

      // Detect actual file format
      const { fileTypeFromBuffer } = await import("file-type");

      const detected = await fileTypeFromBuffer(req.file.buffer);

      const extensions = {
        "image/jpeg": "jpg",
        "image/png": "png",
        "image/webp": "webp"
      };

      const extension = detected
        ? extensions[detected.mime]
        : null;

      if (!extension) {
        return res.status(400).json({
          success: false,
          message: "Unsupported image format"
        });
      }

      // Generate safe unique filename
      const fileName = `${randomUUID()}.${extension}`;
      const filePath = path.join(uploadsDir, fileName);

      await fs.mkdir(uploadsDir, { recursive: true });
      await fs.writeFile(filePath, req.file.buffer, {
        flag: "wx"
      });

      const imageUrl = `/api/reports/${reportId}/image`;

      // Save image information in Firestore
      try {
        await reportRef.update({
          imageFile: fileName,
          imageMime: detected.mime,
          imageUrl,
          updatedAt: FieldValue.serverTimestamp()
        });
      } catch (error) {
        // Remove new file if Firestore update fails
        await fs.unlink(filePath).catch(() => {});
        throw error;
      }

      // Clean up previous image after replacement
      const previousFile = reportDoc.data().imageFile;

      if (
        previousFile &&
        /^[0-9a-f-]{36}\.(jpg|png|webp)$/.test(previousFile) &&
        previousFile !== fileName
      ) {
        await fs.unlink(
          path.join(uploadsDir, previousFile)
        ).catch(() => {});
      }

      return res.status(200).json({
        success: true,
        message: "Image uploaded successfully",
        reportId,
        imageUrl
      });

    } catch (error) {
      console.error("Upload image error:", error);

      return res.status(500).json({
        success: false,
        message: "Failed to upload image"
      });
    }
  }
);

// ==========================================
// GET /api/reports/:id/image
// Read an image with authentication
// ==========================================

router.get("/:id/image", verifyToken, async (req, res) => {
  try {
    const reportDoc = await db
      .collection("reports")
      .doc(req.params.id)
      .get();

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

    let imageBuffer;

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

    const mimeTypes = {
      jpg: "image/jpeg",
      png: "image/png",
      webp: "image/webp"
    };

    const extension = path.extname(fileName).slice(1);

    res.set("Content-Type", mimeTypes[extension]);
    res.set("Cache-Control", "private, no-store");
    res.set("X-Content-Type-Options", "nosniff");

    return res.status(200).send(imageBuffer);

  } catch (error) {
    console.error("Get image error:", error);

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

module.exports = router;
