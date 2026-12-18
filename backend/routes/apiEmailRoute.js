import { Router } from "express";
import { apiEmailController } from "../controllers/apiEmailController.js";
import { apiKeyAuthMiddleware } from "../middleware/apiKeyAuthMiddleware.js";

const router = Router();

router.post("/send", apiKeyAuthMiddleware, apiEmailController.send);
router.get("/:deliveryId", apiKeyAuthMiddleware, apiEmailController.status);

export default router;
