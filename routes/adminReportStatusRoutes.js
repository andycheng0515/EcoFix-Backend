
const express = require("express");
const router = express.Router();

const db = require("../config/firebase");
const verifyAdmin = require("../middleware/verifyAdmin");

const {
  FieldValue
} = require("firebase-admin/firestore");

const {
  NOTIFICATION_TYPES,
  prepareNotification
} = require("../services/notificationService");

// Administrator Notification Service

const {
  prepareAdminStatusNotification
} = require("../services/adminNotificationService");

// Only allow forward status changes.

const statuses = [
  "Pending",
  "In Progress",
  "Resolved"
];

// ==========================================
// Validate Report ID
// ==========================================

function isValidReportId(id) {
  return (
    typeof id === "string" &&
    /^[A-Za-z0-9_-]{1,128}$/.test(id) &&
    !/^__.*__$/.test(id)
  );
}

// ==========================================
// Validate User UID
// ==========================================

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
// Update Report Status
//
// PATCH /api/admin/reports/:id/status
// ==========================================

router.patch(
  "/reports/:id/status",
  verifyAdmin,
  async (req, res) => {

    res.set(
      "Cache-Control",
      "private, no-store"
    );

    const reportId = req.params.id;
    const status = req.body?.status;

    // Validate report ID.

    if (!isValidReportId(reportId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid report ID"
      });
    }

    // Validate requested status.

    if (!statuses.includes(status)) {
      return res.status(400).json({
        success: false,
        message: "Invalid report status"
      });
    }

    try {

      const reportRef = db
        .collection("reports")
        .doc(reportId);

      const result = await db.runTransaction(
        async (transaction) => {

          // ==================================
          // 1. Retrieve Existing Report
          // ==================================

          const reportDoc = await transaction.get(
            reportRef
          );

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

          const previousIndex =
            statuses.indexOf(previousStatus);

          const nextIndex =
            statuses.indexOf(status);

          // ==================================
          // 2. Validate Status Transition
          // ==================================

          if (
            previousIndex === -1 ||
            nextIndex < previousIndex
          ) {
            return {
              httpStatus: 409,
              body: {
                success: false,
                message:
                  "This status transition is not allowed",
                currentStatus:
                  previousStatus ?? null
              }
            };
          }

          // Repeating the same status is a
          // successful no-op.

          if (previousStatus === status) {
            return {
              httpStatus: 200,
              body: {
                success: true,
                message:
                  "Report status is already up to date",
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

          // ==================================
          // 3. Validate Report Owner
          // ==================================

          // Never trust a recipient UID
          // supplied by the browser.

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

          const userRef = db
            .collection("users")
            .doc(uid);

          const userDoc = await transaction.get(
            userRef
          );

          if (!userDoc.exists) {
            return {
              httpStatus: 409,
              body: {
                success: false,
                message:
                  "Report owner profile not found"
              }
            };
          }

          // ==================================
          // 4. Prepare Resident Notification
          // ==================================

          const type =
            status === "In Progress"
              ? NOTIFICATION_TYPES.REPORT_IN_PROGRESS
              : NOTIFICATION_TYPES.REPORT_RESOLVED;

          const notification =
            prepareNotification({
              uid,
              type,
              reportId
            });

          // ==================================
          // 5. Prepare Administrator Notification
          // ==================================

          const adminNotification =
            prepareAdminStatusNotification({
              reportId,
              report,
              previousStatus,
              status,
              adminUid: req.user.uid
            });

          // ==================================
          // 6. Check Existing Notifications
          //
          // All Firestore transaction reads
          // must happen before any writes.
          // ==================================

          const notificationDoc =
            await transaction.get(
              notification.ref
            );

          const notificationCreated =
            !notificationDoc.exists;

          const adminNotificationDoc =
            await transaction.get(
              adminNotification.ref
            );

          const adminNotificationCreated =
            !adminNotificationDoc.exists;

          // ==================================
          // 7. Update Report Status
          // ==================================

          transaction.update(
            reportRef,
            {
              status,

              updatedAt:
                FieldValue.serverTimestamp(),

              statusUpdatedBy:
                req.user.uid
            }
          );

          // ==================================
          // 8. Create Resident Notification
          // ==================================

          // Preserve existing notifications
          // and their read status.

          if (notificationCreated) {
            transaction.create(
              notification.ref,
              notification.data
            );
          }

          // ==================================
          // 9. Create Administrator Notification
          // ==================================

          // Keep the administrator event
          // in the same transaction.

          if (adminNotificationCreated) {
            transaction.create(
              adminNotification.ref,
              adminNotification.data
            );
          }

          // ==================================
          // 10. Return Successful Response
          // ==================================

          return {
            httpStatus: 200,
            body: {
              success: true,

              message:
                "Report status updated successfully",

              reportId,
              previousStatus,
              status,

              changed: true,

              notificationCreated,

              notificationId:
                notification.notificationId,

              adminNotificationCreated,

              adminNotificationId:
                adminNotification.notificationId
            }
          };
        }
      );

      return res
        .status(result.httpStatus)
        .json(result.body);

    } catch (error) {

      console.error(
        "Admin report status update error:",
        error.code || "unknown"
      );

      return res.status(500).json({
        success: false,
        message:
          "Failed to update report status"
      });
    }
  }
);

// ==========================================
// Export Administrator Report Status Routes
// ==========================================

module.exports = router;
