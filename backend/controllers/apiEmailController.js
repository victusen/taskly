import { ApiKeyServiceError } from "../services/apiKeyService.js";
import {
  getApiEmailDelivery,
  queueApiEmail,
} from "../services/apiEmailService.js";

function handleError(res, error, action) {
  if (error instanceof ApiKeyServiceError) {
    return res.status(error.status).json({
      success: false,
      code: error.code,
      message: error.message,
    });
  }
  console.error(`[API EMAIL ${action}]`, error);
  return res.status(500).json({
    success: false,
    code: action === "SEND" ? "EMAIL_QUEUE_FAILED" : "EMAIL_STATUS_FAILED",
    message: action === "SEND"
      ? "Could not queue this email. Please try again."
      : "Could not load this email's status.",
  });
}

export const apiEmailController = {
  async send(req, res) {
    try {
      const delivery = await queueApiEmail(req.apiKey, req.body);
      return res.status(202).json({
        success: true,
        data: {
          delivery_id: delivery.id,
          status: delivery.status,
          scheduled_for: delivery.due_at,
        },
      });
    } catch (error) {
      return handleError(res, error, "SEND");
    }
  },

  async status(req, res) {
    try {
      const delivery = await getApiEmailDelivery(req.apiKey.id, req.params.deliveryId);
      if (!delivery) {
        return res.status(404).json({
          success: false,
          code: "EMAIL_DELIVERY_NOT_FOUND",
          message: "Email delivery not found.",
        });
      }
      return res.status(200).json({ success: true, data: delivery });
    } catch (error) {
      return handleError(res, error, "STATUS");
    }
  },
};
