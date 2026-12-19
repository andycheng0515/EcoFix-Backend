const { createHash } = require("node:crypto");
const { getMessaging } = require("firebase-admin/messaging");
const { FieldValue } = require("firebase-admin/firestore");
const db = require("../config/firebase");

const {
  NOTIFICATION_TYPES,
  prepareNotification
} = require("./notificationService");

const CHANNEL_ID = "ecofix_report_updates";
const BATCH_SIZE = 500;

function digest(value) {
  return createHash("sha256").update(value).digest("hex");
}

async function unlinkExpiredDevice(doc) {
  try {
    // Preserve keyHash and revision. Never unlink a newer binding.
    await doc.ref.update({
      uid: FieldValue.delete(),
      fid: FieldValue.delete(),
      platform: FieldValue.delete(),
      updatedAt: FieldValue.serverTimestamp()
    }, { lastUpdateTime: doc.updateTime });

  } catch (error) {
    if (error.code !== 9 && error.code !== 5) {
      console.warn("[Push] Device cleanup failed");
    }
  }
}

// Call only after the report status transaction has committed.
async function sendReportStatusPush({
  uid, type, reportId, notificationCreated
}) {
  const stats = {
    accepted: 0,
    failed: 0,
    error: false
  };

  if (notificationCreated !== true || ![
    NOTIFICATION_TYPES.REPORT_IN_PROGRESS,
    NOTIFICATION_TYPES.REPORT_RESOLVED
  ].includes(type)) {
    return stats;
  }

  try {
    const { data } = prepareNotification({
      uid,
      type,
      reportId
    });

    const query = db.collection("pushDevices")
      .where("uid", "==", uid)
      .limit(BATCH_SIZE);

    let cursor = null;

    while (true) {
      const page = await (
        cursor ? query.startAfter(cursor) : query
      ).get();

      const devices = page.docs.filter(doc => {
        const device = doc.data();

        return device.uid === uid &&
          device.platform === "android" &&
          typeof device.fid === "string" &&
          /^[A-Za-z0-9_-]{11,128}$/.test(device.fid) &&
          doc.id === digest(device.fid);
      });

      if (devices.length) {
        const result = await getMessaging()
          .sendEachForMulticast({

            fids: devices.map(doc => doc.data().fid),

            notification: {
              title: data.title,
              body: data.message
            },

            data: {
              type,
              screen: "notifications"
            },

            android: {
              priority: "high",
              ttl: 60 * 60 * 1000,

              notification: {
                channelId: CHANNEL_ID,
                tag: digest(reportId),
                sound: "default",
                defaultVibrateTimings: true,
                visibility: "private"
              }
            }
          });

        stats.accepted += result.successCount;
        stats.failed += result.failureCount;

        const cleanup = [];

        result.responses.forEach((response, index) => {
          const code = response.error?.code;

          if (
            code === "messaging/installation-id-not-registered" ||
            code === "messaging/registration-token-not-registered"
          ) {
            cleanup.push(
              unlinkExpiredDevice(devices[index])
            );
          }
        });

        await Promise.all(cleanup);
      }

      if (page.size < BATCH_SIZE) break;

      cursor = page.docs[page.docs.length - 1];
    }

  } catch {
    stats.error = true;

    console.warn("[Push] Report status push failed");
  }

  return stats;
}

module.exports = {
  sendReportStatusPush
};