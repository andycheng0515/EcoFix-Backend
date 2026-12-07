const express = require("express");
const router = express.Router();

const { randomUUID } = require("node:crypto");
const { FieldValue } = require("firebase-admin/firestore");

const db = require("../config/firebase");
const cloudinary = require("../config/cloudinary");

const verifyToken = require("../middleware/verifyToken");
const uploadImage = require("../middleware/uploadImage");

// ==========================================
// Profile Image Configuration
// ==========================================

const maxImageBytes = 5 * 1024 * 1024;

const mimeTypes = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp"
};

const allowedMimeTypes = new Set([
  "image/jpeg",
  "image/png",
  "image/webp"
]);

const imageEndpoint = "/api/auth/profile/image";

// Prevent shared or public HTTP caching.
router.use((req, res, next) => {
  res.set("Cache-Control", "private, no-store");
  res.set("X-Content-Type-Options", "nosniff");
  next();
});

// ==========================================
// Cloudinary Profile Image Helpers
// ==========================================

function validPublicId(publicId) {
  return (
    typeof publicId === "string" &&
    /^ecofix_profiles\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(publicId)
  );
}

function validMetadata(metadata) {
  return (
    metadata !== null &&
    typeof metadata === "object" &&
    validPublicId(metadata.publicId) &&
    typeof metadata.format === "string" &&
    Object.hasOwn(mimeTypes, metadata.format)
  );
}

// Upload an image to the dedicated profile folder.
function uploadProfileImage(buffer, publicId) {
  return new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      {
        resource_type: "image",
        type: "authenticated",
        public_id: publicId,
        overwrite: false
      },
      (error, result) => {
        if (error) {
          return reject(error);
        }

        if (!result) {
          return reject(
            new Error("Missing upload result")
          );
        }

        resolve({
          publicId: result.public_id,
          format: result.format
        });
      }
    );

    stream.on("error", reject);
    stream.end(buffer);
  });
}

// Retrieve an authenticated Cloudinary image.
async function readProfileImage(metadata) {
  if (!validMetadata(metadata)) {
    throw new Error("Invalid profile image metadata");
  }

  const url = cloudinary.utils.private_download_url(
    metadata.publicId,
    metadata.format,
    {
      resource_type: "image",
      type: "authenticated",
      expires_at: Math.floor(Date.now() / 1000) + 60
    }
  );

  const response = await fetch(url, {
    signal: AbortSignal.timeout(15000)
  });

  if (!response.ok) {
    throw new Error(
      `Profile image retrieval failed: ${response.status}`
    );
  }

  const length = Number(
    response.headers.get("content-length")
  );

  if (length > maxImageBytes) {
    throw new Error("Profile image exceeds size limit");
  }

  const buffer = Buffer.from(
    await response.arrayBuffer()
  );

  if (
    buffer.length === 0 ||
    buffer.length > maxImageBytes
  ) {
    throw new Error("Invalid profile image size");
  }

  return buffer;
}

// Delete only images belonging to the profile namespace.
// Never delete report images.
async function cleanupProfileImage(publicId) {
  if (!validPublicId(publicId)) {
    return false;
  }

  try {
    const result = await cloudinary.uploader.destroy(
      publicId,
      {
        resource_type: "image",
        type: "authenticated",
        invalidate: true
      }
    );

    if (
      result.result === "ok" ||
      result.result === "not found"
    ) {
      return true;
    }

    console.warn(
      "Profile image cleanup required:",
      publicId
    );

    return false;

  } catch (error) {
    console.warn(
      "Profile image cleanup failed:",
      publicId
    );

    return false;
  }
}

// ==========================================
// Image Upload Middleware
// ==========================================

function receiveImage(req, res, next) {
  uploadImage.single("image")(
    req,
    res,
    (error) => {
      if (!error) {
        return next();
      }

      const tooLarge =
        error.code === "LIMIT_FILE_SIZE";

      return res.status(
        tooLarge ? 413 : 400
      ).json({
        success: false,
        message: tooLarge
          ? "Image must be 5 MB or smaller"
          : "Invalid image upload"
      });
    }
  );
}

// ==========================================
// GET /api/auth/profile/image
// Retrieve the authenticated user's avatar
// ==========================================

router.get("/", verifyToken, async (req, res) => {
  try {
    const uid = req.user.uid;

    const userDoc = await db
      .collection("users")
      .doc(uid)
      .get();

    if (!userDoc.exists) {
      return res.status(404).json({
        success: false,
        code: "PROFILE_NOT_FOUND",
        message: "User profile not found"
      });
    }

    const metadata =
      userDoc.data().profileImage ?? null;

    // No avatar is a normal condition.
    if (metadata === null) {
      return res.status(404).json({
        success: false,
        code: "NO_PROFILE_IMAGE",
        message: "No profile picture has been set"
      });
    }

    if (!validMetadata(metadata)) {
      throw new Error(
        "Invalid stored profile image metadata"
      );
    }

    const buffer = await readProfileImage(
      metadata
    );

    res.set(
      "Content-Type",
      mimeTypes[metadata.format]
    );

    return res.status(200).send(buffer);

  } catch (error) {
    console.error(
      "Get profile image error:",
      error.code || "unknown"
    );

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve profile picture"
    });
  }
});

// ==========================================
// POST /api/auth/profile/image
// Upload or replace profile picture
// ==========================================

router.post(
  "/",
  verifyToken,
  receiveImage,
  async (req, res) => {
    let candidatePublicId = null;

    try {
      const uid = req.user.uid;

      const userRef = db
        .collection("users")
        .doc(uid);

      const existing = await userRef.get();

      if (!existing.exists) {
        return res.status(404).json({
          success: false,
          code: "PROFILE_NOT_FOUND",
          message: "User profile not found"
        });
      }

      if (
        !req.file ||
        !req.file.buffer ||
        req.file.buffer.length === 0
      ) {
        return res.status(400).json({
          success: false,
          message: "Profile image is required"
        });
      }

      if (
        req.file.buffer.length > maxImageBytes
      ) {
        return res.status(413).json({
          success: false,
          message: "Image must be 5 MB or smaller"
        });
      }

      // Check the actual file signature.
      const { fileTypeFromBuffer } =
        await import("file-type");

      const detected =
        await fileTypeFromBuffer(
          req.file.buffer
        );

      if (
        !detected ||
        !allowedMimeTypes.has(detected.mime)
      ) {
        return res.status(400).json({
          success: false,
          message:
            "Only JPEG, PNG and WebP images are allowed"
        });
      }

      // Each upload receives a new private ID.
      candidatePublicId =
        `ecofix_profiles/${randomUUID()}`;

      const uploaded = await uploadProfileImage(
        req.file.buffer,
        candidatePublicId
      );

      if (
        !validMetadata(uploaded) ||
        uploaded.publicId !== candidatePublicId
      ) {
        await cleanupProfileImage(
          candidatePublicId
        );

        candidatePublicId = null;

        throw new Error(
          "Invalid profile image upload result"
        );
      }

      // Atomically replace the profile image metadata.
      // Preserve name, phone, email, role and reports.
      const result = await db.runTransaction(
        async (transaction) => {
          const latest =
            await transaction.get(userRef);

          if (!latest.exists) {
            return null;
          }

          const oldImage =
            latest.data().profileImage ?? null;

          transaction.update(userRef, {
            profileImage: {
              publicId: uploaded.publicId,
              format: uploaded.format
            },

            updatedAt:
              FieldValue.serverTimestamp()
          });

          return {
            oldImage
          };
        }
      );

      if (result === null) {
        await cleanupProfileImage(
          candidatePublicId
        );

        candidatePublicId = null;

        return res.status(404).json({
          success: false,
          code: "PROFILE_NOT_FOUND",
          message: "User profile not found"
        });
      }

      // The new image is now referenced by Firestore.
      // Do not delete it during error handling.
      candidatePublicId = null;

      let cleanupPending = false;

      // Remove the previous image only after
      // confirming the metadata update.
      if (
        result.oldImage !== null &&
        result.oldImage.publicId !== uploaded.publicId
      ) {
        cleanupPending =
          !(await cleanupProfileImage(
            result.oldImage.publicId
          ));
      }

      return res.status(200).json({
        success: true,
        message:
          "Profile picture updated successfully",

        imageUrl: imageEndpoint,
        cleanupPending
      });

    } catch (error) {
      console.error(
        "Upload profile image error:",
        error.code || "unknown"
      );

      // If the write outcome is uncertain, preserve
      // the candidate instead of deleting an image
      // that Firestore may already reference.
      if (candidatePublicId !== null) {
        console.warn(
          "Check unconfirmed profile image:",
          candidatePublicId
        );
      }

      return res.status(500).json({
        success: false,
        message: "Profile picture upload could not be confirmed"
      });
    }
  }
);

// ==========================================
// DELETE /api/auth/profile/image
// Remove the authenticated user's avatar
// ==========================================

router.delete(
  "/",
  verifyToken,
  async (req, res) => {
    try {
      const uid = req.user.uid;

      const userRef = db
        .collection("users")
        .doc(uid);

      // Remove the database reference first.
      // A failed transaction must not delete
      // an image that is still in use.
      const result = await db.runTransaction(
        async (transaction) => {
          const userDoc =
            await transaction.get(userRef);

          if (!userDoc.exists) {
            return null;
          }

          const oldImage =
            userDoc.data().profileImage ?? null;

          transaction.update(userRef, {
            profileImage: FieldValue.delete(),

            updatedAt:
              FieldValue.serverTimestamp()
          });

          return {
            oldImage
          };
        }
      );

      if (result === null) {
        return res.status(404).json({
          success: false,
          code: "PROFILE_NOT_FOUND",
          message: "User profile not found"
        });
      }

      let cleanupPending = false;

      if (result.oldImage !== null) {
        cleanupPending =
          !(await cleanupProfileImage(
            result.oldImage.publicId
          ));
      }

      // Repeated removal is allowed.
      return res.status(200).json({
        success: true,
        message:
          "Profile picture removed successfully",

        imageUrl: null,
        cleanupPending
      });

    } catch (error) {
      console.error(
        "Remove profile image error:",
        error.code || "unknown"
      );

      return res.status(500).json({
        success: false,
        message:
          "Profile picture removal could not be confirmed"
      });
    }
  }
);

module.exports = router;
