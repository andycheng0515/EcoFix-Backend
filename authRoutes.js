const express = require("express");
const router = express.Router();

const db = require("../config/firebase");
const verifyToken = require("../middleware/verifyToken");
const { FieldValue } = require("firebase-admin/firestore");

// ==========================================
// Profile Validation Helpers
// ==========================================

// Validate the resident's full name.
function validName(value) {
  return typeof value === "string" &&
    value.trim().length >= 2 &&
    value.trim().length <= 80 &&
    !/[\x00-\x1F\x7F]/.test(value.trim());
}

// Validate and normalise an optional phone number.
function normalizePhone(value) {
  if (value === null) return null;

  if (typeof value !== "string") {
    throw new Error("INVALID_PHONE");
  }

  const phone = value.trim();

  // Empty phone numbers are allowed.
  if (phone === "") return null;

  const digits = phone.replace(/[^0-9]/g, "");

  if (
    phone.length > 32 ||
    !/^\+?[0-9 ()-]+$/.test(phone) ||
    digits.length < 7 ||
    digits.length > 15
  ) {
    throw new Error("INVALID_PHONE");
  }

  return phone;
}

// ==========================================
// POST /api/auth/profile
// Create user profile after registration
// ==========================================

router.post("/profile", verifyToken, async (req, res) => {
  try {
    const { name } = req.body || {};
    const { uid, email } = req.user;

    // Validate the user's full name.
    if (!validName(name)) {
      return res.status(400).json({
        success: false,
        message:
          "Name must contain 2 to 80 characters on one line"
      });
    }

    // Require an authenticated email address.
    if (!email) {
      return res.status(400).json({
        success: false,
        message: "Account email is required"
      });
    }

    // Create a profile without overwriting
    // any existing user information.
    await db.collection("users").doc(uid).create({
      name: name.trim(),
      email,
      role: "resident",

      // Phone number is optional.
      phoneNumber: null,

      createdAt: FieldValue.serverTimestamp()
    });

    return res.status(201).json({
      success: true,
      message: "User profile created successfully",

      user: {
        uid,
        name: name.trim(),
        email,
        role: "resident",
        phoneNumber: null
      }
    });

  } catch (error) {

    // Prevent existing profiles from being overwritten.
    if (error.code === 6) {
      return res.status(409).json({
        success: false,
        message: "User profile already exists"
      });
    }

    console.error(
      "Create profile error:",
      error.code || "unknown"
    );

    return res.status(500).json({
      success: false,
      message: "Failed to create user profile"
    });
  }
});

// ==========================================
// GET /api/auth/me
// Retrieve authenticated user's profile
// ==========================================

router.get("/me", verifyToken, async (req, res) => {
  try {
    const { uid, email } = req.user;

    const userDoc = await db
      .collection("users")
      .doc(uid)
      .get();

    const data = userDoc.exists
      ? userDoc.data()
      : null;

    // Support older profiles that do not
    // contain a phoneNumber field.
    const profile = data === null
      ? null
      : {
          ...data,
          phoneNumber: data.phoneNumber ?? null
        };

    return res.status(200).json({
      success: true,
      message: "Authenticated user",

      user: {
        uid,
        email,
        profile
      }
    });

  } catch (error) {
    console.error(
      "Get profile error:",
      error.code || "unknown"
    );

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve user profile"
    });
  }
});

// ==========================================
// PATCH /api/auth/profile
// Update authenticated user's profile
// ==========================================

router.patch("/profile", verifyToken, async (req, res) => {
  try {
    const body = req.body;

    // Validate the request body.
    if (
      !body ||
      typeof body !== "object" ||
      Array.isArray(body)
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid profile update data"
      });
    }

    // ======================================
    // Editable Profile Fields
    // ======================================

    const fields = Object.keys(body);

    const allowed = new Set([
      "name",
      "phoneNumber"
    ]);

    // Prevent users from changing protected fields,
    // including UID, email and account role.
    if (
      fields.length === 0 ||
      fields.some(field => !allowed.has(field))
    ) {
      return res.status(400).json({
        success: false,
        message: "Only name and phoneNumber can be updated"
      });
    }

    const updates = {};

    // ======================================
    // Full Name Validation
    // ======================================

    if (Object.hasOwn(body, "name")) {
      if (!validName(body.name)) {
        return res.status(400).json({
          success: false,
          message:
            "Name must contain 2 to 80 characters on one line"
        });
      }

      updates.name = body.name.trim();
    }

    // ======================================
    // Optional Phone Number Validation
    // ======================================

    if (Object.hasOwn(body, "phoneNumber")) {
      try {
        updates.phoneNumber =
          normalizePhone(body.phoneNumber);

      } catch (_) {
        return res.status(400).json({
          success: false,
          message:
            "Enter a valid phone number containing 7 to 15 digits"
        });
      }
    }

    // ======================================
    // Secure Profile Update
    // ======================================

    // Always use the authenticated Firebase UID.
    // Never accept a user ID from the request body.
    const userRef = db
      .collection("users")
      .doc(req.user.uid);

    // Update only an existing profile.
    // Preserve role, email and all other fields.
    const updated = await db.runTransaction(
      async transaction => {
        const userDoc = await transaction.get(userRef);

        if (!userDoc.exists) {
          return false;
        }

        transaction.update(userRef, {
          ...updates,
          updatedAt: FieldValue.serverTimestamp()
        });

        return true;
      }
    );

    if (!updated) {
      return res.status(404).json({
        success: false,
        message: "User profile not found"
      });
    }

    // ======================================
    // Successful Profile Update
    // ======================================

    return res.status(200).json({
      success: true,
      message: "Profile updated successfully"
    });

  } catch (error) {
    console.error(
      "Update profile error:",
      error.code || "unknown"
    );

    return res.status(500).json({
      success: false,
      message: "Failed to update user profile"
    });
  }
});

module.exports = router;