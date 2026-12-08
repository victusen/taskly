import express from "express";
import rateLimit from "express-rate-limit";

import { createEmailAssetUploads } from "../controllers/emailAssetController.js";
import { authMiddleware } from "../middleware/authMiddleware.js";

const router = express.Router();
const emailAssetUploadLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    code: "EMAIL_IMAGE_UPLOAD_RATE_LIMITED",
    message: "Too many image upload requests. Please try again later.",
  },
});

router.post("/presign", authMiddleware, emailAssetUploadLimit, createEmailAssetUploads);

export default router;
