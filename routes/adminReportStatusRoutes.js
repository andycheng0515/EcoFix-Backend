const express = require("express");
const router = express.Router();

const db = require("../config/firebase");
const verifyAdmin = require("../middleware/verifyAdmin");
const { FieldValue } = require("firebase-admin/firestore");

const {
  NOTIFICATION_TYPES,
  prepareNotification
} = require("../services/notificationService");

const {
  prepareAdminStatusNotification
} = require("../services/adminNotificationService");

const {
  sendReportStatusPush
} = require("../services/pushNotificationService");

// ==========================================
// Push Notification Dispatcher
// ==========================================

async function dispatchReportPush(push) {
  try {
    const stats = await sendReportStatusPush(push);

    console.log("[Push] Report status", {
      accepted: stats.accepted,
      failed: stats.failed,
      error: stats.error
    });

  } catch {
    console.warn("[Push] Report status dispatch failed");
  }
}

// ==========================================
// Report Status Configuration
// ==========================================

const statuses = ["Pending", "In Progress", "Resolved"];

function isValidReportId(id) {
  return (
    typeof id === "string" &&
    /^[A-Za-z0-9_-]{1,128}$/.test(id) &&
    !/^__.*__$/.test(id)
  );
}

function isValidUserId(uid) {
  return (
    typeof uid === "string" &&
    uid.length > 0 &&
    uid.length <= 128 &&
    uid.trim() === uid &&
    !uid.includes("/") &&
    uid !== "." &&
    uid !== ".." &&
    !/^__.*__$/.test(uid) &&
    !/[\u0000-\u001F\u007F]/.test(uid)
  );
}

// ==========================================
// PATCH /api/admin/reports/:id/status
// ==========================================

router.patch("/reports/:id/status", verifyAdmin, async (req, res) => {

  res.set("Cache-Control", "private, no-store");

  const reportId = req.params.id;
  const status = req.body?.status;

  if (!isValidReportId(reportId)) {
    return res.status(400).json({
      success: false,
      message: "Invalid report ID"
    });
  }

  if (!statuses.includes(status)) {
    return res.status(400).json({
      success: false,
      message: "Invalid report status"
    });
  }

  try {

    const reportRef = db.collection("reports").doc(reportId);

    const result = await db.runTransaction(async (transaction) => {

      const reportDoc = await transaction.get(reportRef);

      if (!reportDoc.exists) {
        return {
          httpStatus: 404,
          body: {
            success: false,
            message: "Report not found"
          }
        };
      }

      const report = reportDoc.data();

      const previousStatus = report.status;
      const previousIndex = statuses.indexOf(previousStatus);
      const nextIndex = statuses.indexOf(status);

      if (previousIndex === -1 || nextIndex < previousIndex) {
        return {
          httpStatus: 409,
          body: {
            success: false,
            message: "This status transition is not allowed",
            currentStatus: previousStatus ?? null
          }
        };
      }

      // Prevent duplicate notifications.

      if (previousStatus === status) {
        return {
          httpStatus: 200,
          body: {
            success: true,
            message: "Report status is already up to date",
            reportId,
            previousStatus,
            status,
            changed: false,
            notificationCreated: false,
            notificationId: null,
            adminNotificationCreated: false,
            adminNotificationId: null
          }
        };
      }

      // Retrieve the actual report owner.

      const uid = report.userId;

      if (!isValidUserId(uid)) {
        return {
          httpStatus: 409,
          body: {
            success: false,
            message: "Report owner is invalid"
          }
        };
      }

      const userRef = db.collection("users").doc(uid);
      const userDoc = await transaction.get(userRef);

      if (!userDoc.exists) {
        return {
          httpStatus: 409,
          body: {
            success: false,
            message: "Report owner profile not found"
          }
        };
      }

      // Prepare resident notification.

      const type = status === "In Progress"
        ? NOTIFICATION_TYPES.REPORT_IN_PROGRESS
        : NOTIFICATION_TYPES.REPORT_RESOLVED;

      const notification = prepareNotification({
        uid,
        type,
        reportId
      });

      // Prepare admin notification.

      const adminNotification = prepareAdminStatusNotification({
        reportId,
        report,
        previousStatus,
        status,
        adminUid: req.user.uid
      });

      // Complete all Firestore reads before writing.

      const notificationDoc = await transaction.get(
        notification.ref
      );

      const notificationCreated = !notificationDoc.exists;

      const adminNotificationDoc = await transaction.get(
        adminNotification.ref
      );

      const adminNotificationCreated =
        !adminNotificationDoc.exists;

      // Update report status.

      transaction.update(reportRef, {
        status,
        updatedAt: FieldValue.serverTimestamp(),
        statusUpdatedBy: req.user.uid
      });

      // Create resident notification.

      if (notificationCreated) {
        transaction.create(
          notification.ref,
          notification.data
        );
      }

      // Create admin notification.

      if (adminNotificationCreated) {
        transaction.create(
          adminNotification.ref,
          adminNotification.data
        );
      }

      return {
        httpStatus: 200,

        // Prepare push notification information.

        push: notificationCreated
          ? {
              uid,
              type,
              reportId,
              notificationCreated
            }
          : null,

        body: {
          success: true,
          message: "Report status updated successfully",
          reportId,
          previousStatus,
          status,
          changed: true,
          notificationCreated,
          notificationId: notification.notificationId,
          adminNotificationCreated,
          adminNotificationId: adminNotification.notificationId
        }
      };
    });

    // ==========================================
    // Send Push Notification
    // Only after successful Firestore commit
    // ==========================================

    if (result.push) {
      void dispatchReportPush(result.push);
    }

    return res.status(result.httpStatus).json(result.body);

  } catch (error) {

    console.error(
      "Admin report status update error:",
      error.code || "unknown"
    );

    return res.status(500).json({
      success: false,
      message: "Failed to update report status"
    });
  }
});

module.exports = router;