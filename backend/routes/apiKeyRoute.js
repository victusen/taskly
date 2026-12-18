import { Router } from "express";
import { apiKeyController } from "../controllers/apiKeyController.js";
import { authMiddleware } from "../middleware/authMiddleware.js";

const router = Router();

router.get("/", authMiddleware, apiKeyController.list);
router.get("/email-connections", authMiddleware, apiKeyController.listEmailConnections);
router.post("/", authMiddleware, apiKeyController.create);
router.patch("/:id/email-connection", authMiddleware, apiKeyController.setEmailConnection);

export default router;
