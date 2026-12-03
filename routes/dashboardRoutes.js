
const express = require("express");
const router = express.Router();

const db = require("../config/firebase");
const verifyToken = require("../middleware/verifyToken");

// ==========================================
// GET /api/dashboard/stats
// Get current user's report statistics
// ==========================================

router.get("/stats", verifyToken, async (req, res) => {
  try {
    const snapshot = await db
      .collection("reports")
      .where("userId", "==", req.user.uid)
      .get();

    const stats = {
      totalReports: snapshot.size,
      pending: 0,
      inProgress: 0,
      resolved: 0
    };

    snapshot.forEach((doc) => {
      const status = doc.data().status;

      if (status === "Pending") {
        stats.pending++;
      } else if (status === "In Progress") {
        stats.inProgress++;
      } else if (status === "Resolved") {
        stats.resolved++;
      }
    });

    return res.status(200).json({
      success: true,
      statistics: stats
    });

  } catch (error) {
    console.error("Dashboard statistics error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve dashboard statistics"
    });
  }
});

module.exports = router;
