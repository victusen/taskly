import { Router } from "express";
import { apiKeyController } from "../controllers/apiKeyController.js";
import { authMiddleware } from "../middleware/authMiddleware.js";

const router = Router();

router.get("/", authMiddleware, apiKeyController.list);
router.post("/", authMiddleware, apiKeyController.create);

export default router;
