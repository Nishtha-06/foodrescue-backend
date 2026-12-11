const multer = require("multer");
const path = require("path");// We use the Node.js path module to extract and handle file extensions from uploaded filenames.

const allowedMimeTypes = [
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
];

const allowedExtensions = [".jpg", ".jpeg", ".png", ".webp"];

const fileFilter = (req, file, cb) => {
  const ext = path.extname(file.originalname).toLowerCase();
  const isMimeAllowed = allowedMimeTypes.includes(file.mimetype.toLowerCase()); //If the MIME type is application/pdf, the result is false.
  const isExtAllowed = allowedExtensions.includes(ext);

  if (isMimeAllowed && isExtAllowed) {
    cb(null, true); //null: No error , true: Accept the file.
  } else {
    cb(
      new Error(
        "Invalid file type. Only JPG, JPEG, PNG, and WEBP images are allowed."
      ),
      false
    );
  }
};

const storage = multer.memoryStorage(); // Stores uploaded file data temporarily in server RAM. 
// diskStorage() - Stores uploaded files directly on the server's disk. It allows you to specify a destination folder and filename for each uploaded file.

const upload = multer({
  storage,
  fileFilter,
  limits: {
    fileSize: 5 * 1024 * 1024, // 5MB per file
    files: 5, // Maximum 5 files
  },
});

module.exports = upload;
