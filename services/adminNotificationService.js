
const db = require("../config/firebase");

const {
  FieldValue
} = require("firebase-admin/firestore");

// ==========================================
// Administrator Notification Types
// ==========================================

const ADMIN_NOTIFICATION_TYPES = Object.freeze({
  REPORT_SUBMITTED: "report_submitted",
  REPORT_IN_PROGRESS: "report_in_progress",
  REPORT_RESOLVED: "report_resolved"
});

// ==========================================
// Validate Firestore Document ID
// ==========================================

function isValidDocumentId(value) {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= 128 &&
    value.trim() === value &&
    !value.includes("/") &&
    value !== "." &&
    value !== ".." &&
    !/^__.*__$/.test(value) &&
    !/[\u0000-\u001F\u007F]/.test(value)
  );
}

// ==========================================
// Validate Report ID
// ==========================================

function isValidReportId(value) {
  return (
    typeof value === "string" &&
    /^[A-Za-z0-9_-]{1,128}$/.test(value) &&
    !/^__.*__$/.test(value)
  );
}

// ==========================================
// Administrator Notification Events
// ==========================================

function getAdminEventCollection() {
  return db.collection("adminNotificationEvents");
}

// ==========================================
// Administrator Read Receipts
// ==========================================

function getAdminReadCollection(uid) {
  if (!isValidDocumentId(uid)) {
    throw new Error("Invalid administrator UID");
  }

  return db
    .collection("adminNotificationStates")
    .doc(uid)
    .collection("readReceipts");
}

// ==========================================
// Build Administrator Notification ID
// ==========================================

function buildAdminNotificationId(type, reportId) {
  if (
    !Object.values(
      ADMIN_NOTIFICATION_TYPES
    ).includes(type)
  ) {
    throw new Error(
      "Invalid administrator notification type"
    );
  }

  if (!isValidReportId(reportId)) {
    throw new Error("Invalid report ID");
  }

  return `${type}_${reportId}`;
}

// ==========================================
// Parse Administrator Notification ID
// ==========================================

function parseAdminNotificationId(notificationId) {
  if (typeof notificationId !== "string") {
    return null;
  }

  for (
    const type of Object.values(
      ADMIN_NOTIFICATION_TYPES
    )
  ) {
    const prefix = `${type}_`;

    if (!notificationId.startsWith(prefix)) {
      continue;
    }

    const reportId =
      notificationId.slice(prefix.length);

    if (!isValidReportId(reportId)) {
      return null;
    }

    return {
      type,
      reportId
    };
  }

  return null;
}

// ==========================================
// Format Firestore Timestamp
// ==========================================

function formatTimestamp(value) {
  if (
    !value ||
    typeof value.toDate !== "function"
  ) {
    return null;
  }

  const date = value.toDate();

  return Number.isFinite(date.getTime())
    ? date.toISOString()
    : null;
}

// ==========================================
// Format Report Category
// ==========================================

function formatCategory(report) {
  if (
    report.category === "Other Issues" &&
    typeof report.customCategory === "string" &&
    report.customCategory.trim()
  ) {
    return `Other Issues: ${report.customCategory}`;
  }

  return (
    typeof report.category === "string" &&
    report.category.trim()
  )
    ? report.category
    : "Community issue";
}

// ==========================================
// Prepare New Report Notification
//
// Generated from an existing report document.
// No duplicate event document is required.
// ==========================================

function formatSubmittedNotification(doc) {
  if (
    !doc.exists ||
    !isValidReportId(doc.id)
  ) {
    return null;
  }

  const report = doc.data();

  const createdAt = formatTimestamp(
    report.createdAt
  );

  if (!createdAt) {
    return null;
  }

  const category = formatCategory(report);

  const type =
    ADMIN_NOTIFICATION_TYPES.REPORT_SUBMITTED;

  return {
    id: buildAdminNotificationId(
      type,
      doc.id
    ),

    type,

    title: "New report submitted",

    message:
      `A resident submitted a new ${category} report.`,

    reportId: doc.id,

    createdAt
  };
}

// ==========================================
// Prepare Administrator Status Notification
//
// This document will be created in the same
// transaction as the report status update.
// ==========================================

function prepareAdminStatusNotification({
  reportId,
  report,
  previousStatus,
  status,
  adminUid
} = {}) {

  if (!isValidReportId(reportId)) {
    throw new Error("Invalid report ID");
  }

  if (!isValidDocumentId(adminUid)) {
    throw new Error("Invalid administrator UID");
  }

  if (!report || typeof report !== "object") {
    throw new Error("Invalid report data");
  }

  const statuses = [
    "Pending",
    "In Progress",
    "Resolved"
  ];

  const previousIndex =
    statuses.indexOf(previousStatus);

  const nextIndex =
    statuses.indexOf(status);

  if (
    previousIndex < 0 ||
    nextIndex <= previousIndex
  ) {
    throw new Error(
      "Invalid report status transition"
    );
  }

  const type =
    status === "In Progress"
      ? ADMIN_NOTIFICATION_TYPES.REPORT_IN_PROGRESS
      : ADMIN_NOTIFICATION_TYPES.REPORT_RESOLVED;

  const notificationId =
    buildAdminNotificationId(
      type,
      reportId
    );

  const category = formatCategory(report);

  const title =
    status === "In Progress"
      ? "Report in progress"
      : "Report resolved";

  const message =
    `${category} report status changed ` +
    `from ${previousStatus} to ${status}.`;

  const ref = getAdminEventCollection()
    .doc(notificationId);

  const data = {
    type,
    title,
    message,
    reportId,
    previousStatus,
    status,
    adminUid,
    createdAt: FieldValue.serverTimestamp()
  };

  return {
    notificationId,
    ref,
    data
  };
}

// ==========================================
// Format Stored Administrator Event
// ==========================================

function formatAdminEvent(doc) {
  if (!doc.exists) {
    return null;
  }

  const data = doc.data();

  const parsed =
    parseAdminNotificationId(doc.id);

  if (
    !parsed ||
    parsed.type ===
      ADMIN_NOTIFICATION_TYPES.REPORT_SUBMITTED ||
    parsed.type !== data.type ||
    parsed.reportId !== data.reportId ||
    typeof data.title !== "string" ||
    typeof data.message !== "string"
  ) {
    return null;
  }

  const createdAt = formatTimestamp(
    data.createdAt
  );

  if (!createdAt) {
    return null;
  }

  return {
    id: doc.id,
    type: data.type,
    title: data.title,
    message: data.message,
    reportId: data.reportId,
    createdAt
  };
}

// ==========================================
// Export Administrator Notification Service
// ==========================================

module.exports = {
  ADMIN_NOTIFICATION_TYPES,
  getAdminEventCollection,
  getAdminReadCollection,
  buildAdminNotificationId,
  parseAdminNotificationId,
  formatSubmittedNotification,
  prepareAdminStatusNotification,
  formatAdminEvent,
  formatTimestamp
};
