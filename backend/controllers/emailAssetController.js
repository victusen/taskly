import { createPresignedEmailAssetUploads } from "../services/emailAssetService.js";

export async function createEmailAssetUploads(req, res) {
  try {
    const uploads = await createPresignedEmailAssetUploads({
      userId: req.user?.id,
      html: req.body?.html,
      files: req.body?.files,
    });
    return res.status(200).json({ success: true, data: { uploads } });
  } catch (error) {
    if (error?.status && error.status < 500 && error.code) {
      return res.status(error.status).json({
        success: false,
        code: error.code,
        message: error.message,
      });
    }
    if (error?.status === 503 && error.code) {
      return res.status(503).json({
        success: false,
        code: error.code,
        message: error.message,
      });
    }
    console.error("[CREATE EMAIL IMAGE UPLOADS]", error);
    return res.status(500).json({
      success: false,
      code: "EMAIL_IMAGE_UPLOAD_FAILED",
      message: "Could not prepare image uploads. Please try again.",
    });
  }
}
