import { Router } from 'express';
import rateLimit from "express-rate-limit";

import { scheduleController } from '../controllers/scheduleController.js';
import { authMiddleware } from '../middleware/authMiddleware.js';

const router = Router();
const emailGenerationLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    code: "EMAIL_GENERATION_RATE_LIMITED",
    message: "Too many email generations. Please try again later.",
  },
});

router.post(
  "/generate-email",
  authMiddleware,
  emailGenerationLimit,
  scheduleController.generateEmail,
);

router.get(
  '/',
  authMiddleware,
  scheduleController.getSchedules
);

router.post(
  '/',
  authMiddleware,
  scheduleController.createSchedule
);

router.post("/send-now", authMiddleware, scheduleController.sendNow);
router.patch("/:id", authMiddleware, scheduleController.updateSchedule);
router.post("/:id/pause", authMiddleware, scheduleController.pauseSchedule);
router.post("/:id/resume", authMiddleware, scheduleController.resumeSchedule);
router.delete("/:id", authMiddleware, scheduleController.cancelSchedule);

export default router;