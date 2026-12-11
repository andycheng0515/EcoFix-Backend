
require("../config/firebase");

const { getAuth } = require("firebase-admin/auth");

// ==========================================
// Administrator Authentication Middleware
// ==========================================

const verifyAdmin = async (req, res, next) => {
  const authHeader = req.headers.authorization || "";

  // ========================================
  // Check Authorization Header
  // ========================================

  if (!authHeader.startsWith("Bearer ")) {
    return res.status(401).json({
      success: false,
      message: "Authentication token required"
    });
  }

  const token = authHeader.slice(7).trim();

  if (!token) {
    return res.status(401).json({
      success: false,
      message: "Authentication token required"
    });
  }

  try {
    // ======================================
    // Verify Firebase ID Token
    // Also check revoked tokens and disabled users
    // ======================================

    const decodedToken = await getAuth().verifyIdToken(
      token,
      true
    );

    // ======================================
    // Verify Administrator Custom Claim
    // ======================================

    if (decodedToken.admin !== true) {
      return res.status(403).json({
        success: false,
        message: "Administrator access required"
      });
    }

    // ======================================
    // Attach Authenticated Administrator
    // ======================================

    req.user = {
      uid: decodedToken.uid,
      email: decodedToken.email || null,
      role: "admin",
      admin: true
    };

    next();

  } catch (error) {
    console.error(
      "Admin authentication failed:",
      error.code || "unknown"
    );

    const authenticationErrors = new Set([
      "auth/argument-error",
      "auth/invalid-argument",
      "auth/invalid-id-token",
      "auth/id-token-expired",
      "auth/id-token-revoked",
      "auth/user-disabled",
      "auth/user-not-found"
    ]);

    if (authenticationErrors.has(error.code)) {
      return res.status(401).json({
        success: false,
        message: "Invalid or expired authentication token"
      });
    }

    return res.status(503).json({
      success: false,
      message: "Authentication service unavailable"
    });
  }
};

module.exports = verifyAdmin;
