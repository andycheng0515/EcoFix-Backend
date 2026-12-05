
const cloudinary = require("../config/cloudinary");
const { randomUUID } = require("node:crypto");

// Upload an image to Cloudinary
function uploadImage(buffer) {
  return new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      {
        resource_type: "image",
        type: "authenticated",
        public_id: `ecofix_reports/${randomUUID()}`,
        overwrite: false
      },
      (error, result) => {
        if (error) {
          return reject(error);
        }

        resolve({
          publicId: result.public_id,
          format: result.format
        });
      }
    );

    stream.on("error", reject);
    stream.end(buffer);
  });
}

// Retrieve a protected image from Cloudinary
async function getImage(publicId, format) {
  const url = cloudinary.utils.private_download_url(
    publicId,
    format,
    {
      resource_type: "image",
      type: "authenticated",
      expires_at: Math.floor(Date.now() / 1000) + 60
    }
  );

  const response = await fetch(url, {
    signal: AbortSignal.timeout(15000)
  });

  if (!response.ok) {
    throw new Error(
      `Image retrieval failed: ${response.status}`
    );
  }

  return Buffer.from(await response.arrayBuffer());
}

// Delete an image from Cloudinary
async function deleteImage(publicId) {
  return cloudinary.uploader.destroy(publicId, {
    resource_type: "image",
    type: "authenticated",
    invalidate: true
  });
}

module.exports = {
  uploadImage,
  getImage,
  deleteImage
};
