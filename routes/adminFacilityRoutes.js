
const express = require("express");
const { FieldValue } = require("firebase-admin/firestore");
const db = require("../config/firebase");
const verifyAdmin = require("../middleware/verifyAdmin");

const router = express.Router();
const facilities = db.collection("facilities");

// ==========================================
// Supported Facility Types
// ==========================================

const TYPES = new Set([
  "recycling_center",
  "recycling_point",
  "waste_disposal",
  "waste_collection",
  "public_dustbin"
]);

const EDITABLE_FIELDS = [
  "name",
  "type",
  "description",
  "latitude",
  "longitude",
  "isDemo"
];

// ==========================================
// Administrator Protection
// ==========================================

router.use((req, res, next) => {
  res.set("Cache-Control", "private, no-store");
  next();
});

router.use(verifyAdmin);

// ==========================================
// Validate Facility ID
// ==========================================

function validId(id) {
  return typeof id === "string" &&
    /^[A-Za-z0-9_-]{1,128}$/.test(id) &&
    !/^__.*__$/.test(id);
}

// ==========================================
// Error Handling
// ==========================================

function fail(res, status, message) {
  return res.status(status).json({
    success: false,
    message
  });
}

function handler(action) {
  return async (req, res) => {
    try {
      return await action(req, res);
    } catch (error) {
      console.error(
        "Admin facility API error:",
        error.code || "unknown"
      );

      return fail(
        res,
        500,
        "Unable to process facility request"
      );
    }
  };
}

// ==========================================
// Validate Facility Data
// ==========================================

function validate(body, creating) {
  if (
    !body ||
    typeof body !== "object" ||
    Array.isArray(body)
  ) {
    return { error: "Invalid facility data" };
  }

  const keys = Object.keys(body);

  // Reject unsupported fields.

  if (
    !keys.length ||
    keys.some(key => !EDITABLE_FIELDS.includes(key))
  ) {
    return { error: "Invalid facility fields" };
  }

  // New facilities require all editable fields.

  if (
    creating &&
    EDITABLE_FIELDS.some(
      key => !Object.hasOwn(body, key)
    )
  ) {
    return {
      error: "All facility fields are required"
    };
  }

  const data = {};

  for (const key of keys) {
    const value = body[key];

    switch (key) {

      // Facility name.

      case "name":

        if (
          typeof value !== "string" ||
          !value.trim() ||
          value.trim().length > 120
        ) {
          return {
            error: "Name must contain 1 to 120 characters"
          };
        }

        data.name = value.trim();

        break;

      // Facility type.

      case "type":

        if (!TYPES.has(value)) {
          return {
            error: "Invalid facility type"
          };
        }

        data.type = value;

        break;

      // Facility description or address.

      case "description":

        if (
          typeof value !== "string" ||
          value.trim().length > 500
        ) {
          return {
            error: "Description must not exceed 500 characters"
          };
        }

        data.description = value.trim();

        break;

      // GPS coordinates.

      case "latitude":
      case "longitude": {

        const max =
          key === "latitude" ? 90 : 180;

        if (
          !Number.isFinite(value) ||
          Math.abs(value) > max
        ) {
          return {
            error: `Invalid ${key}`
          };
        }

        data[key] = value;

        break;
      }

      // Demo facility indicator.

      case "isDemo":

        if (typeof value !== "boolean") {
          return {
            error: "isDemo must be a boolean"
          };
        }

        data.isDemo = value;

        break;
    }
  }

  return { data };
}

// ==========================================
// Format Facility Response
// ==========================================

function formatFacility(doc) {

  const data = doc.data();

  return {
    id: doc.id,
    name: data.name ?? null,
    type: data.type ?? null,
    description: data.description ?? "",
    latitude: data.latitude ?? null,
    longitude: data.longitude ?? null,
    isDemo: data.isDemo !== false,
    isActive: data.isActive === true
  };
}

// ==========================================
// GET All Active Facilities
// GET /api/admin/facilities
// ==========================================

router.get("/", handler(async (req, res) => {

  const snapshot = await facilities
    .where("isActive", "==", true)
    .get();

  const items = snapshot.docs.map(
    formatFacility
  );

  // Sort facilities alphabetically.

  items.sort((a, b) =>
    String(a.name ?? "").localeCompare(
      String(b.name ?? "")
    ) || a.id.localeCompare(b.id)
  );

  return res.status(200).json({
    success: true,
    count: items.length,
    facilities: items
  });

}));

// ==========================================
// POST Create Facility
// POST /api/admin/facilities
// ==========================================

router.post("/", handler(async (req, res) => {

  const result = validate(req.body, true);

  if (result.error) {
    return fail(res, 400, result.error);
  }

  // Generate a unique Firestore document ID.

  const ref = facilities.doc();

  await ref.create({

    ...result.data,

    isActive: true,

    createdAt: FieldValue.serverTimestamp(),

    updatedAt: FieldValue.serverTimestamp(),

    createdBy: req.user.uid,

    updatedBy: req.user.uid

  });

  return res.status(201).json({
    success: true,
    message: "Facility created successfully",
    facilityId: ref.id
  });

}));

// ==========================================
// PATCH Update Facility
// PATCH /api/admin/facilities/:id
// ==========================================

router.patch("/:id", handler(async (req, res) => {

  if (!validId(req.params.id)) {
    return fail(
      res,
      400,
      "Invalid facility ID"
    );
  }

  const result = validate(req.body, false);

  if (result.error) {
    return fail(res, 400, result.error);
  }

  const ref = facilities.doc(req.params.id);

  const outcome = await db.runTransaction(
    async transaction => {

      const doc = await transaction.get(ref);

      if (
        !doc.exists ||
        doc.data().isActive !== true
      ) {
        return "missing";
      }

      const previous = doc.data();

      // Avoid unnecessary database writes.

      if (
        Object.keys(result.data).every(
          key => previous[key] === result.data[key]
        )
      ) {
        return "unchanged";
      }

      transaction.update(ref, {

        ...result.data,

        updatedAt: FieldValue.serverTimestamp(),

        updatedBy: req.user.uid

      });

      return "updated";
    }
  );

  if (outcome === "missing") {
    return fail(
      res,
      404,
      "Active facility not found"
    );
  }

  return res.status(200).json({

    success: true,

    message: outcome === "updated"
      ? "Facility updated successfully"
      : "No changes required",

    facilityId: ref.id,

    changed: outcome === "updated"

  });

}));

// ==========================================
// DELETE Facility (Soft Delete)
// DELETE /api/admin/facilities/:id
// ==========================================

router.delete("/:id", handler(async (req, res) => {

  if (!validId(req.params.id)) {
    return fail(
      res,
      400,
      "Invalid facility ID"
    );
  }

  const ref = facilities.doc(req.params.id);

  const outcome = await db.runTransaction(
    async transaction => {

      const doc = await transaction.get(ref);

      if (!doc.exists) {
        return "missing";
      }

      // Prevent repeated deactivation.

      if (doc.data().isActive === false) {
        return "unchanged";
      }

      // Preserve the original facility document.

      transaction.update(ref, {

        isActive: false,

        updatedAt: FieldValue.serverTimestamp(),

        updatedBy: req.user.uid,

        deactivatedAt: FieldValue.serverTimestamp(),

        deactivatedBy: req.user.uid

      });

      return "deactivated";
    }
  );

  if (outcome === "missing") {
    return fail(
      res,
      404,
      "Facility not found"
    );
  }

  return res.status(200).json({

    success: true,

    message: outcome === "deactivated"
      ? "Facility deactivated successfully"
      : "Facility already inactive",

    facilityId: ref.id,

    changed: outcome === "deactivated"

  });

}));

module.exports = router;
