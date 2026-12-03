
const multer = require("multer");

// Store images temporarily in memory
const storage = multer.memoryStorage();

// Allowed image formats
const allowedTypes = [
  "image/jpeg",
  "image/png",
  "image/webp"
];

// Configure image upload
const uploadImage = multer({
  storage: storage,

  // Maximum 5 MB per image
  limits: {
    fileSize: 5 * 1024 * 1024,
    files: 1,
    fields: 0,
    parts: 1
  },

  // Filter allowed file types
  fileFilter: (req, file, cb) => {
    if (allowedTypes.includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error(
        "Only JPEG, PNG and WebP images are allowed"
      ));
    }
  }
});

module.exports = uploadImage;
