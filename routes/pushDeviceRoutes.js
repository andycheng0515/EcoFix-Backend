const express = require("express");
const { createHash } = require("node:crypto");
const { FieldValue } = require("firebase-admin/firestore");
const db = require("../config/firebase");
const verifyToken = require("../middleware/verifyToken");

const router = express.Router();

function digest(value) {
  return createHash("sha256").update(value).digest("hex");
}

function syncDevice(enabled) {
  return async (req, res) => {
    res.set("Cache-Control", "private, no-store");

    // Only the verified Firebase account determines ownership.
    const uid = req.user?.uid;

    if (typeof uid !== "string" || !uid) {
      return res.status(401).json({
        success: false,
        message: "Authentication required"
      });
    }

    const { fid, deviceKey, revision } = req.body ?? {};

    if (
      typeof fid !== "string" ||
      !/^[A-Za-z0-9_-]{11,128}$/.test(fid) ||
      typeof deviceKey !== "string" ||
      !/^[a-f0-9]{64}$/.test(deviceKey) ||
      !Number.isSafeInteger(revision) ||
      revision < 1
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid device registration"
      });
    }

    try {
      const ref = db.collection("pushDevices").doc(digest(fid));
      const keyHash = digest(deviceKey);

      const accepted = await db.runTransaction(async (tx) => {
        const snapshot = await tx.get(ref);
        const old = snapshot.data();

        if (old) {
          if (old.keyHash !== keyHash || revision < old.revision) {
            return false;
          }

          // A delayed logout must not unlink a different account.
          if (!enabled && old.uid && old.uid !== uid) {
            return false;
          }

          // Retrying the same operation needs no extra write.
          if (revision === old.revision) {
            return enabled ? old.uid === uid : old.uid == null;
          }
        }

        const data = {
          keyHash,
          revision,
          updatedAt: FieldValue.serverTimestamp()
        };

        if (enabled) {
          data.uid = uid;
          data.fid = fid;
          data.platform = "android";
        }

        // Replace the document. On logout, remove uid and fid
        // but keep the revision to reject late registrations.
        tx.set(ref, data);
        return true;
      });

      if (!accepted) {
        return res.status(409).json({
          success: false,
          message: "Device registration conflict"
        });
      }

      return res.status(200).json({
        success: true,
        enabled
      });

    } catch {
      console.error("[Push] Device registration failed");

      return res.status(500).json({
        success: false,
        message: "Unable to update push registration"
      });
    }
  };
}

router.post("/register", verifyToken, syncDevice(true));
router.post("/unregister", verifyToken, syncDevice(false));

module.exports = router;