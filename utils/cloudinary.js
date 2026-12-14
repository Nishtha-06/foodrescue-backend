//Images are uploaded to Cloudinary, which returns a URL.
// Your application can use that URL to display the image.

const cloudinary = require("cloudinary").v2;
const fs = require("fs"); //Images are saved inside your backend's uploads folder and served using your backend URL.
const path = require("path");

const isCloudinaryConfigured = () => {
  const cloudName = process.env.CLOUDINARY_CLOUD_NAME;
  const apiKey = process.env.CLOUDINARY_API_KEY;
  const apiSecret = process.env.CLOUDINARY_API_SECRET;

  return Boolean(
    cloudName &&
    cloudName.trim() &&
    cloudName !== "your_cloud_name" &&
    apiKey &&
    apiKey.trim() &&
    apiSecret &&
    apiSecret.trim()
  );
};

if (isCloudinaryConfigured()) {
  cloudinary.config({
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME.trim(),
    api_key: process.env.CLOUDINARY_API_KEY.trim(),
    api_secret: process.env.CLOUDINARY_API_SECRET.trim(),
  });
}

/**
 * Uploads an image buffer.
 * Uses Cloudinary if credentials are configured in .env.
 * Falls back to local storage in backend/uploads/ if Cloudinary is not configured.
 *
 * @param {Buffer} buffer - File buffer from multer
 * @param {string} originalname - Original file name for extension
 * @returns {Promise<string>} - Resolves with the hosted image URL
 */
const uploadImageBuffer = (buffer, originalname = "image.jpg") => {
  return new Promise((resolve, reject) => { // A Promise represents an operation that will finish in the future.

    if (!isCloudinaryConfigured() && process.env.NODE_ENV === "production") {
      return reject(new Error("Image storage is not configured."));
    }

    if (isCloudinaryConfigured()) {
      const uploadStream = cloudinary.uploader.upload_stream(
        {
          folder: "foodrescue/listings",
          resource_type: "image",
        },
        (error, result) => {
          if (error) {
            console.error("Cloudinary upload failed:", error.message);

            if (process.env.NODE_ENV === "production") {
              return reject(new Error("Image upload failed. Please try again."));
            }

            // Local development fallback
            saveLocally(buffer, originalname, resolve, reject);
          } else {
            resolve(result.secure_url);
          }
        }
      );
      uploadStream.end(buffer);
    } else {
      // Local development fallback
      saveLocally(buffer, originalname, resolve, reject);
    }
  });
};

const saveLocally = (buffer, originalname, resolve, reject) => {
  try {
    const uploadsDir = path.join(__dirname, "..", "uploads");
    if (!fs.existsSync(uploadsDir)) {
      fs.mkdirSync(uploadsDir, { recursive: true });
    }

    const ext = path.extname(originalname) || ".jpg";
    const filename = `listing-${Date.now()}-${Math.round(Math.random() * 1e9)}${ext}`;
    const filePath = path.join(uploadsDir, filename);

    fs.writeFileSync(filePath, buffer);
    const host = process.env.BASE_URL || `http://localhost:${process.env.PORT || 5000}`;
    const localUrl = `${host}/uploads/${filename}`;
    resolve(localUrl);
  } catch (err) {
    reject(new Error(`Failed to save image: ${err.message}`));
  }
};

/**
 * Optional cleanup of Cloudinary asset by URL
 */
const deleteCloudinaryImage = async (imageUrl) => {
  if (!imageUrl || !isCloudinaryConfigured()) return;
  try {
    // Cloudinary URLs typically contain /v<version>/<public_id>.<ext>
    if (imageUrl.includes("cloudinary.com")) {
      const matches = imageUrl.match(/\/upload\/(?:v\d+\/)?([^\.]+)/);
      if (matches && matches[1]) {
        await cloudinary.uploader.destroy(matches[1]);
      }
    }
  } catch (err) {
    console.warn("Could not delete old image from Cloudinary:", err.message);
  }
};

module.exports = {
  isCloudinaryConfigured,
  uploadImageBuffer,
  deleteCloudinaryImage,
};
