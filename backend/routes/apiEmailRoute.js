import { Router } from "express";
import { apiEmailController } from "../controllers/apiEmailController.js";
import { apiKeyAuthMiddleware } from "../middleware/apiKeyAuthMiddleware.js";
import { requireJsonContentType } from "../middleware/requireJsonContentType.js";

const router = Router();

router.post("/send", requireJsonContentType, apiKeyAuthMiddleware, apiEmailController.send);
router.get("/:deliveryId", apiKeyAuthMiddleware, apiEmailController.status);

export default router;
