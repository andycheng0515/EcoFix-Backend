
const express = require("express");

const db = require("../config/firebase");

const {
  FieldValue,
  FieldPath,
} = require("firebase-admin/firestore");

const verifyToken = require("../middleware/verifyToken");

const {
  getNotificationCollection,
} = require("../services/notificationService");

const router = express.Router();

// ======================================================
// 1. Configuration
// ======================================================

const DEFAULT_PAGE_SIZE = 30;
const MAX_PAGE_SIZE = 100;

const MARK_ALL_BATCH_SIZE = 200;
const MAX_MARK_ALL_BATCHES = 5;

// ======================================================
// 2. Authentication Middleware
// ======================================================

router.use(verifyToken);

// ======================================================
// 3. Helper Functions
// ======================================================

function isValidNotificationId(value) {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= 160 &&
    value.trim() === value &&
    !value.includes("/") &&
    value !== "." &&
    value !== ".." &&
    !/^__.*__$/.test(value) &&
    !/[\u0000-\u001F\u007F]/.test(value)
  );
}

function getPageSize(value) {
  if (value === undefined) {
    return DEFAULT_PAGE_SIZE;
  }

  if (
    typeof value !== "string" ||
    !/^[0-9]{1,3}$/.test(value)
  ) {
    return null;
  }

  const pageSize = Number(value);

  if (
    !Number.isInteger(pageSize) ||
    pageSize < 1 ||
    pageSize > MAX_PAGE_SIZE
  ) {
    return null;
  }

  return pageSize;
}

function timestampToIsoString(value) {
  if (!value) {
    return null;
  }

  if (typeof value.toDate === "function") {
    return value.toDate().toISOString();
  }

  return null;
}

function serializeNotification(document) {
  const data = document.data();

  return {
    id: document.id,
    type: data.type,
    title: data.title,
    message: data.message,
    reportId: data.reportId ?? null,
    isRead: data.isRead === true,
    createdAt: timestampToIsoString(data.createdAt),
    readAt: timestampToIsoString(data.readAt),
  };
}

async function getUnreadCount(collection) {
  const snapshot = await collection
    .where("isRead", "==", false)
    .count()
    .get();

  return snapshot.data().count;
}

function authenticatedHandler(handler) {
  return async (req, res) => {
    try {
      const uid = req.user?.uid;

      if (typeof uid !== "string" || !uid) {
        return res.status(401).json({
          success: false,
          message: "Authentication is required",
        });
      }

      const collection =
        getNotificationCollection(uid);

      return await handler(req, res, collection);
    } catch (error) {
      console.error(
        "[Notification API]",
        req.method,
        error.code || error.name || "Unknown error"
      );

      return res.status(500).json({
        success: false,
        message: "Unable to process notification request",
      });
    }
  };
}

// ======================================================
// 4. GET /api/notifications
// Get current user's notification list
// ======================================================

router.get(
  "/",
  authenticatedHandler(async (req, res, collection) => {
    const pageSize = getPageSize(req.query.limit);

    if (pageSize === null) {
      return res.status(400).json({
        success: false,
        message: "Limit must be an integer between 1 and 100",
      });
    }

    const cursor = req.query.cursor;

    let query = collection
      .orderBy("createdAt", "desc")
      .orderBy(FieldPath.documentId(), "desc");

    // Optional pagination cursor.

    if (cursor !== undefined) {
      if (!isValidNotificationId(cursor)) {
        return res.status(400).json({
          success: false,
          message: "Invalid notification cursor",
        });
      }

      const cursorSnapshot = await collection
        .doc(cursor)
        .get();

      if (
        !cursorSnapshot.exists ||
        !cursorSnapshot.get("createdAt")
      ) {
        return res.status(400).json({
          success: false,
          message: "Notification cursor not found",
        });
      }

      query = query.startAfter(cursorSnapshot);
    }

    // Retrieve one additional document
    // to determine whether another page exists.

    const snapshot = await query
      .limit(pageSize + 1)
      .get();

    const hasMore = snapshot.docs.length > pageSize;

    const documents = snapshot.docs.slice(
      0,
      pageSize
    );

    const notifications = documents.map(
      serializeNotification
    );

    const nextCursor =
      hasMore && documents.length > 0
        ? documents[documents.length - 1].id
        : null;

    const unreadCount = await getUnreadCount(
      collection
    );

    return res.status(200).json({
      success: true,
      notifications,
      unreadCount,
      count: notifications.length,
      hasMore,
      nextCursor,
    });
  })
);

// ======================================================
// 5. GET /api/notifications/unread-count
// Get current user's unread notification count
// ======================================================

router.get(
  "/unread-count",
  authenticatedHandler(async (req, res, collection) => {
    const unreadCount = await getUnreadCount(
      collection
    );

    return res.status(200).json({
      success: true,
      unreadCount,
    });
  })
);

// ======================================================
// 6. PATCH /api/notifications/read-all
// Mark all unread notifications as read
// ======================================================

router.patch(
  "/read-all",
  authenticatedHandler(async (req, res, collection) => {
    let updatedCount = 0;

    for (
      let batchIndex = 0;
      batchIndex < MAX_MARK_ALL_BATCHES;
      batchIndex++
    ) {
      const batchUpdatedCount =
        await db.runTransaction(async (transaction) => {
          const query = collection
            .where("isRead", "==", false)
            .limit(MARK_ALL_BATCH_SIZE);

          const snapshot = await transaction.get(
            query
          );

          if (snapshot.empty) {
            return 0;
          }

          for (const document of snapshot.docs) {
            transaction.update(document.ref, {
              isRead: true,
              readAt: FieldValue.serverTimestamp(),
            });
          }

          return snapshot.size;
        });

      updatedCount += batchUpdatedCount;

      if (batchUpdatedCount < MARK_ALL_BATCH_SIZE) {
        break;
      }
    }

    const unreadCount = await getUnreadCount(
      collection
    );

    const complete = unreadCount === 0;

    return res.status(200).json({
      success: true,
      message: complete
        ? "All notifications marked as read"
        : "Notifications updated. Some unread notifications remain.",
      updatedCount,
      unreadCount,
      complete,
    });
  })
);

// ======================================================
// 7. PATCH /api/notifications/:id/read
// Mark a single notification as read
// ======================================================

router.patch(
  "/:id/read",
  authenticatedHandler(async (req, res, collection) => {
    const notificationId = req.params.id;

    if (!isValidNotificationId(notificationId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid notification ID",
      });
    }

    const notificationRef = collection.doc(
      notificationId
    );

    const result = await db.runTransaction(
      async (transaction) => {
        const snapshot = await transaction.get(
          notificationRef
        );

        if (!snapshot.exists) {
          return {
            found: false,
            changed: false,
          };
        }

        // Preserve the original read timestamp
        // if the notification is already read.

        if (snapshot.get("isRead") === true) {
          return {
            found: true,
            changed: false,
          };
        }

        transaction.update(notificationRef, {
          isRead: true,
          readAt: FieldValue.serverTimestamp(),
        });

        return {
          found: true,
          changed: true,
        };
      }
    );

    if (!result.found) {
      return res.status(404).json({
        success: false,
        message: "Notification not found",
      });
    }

    return res.status(200).json({
      success: true,
      message: result.changed
        ? "Notification marked as read"
        : "Notification is already read",
      notificationId,
      isRead: true,
      changed: result.changed,
    });
  })
);

// ======================================================
// 8. Export Router
// ======================================================

module.exports = router;
