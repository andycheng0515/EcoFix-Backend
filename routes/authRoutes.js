
const express = require("express");
const router = express.Router();

const db = require("../config/firebase");
const verifyToken = require("../middleware/verifyToken");

const { FieldValue } = require("firebase-admin/firestore");

// POST /api/auth/profile
// Create user profile after Firebase registration
router.post("/profile", verifyToken, async (req, res) => {
  try {
    const { name } = req.body;
    const uid = req.user.uid;
    const email = req.user.email;

    // Validate name
    if (
      typeof name !== "string" ||
      name.trim().length < 2 ||
      name.trim().length > 80
    ) {
      return res.status(400).json({
        success: false,
        message: "Name must contain 2 to 80 characters"
      });
    }

    if (!email) {
      return res.status(400).json({
        success: false,
        message: "Account email is required"
      });
    }

    const userRef = db.collection("users").doc(uid);

    // Create profile without overwriting existing users
    await userRef.create({
      name: name.trim(),
      email: email,
      role: "resident",
      createdAt: FieldValue.serverTimestamp()
    });

    res.status(201).json({
      success: true,
      message: "User profile created successfully",
      user: {
        uid: uid,
        name: name.trim(),
        email: email,
        role: "resident"
      }
    });

  } catch (error) {
    if (error.code === 6) {
      return res.status(409).json({
        success: false,
        message: "User profile already exists"
      });
    }

    console.error("Create profile error:", error);

    res.status(500).json({
      success: false,
      message: "Failed to create user profile"
    });
  }
});

// GET /api/auth/me
// Retrieve authenticated user's profile
router.get("/me", verifyToken, async (req, res) => {
  try {
    const uid = req.user.uid;

    const userDoc = await db
      .collection("users")
      .doc(uid)
      .get();

    const profile = userDoc.exists
      ? userDoc.data()
      : null;

    res.status(200).json({
      success: true,
      message: "Authenticated user",
      user: {
        uid: uid,
        email: req.user.email,
        profile: profile
      }
    });

  } catch (error) {
    console.error("Get profile error:", error);

    res.status(500).json({
      success: false,
      message: "Failed to retrieve user profile"
    });
  }
});

module.exports = router;
