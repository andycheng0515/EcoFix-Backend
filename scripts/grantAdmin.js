
require("dotenv").config();

require("../config/firebase");

const { getAuth } = require("firebase-admin/auth");

// ==========================================
// Grant Administrator Custom Claim
// ==========================================

async function grantAdmin() {
  const uid = process.argv[2];
  const expectedEmail = process.argv[3];

  // ========================================
  // Validate Arguments
  // ========================================

  if (!uid || !expectedEmail) {
    throw new Error(
      "Usage: node scripts/grantAdmin.js <UID> <EMAIL>"
    );
  }

  const auth = getAuth();

  // ========================================
  // Retrieve Existing Firebase User
  // ========================================

  const user = await auth.getUser(uid);

  // ========================================
  // Confirm Correct Account
  // ========================================

  if (
    !user.email ||
    user.email.toLowerCase() !==
      expectedEmail.toLowerCase()
  ) {
    throw new Error(
      "Email does not match the supplied UID."
    );
  }

  if (user.disabled) {
    throw new Error(
      "Cannot grant administrator access to a disabled account."
    );
  }

  // ========================================
  // Preserve Existing Custom Claims
  // ========================================

  const existingClaims = user.customClaims || {};

  await auth.setCustomUserClaims(uid, {
    ...existingClaims,
    admin: true
  });

  // ========================================
  // Verify Administrator Permission
  // ========================================

  const updatedUser = await auth.getUser(uid);

  if (updatedUser.customClaims?.admin !== true) {
    throw new Error(
      "Administrator permission verification failed."
    );
  }

  // ========================================
  // Successful Result
  // ========================================

  console.log("");
  console.log("====================================");
  console.log("Administrator permission granted!");
  console.log("====================================");
  console.log("UID:", updatedUser.uid);
  console.log("Email:", updatedUser.email);
  console.log("Admin:", updatedUser.customClaims.admin);
  console.log("====================================");
}

grantAdmin().catch(error => {
  console.error(
    "Failed to grant administrator permission:",
    error.message
  );

  process.exitCode = 1;
});
