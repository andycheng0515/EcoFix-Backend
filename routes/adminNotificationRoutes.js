
const express = require("express");
const router = express.Router();

const db = require("../config/firebase");
const verifyAdmin = require("../middleware/verifyAdmin");

const {
  FieldValue
} = require("firebase-admin/firestore");

const {
  ADMIN_NOTIFICATION_TYPES,
  getAdminEventCollection,
  getAdminReadCollection,
  parseAdminNotificationId,
  formatSubmittedNotification,
  formatAdminEvent,
  formatTimestamp
} = require("../services/adminNotificationService");

// ==========================================
// 1. Configuration
// ==========================================

const DEFAULT_PAGE_SIZE = 30;
const MAX_PAGE_SIZE = 100;

const MARK_ALL_BATCH_SIZE = 200;
const MAX_MARK_ALL_PER_REQUEST = 1000;

// ==========================================
// 2. Administrator Authentication
// ==========================================

router.use((req, res, next) => {
  res.set(
    "Cache-Control",
    "private, no-store"
  );

  next();
});

router.use(verifyAdmin);

// ==========================================
// 3. Validate Pagination Limit
// ==========================================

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

  const size = Number(value);

  return size >= 1 && size <= MAX_PAGE_SIZE
    ? size
    : null;
}

// ==========================================
// 4. Authenticated Request Handler
// ==========================================

function handler(action) {
  return async (req, res) => {
    try {

      // Each administrator has independent
      // notification read receipts.

      const readCollection =
        getAdminReadCollection(req.user.uid);

      return await action(
        req,
        res,
        readCollection
      );

    } catch (error) {

      console.error(
        "Admin notification API error:",
        error.code || "unknown"
      );

      return res.status(500).json({
        success: false,
        message:
          "Unable to process administrator notifications"
      });
    }
  };
}

// ==========================================
// 5. Identify Notification Source
// ==========================================

function getEventSource(
  notificationId,
  parsed
) {

  // Report submission notifications are
  // generated from existing report documents.

  if (
    parsed.type ===
    ADMIN_NOTIFICATION_TYPES.REPORT_SUBMITTED
  ) {
    return {
      ref: db
        .collection("reports")
        .doc(parsed.reportId),

      format: formatSubmittedNotification
    };
  }

  // Status notifications are stored in
  // adminNotificationEvents.

  return {
    ref: getAdminEventCollection()
      .doc(notificationId),

    format: formatAdminEvent
  };
}

// ==========================================
// 6. Load Administrator Notifications
// ==========================================

async function loadNotifications(
  readCollection
) {

  // Retrieve report submissions,
  // status update events and read receipts.

  const [
    reports,
    events,
    receipts
  ] = await Promise.all([

    db.collection("reports")
      .select(
        "category",
        "customCategory",
        "createdAt"
      )
      .get(),

    getAdminEventCollection()
      .select(
        "type",
        "title",
        "message",
        "reportId",
        "createdAt"
      )
      .get(),

    readCollection
      .select("readAt")
      .get()
  ]);

  // Build the administrator's read status map.

  const readMap = new Map(
    receipts.docs.map(doc => [
      doc.id,
      formatTimestamp(doc.data().readAt)
    ])
  );

  // Merge both notification sources.

  const notifications = [

    ...reports.docs.map(
      formatSubmittedNotification
    ),

    ...events.docs.map(
      formatAdminEvent
    )

  ]
    .filter(Boolean)
    .map(notification => ({
      ...notification,

      isRead:
        readMap.has(notification.id),

      readAt:
        readMap.get(notification.id) ?? null
    }));

  // Sort newest notifications first.
  // Use notification ID as a tie-breaker.

  notifications.sort((a, b) => {

    if (a.createdAt !== b.createdAt) {
      return a.createdAt > b.createdAt
        ? -1
        : 1;
    }

    return a.id === b.id
      ? 0
      : a.id > b.id
        ? -1
        : 1;
  });

  return notifications;
}

// ==========================================
// 7. Count Unread Notifications
// ==========================================

function countUnread(notifications) {
  return notifications.filter(
    item => !item.isRead
  ).length;
}

// ==========================================
// 8. GET /api/admin/notifications
//
// Retrieve notifications with pagination.
// ==========================================

router.get(
  "/",
  handler(async (req, res, readCollection) => {

    const limit = getPageSize(
      req.query.limit
    );

    const cursor = req.query.cursor;

    // Validate page size.

    if (limit === null) {
      return res.status(400).json({
        success: false,
        message:
          "Invalid limit. Use 1 to 100."
      });
    }

    // Validate cursor format.

    if (
      cursor !== undefined &&
      !parseAdminNotificationId(cursor)
    ) {
      return res.status(400).json({
        success: false,
        message:
          "Invalid notification cursor"
      });
    }

    const notifications =
      await loadNotifications(
        readCollection
      );

    let start = 0;

    // Find the starting position for
    // the next page.

    if (cursor !== undefined) {

      const index =
        notifications.findIndex(
          item => item.id === cursor
        );

      if (index === -1) {
        return res.status(400).json({
          success: false,
          message:
            "Notification cursor not found"
        });
      }

      start = index + 1;
    }

    const page = notifications.slice(
      start,
      start + limit
    );

    const hasMore =
      start + page.length <
      notifications.length;

    return res.status(200).json({
      success: true,

      count: page.length,

      notifications: page,

      unreadCount:
        countUnread(notifications),

      hasMore,

      nextCursor: hasMore
        ? page[page.length - 1].id
        : null
    });
  })
);

// ==========================================
// 9. GET /api/admin/notifications/unread-count
//
// Retrieve the administrator's unread count.
// ==========================================

router.get(
  "/unread-count",
  handler(async (req, res, readCollection) => {

    const notifications =
      await loadNotifications(
        readCollection
      );

    return res.status(200).json({
      success: true,

      unreadCount:
        countUnread(notifications)
    });
  })
);

// ==========================================
// 10. PATCH /api/admin/notifications/read-all
//
// Mark all current notifications as read.
// ==========================================

router.patch(
  "/read-all",
  handler(async (req, res, readCollection) => {

    const notifications =
      await loadNotifications(
        readCollection
      );

    // Limit the number of writes
    // performed in one request.

    const unread = notifications
      .filter(item => !item.isRead)
      .slice(
        0,
        MAX_MARK_ALL_PER_REQUEST
      );

    let updatedCount = 0;

    // Process read receipts in batches.

    for (
      let offset = 0;
      offset < unread.length;
      offset += MARK_ALL_BATCH_SIZE
    ) {

      const refs = unread
        .slice(
          offset,
          offset + MARK_ALL_BATCH_SIZE
        )
        .map(item =>
          readCollection.doc(item.id)
        );

      updatedCount +=
        await db.runTransaction(
          async transaction => {

            // Read all existing receipts
            // before performing writes.

            const snapshots =
              await transaction.getAll(
                ...refs
              );

            let changed = 0;

            for (
              const snapshot of snapshots
            ) {

              // Preserve existing read receipts
              // and their original timestamps.

              if (!snapshot.exists) {

                transaction.create(
                  snapshot.ref,
                  {
                    readAt:
                      FieldValue.serverTimestamp()
                  }
                );

                changed++;
              }
            }

            return changed;
          }
        );
    }

    // Retrieve the latest unread count.

    const latest =
      await loadNotifications(
        readCollection
      );

    const unreadCount =
      countUnread(latest);

    const complete =
      unreadCount === 0;

    return res.status(200).json({
      success: true,

      message: complete
        ? "All notifications marked as read"
        : "Some unread notifications remain",

      updatedCount,

      unreadCount,

      complete
    });
  })
);

// ==========================================
// 11. PATCH /api/admin/notifications/:id/read
//
// Mark a single notification as read.
// ==========================================

router.patch(
  "/:id/read",
  handler(async (req, res, readCollection) => {

    const notificationId =
      req.params.id;

    const parsed =
      parseAdminNotificationId(
        notificationId
      );

    // Validate notification ID.

    if (!parsed) {
      return res.status(400).json({
        success: false,
        message:
          "Invalid notification ID"
      });
    }

    const source = getEventSource(
      notificationId,
      parsed
    );

    const receiptRef =
      readCollection.doc(
        notificationId
      );

    const result =
      await db.runTransaction(
        async transaction => {

          // Check both the notification
          // and the administrator's receipt.

          const [
            eventDoc,
            receiptDoc
          ] = await transaction.getAll(
            source.ref,
            receiptRef
          );

          const notification =
            source.format(eventDoc);

          // Reject nonexistent notifications.

          if (
            !notification ||
            notification.id !== notificationId
          ) {
            return {
              found: false,
              changed: false
            };
          }

          // Repeated requests must not
          // overwrite the original read time.

          if (receiptDoc.exists) {
            return {
              found: true,
              changed: false
            };
          }

          // Create a new read receipt.

          transaction.create(
            receiptRef,
            {
              readAt:
                FieldValue.serverTimestamp()
            }
          );

          return {
            found: true,
            changed: true
          };
        }
      );

    if (!result.found) {
      return res.status(404).json({
        success: false,
        message:
          "Notification not found"
      });
    }

    return res.status(200).json({
      success: true,

      message: result.changed
        ? "Notification marked as read"
        : "Notification is already read",

      notificationId,

      isRead: true,

      changed: result.changed
    });
  })
);

// ==========================================
// 12. Export Administrator Notification Routes
// ==========================================

module.exports = router;
