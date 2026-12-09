
const db = require("../config/firebase");
const { FieldValue } = require("firebase-admin/firestore");

// ======================================================
// 1. Notification Types
// ======================================================

const NOTIFICATION_TYPES = Object.freeze({
  WELCOME: "welcome",
  REPORT_SUBMITTED: "report_submitted",
  PHOTO_UPLOADED: "photo_uploaded",
  REPORT_IN_PROGRESS: "report_in_progress",
  REPORT_RESOLVED: "report_resolved",
});

// ======================================================
// 2. Notification Templates
// ======================================================

const NOTIFICATION_TEMPLATES = Object.freeze({
  [NOTIFICATION_TYPES.WELCOME]: {
    title: "Welcome to EcoFix!",
    message: "Thank you for helping improve your community.",
  },

  [NOTIFICATION_TYPES.REPORT_SUBMITTED]: {
    title: "Report submitted",
    message: "Your community issue report has been submitted successfully.",
  },

  [NOTIFICATION_TYPES.PHOTO_UPLOADED]: {
    title: "Photo uploaded",
    message: "Your report photo has been uploaded successfully.",
  },

  [NOTIFICATION_TYPES.REPORT_IN_PROGRESS]: {
    title: "Report in progress",
    message: "Your community issue report is now being processed.",
  },

  [NOTIFICATION_TYPES.REPORT_RESOLVED]: {
    title: "Report resolved",
    message: "Your community issue report has been resolved. Thank you for your contribution!",
  },
});

// ======================================================
// 3. Validate Firestore Document ID
// ======================================================

function validateDocumentId(value, fieldName) {
  if (
    typeof value !== "string" ||
    value.length === 0 ||
    value.length > 128 ||
    value.trim() !== value ||
    value.includes("/") ||
    value === "." ||
    value === ".." ||
    /^__.*__$/.test(value) ||
    /[\u0000-\u001F\u007F]/.test(value)
  ) {
    throw new Error(`Invalid ${fieldName}`);
  }

  return value;
}

// ======================================================
// 4. Validate Notification Type
// ======================================================

function validateNotificationType(type) {
  if (
    typeof type !== "string" ||
    !Object.prototype.hasOwnProperty.call(
      NOTIFICATION_TEMPLATES,
      type
    )
  ) {
    throw new Error("Invalid notification type");
  }

  return type;
}

// ======================================================
// 5. Get User Notification Collection
// ======================================================

function getNotificationCollection(uid) {
  const validUid = validateDocumentId(uid, "user UID");

  return db
    .collection("users")
    .doc(validUid)
    .collection("notifications");
}

// ======================================================
// 6. Generate Notification ID
// ======================================================

function buildNotificationId(type, reportId = null) {
  const validType = validateNotificationType(type);

  if (validType === NOTIFICATION_TYPES.WELCOME) {
    if (reportId !== null) {
      throw new Error(
        "Welcome notification must not contain a report ID"
      );
    }

    return NOTIFICATION_TYPES.WELCOME;
  }

  const validReportId = validateDocumentId(
    reportId,
    "report ID"
  );

  return `${validType}_${validReportId}`;
}

// ======================================================
// 7. Prepare Notification
// ======================================================

function prepareNotification({
  uid,
  type,
  reportId = null,
} = {}) {
  const validUid = validateDocumentId(uid, "user UID");
  const validType = validateNotificationType(type);

  const notificationId = buildNotificationId(
    validType,
    reportId
  );

  const template = NOTIFICATION_TEMPLATES[validType];

  const ref = getNotificationCollection(validUid)
    .doc(notificationId);

  const data = {
    type: validType,
    title: template.title,
    message: template.message,
    reportId,
    isRead: false,
    createdAt: FieldValue.serverTimestamp(),
    readAt: null,
  };

  return {
    notificationId,
    ref,
    data,
  };
}

// ======================================================
// 8. Create Notification
// ======================================================

async function createNotification(options) {
  const prepared = prepareNotification(options);

  const userRef = db
    .collection("users")
    .doc(options.uid);

  return db.runTransaction(async (transaction) => {
    // Complete all required reads before writing.

    const userSnapshot = await transaction.get(userRef);

    if (!userSnapshot.exists) {
      throw new Error("Notification recipient not found");
    }

    const notificationSnapshot = await transaction.get(
      prepared.ref
    );

    // Do not overwrite existing notifications.
    // Preserve their original timestamps and read status.

    if (notificationSnapshot.exists) {
      return {
        success: true,
        created: false,
        duplicate: true,
        notificationId: prepared.notificationId,
      };
    }

    transaction.create(
      prepared.ref,
      prepared.data
    );

    return {
      success: true,
      created: true,
      duplicate: false,
      notificationId: prepared.notificationId,
    };
  });
}

// ======================================================
// 9. Export Notification Service
// ======================================================

module.exports = {
  NOTIFICATION_TYPES,
  getNotificationCollection,
  buildNotificationId,
  prepareNotification,
  createNotification,
};
