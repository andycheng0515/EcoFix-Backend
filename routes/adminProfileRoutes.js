
const express = require("express");
const { FieldValue } = require("firebase-admin/firestore");
const db = require("../config/firebase");
const verifyAdmin = require("../middleware/verifyAdmin");

const router = express.Router();
const profiles = db.collection("adminProfiles");

router.use((req, res, next) => {
  res.set("Cache-Control", "private, no-store");
  next();
});

router.use(verifyAdmin);

// Profile validation
function validName(value) {
  return typeof value === "string" &&
    value.trim().length >= 2 &&
    value.trim().length <= 80 &&
    !/[\x00-\x1F\x7F]/.test(value.trim());
}

function normalizePhone(value) {
  if (value === null) return null;

  if (typeof value !== "string") {
    throw new Error("INVALID_PHONE");
  }

  const phone = value.trim();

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

function formatProfile(user, data = {}) {
  return {
    uid: user.uid,
    name: data.name ?? "Administrator",
    email: user.email ?? null,
    phoneNumber: data.phoneNumber ?? null,
    role: "admin"
  };
}

function fail(res, status, message) {
  return res.status(status).json({
    success: false,
    message
  });
}

// GET /api/admin/profile
router.get("/", async (req, res) => {
  try {
    const doc = await profiles
      .doc(req.user.uid)
      .get();

    return res.status(200).json({
      success: true,
      profile: formatProfile(
        req.user,
        doc.exists ? doc.data() : {}
      )
    });

  } catch (error) {

    console.error(
      "Get admin profile error:",
      error.code || "unknown"
    );

    return fail(
      res,
      500,
      "Failed to retrieve admin profile"
    );
  }
});

// PATCH /api/admin/profile
router.patch("/", async (req, res) => {
  try {
    const body = req.body;

    if (
      !body ||
      typeof body !== "object" ||
      Array.isArray(body)
    ) {
      return fail(
        res,
        400,
        "Invalid profile update data"
      );
    }

    const fields = Object.keys(body);

    const allowed = new Set([
      "name",
      "phoneNumber"
    ]);

    if (
      fields.length === 0 ||
      fields.some(field => !allowed.has(field))
    ) {
      return fail(
        res,
        400,
        "Only name and phoneNumber can be updated"
      );
    }

    const updates = {};

    // Validate administrator name.

    if (Object.hasOwn(body, "name")) {

      if (!validName(body.name)) {

        return fail(
          res,
          400,
          "Name must contain 2 to 80 characters on one line"
        );
      }

      updates.name = body.name.trim();
    }

    // Validate optional phone number.

    if (Object.hasOwn(body, "phoneNumber")) {

      try {

        updates.phoneNumber =
          normalizePhone(body.phoneNumber);

      } catch (_) {

        return fail(
          res,
          400,
          "Enter a valid phone number containing 7 to 15 digits"
        );
      }
    }

    // Only access the authenticated administrator.

    const ref = profiles.doc(req.user.uid);

    const result = await db.runTransaction(
      async transaction => {

        const doc = await transaction.get(ref);

        const current = formatProfile(
          req.user,
          doc.exists ? doc.data() : {}
        );

        const next = {
          name: current.name,
          phoneNumber: current.phoneNumber,
          ...updates
        };

        // Create profile on the first save.

        if (!doc.exists) {

          transaction.create(ref, {
            ...next,
            createdAt: FieldValue.serverTimestamp(),
            updatedAt: FieldValue.serverTimestamp()
          });

          return {
            changed: true,
            profile: formatProfile(req.user, next)
          };
        }

        // Check whether the profile has changed.

        const changed = Object.keys(updates).some(
          field => current[field] !== updates[field]
        );

        // Update only when necessary.

        if (changed) {

          transaction.update(ref, {
            ...updates,
            updatedAt: FieldValue.serverTimestamp()
          });
        }

        return {
          changed,
          profile: formatProfile(req.user, next)
        };
      }
    );

    return res.status(200).json({
      success: true,

      message: result.changed
        ? "Admin profile updated successfully"
        : "No changes required",

      changed: result.changed,

      profile: result.profile
    });

  } catch (error) {

    console.error(
      "Update admin profile error:",
      error.code || "unknown"
    );

    return fail(
      res,
      500,
      "Failed to update admin profile"
    );
  }
});

module.exports = router;
