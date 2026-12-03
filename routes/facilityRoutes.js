
const express = require("express");
const router = express.Router();

const db = require("../config/firebase");

// GET all active facilities
router.get("/", async (req, res) => {
  try {
    const snapshot = await db
      .collection("facilities")
      .where("isActive", "==", true)
      .limit(50)
      .get();

    const facilities = snapshot.docs.map((doc) => {
      const data = doc.data();

      return {
        id: doc.id,
        name: data.name,
        type: data.type,
        description: data.description,
        latitude: data.latitude,
        longitude: data.longitude,
        isDemo: data.isDemo,
        isActive: data.isActive
      };
    });

    res.status(200).json({
      success: true,
      count: facilities.length,
      facilities: facilities
    });

  } catch (error) {
    console.error("Facility API error:", error);

    res.status(500).json({
      success: false,
      message: "Failed to retrieve facilities"
    });
  }
});

module.exports = router;
