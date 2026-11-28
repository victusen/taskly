import express from "express";
import rateLimit from "express-rate-limit";

import {
  createEmailConnection, 
  deleteEmailConnection,
  getProjectEmailConnection,
  listEmailConnections
} from "../controllers/emailConnectionsController.js";

import {
  startGoogleOAuth,
  googleOAuthCallback,
} from "../controllers/googleOAuthController.js";
import {
  confirmSmtpDomain,
  createSmtpDomainVerification,
  getSmtpDomainVerification,
} from "../controllers/smtpDomainVerificationController.js";

import {
  authMiddleware,
} from "../middleware/authMiddleware.js";

const router =
  express.Router();

const requestVerificationLimit = rateLimit({
  windowMs: 60_000,
  limit: 3,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    code: "VERIFICATION_RATE_LIMITED",
    message: "Too many verification requests. Wait a minute and try again.",
  },
});

const confirmVerificationLimit = rateLimit({
  windowMs: 10 * 60_000,
  limit: 8,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    code: "VERIFICATION_ATTEMPTS_LIMITED",
    message: "Too many code attempts. Request a new code and try again later.",
  },
});

router.post(
  "/domain-verifications",
  authMiddleware,
  requestVerificationLimit,
  createSmtpDomainVerification
);

router.post(
  "/domain-verifications/confirm",
  authMiddleware,
  confirmVerificationLimit,
  confirmSmtpDomain
);

router.get(
  "/domain-verifications/:connectionId",
  authMiddleware,
  getSmtpDomainVerification
);

router.post(
  "/",
  authMiddleware,
  createEmailConnection
);

router.get(
  "/", 
  authMiddleware, 
  listEmailConnections);

router.get(
  "/project/:projectId",
  authMiddleware,
  getProjectEmailConnection
);

router.get(
  "/google/start",
  authMiddleware,
  startGoogleOAuth
);

router.get(
  "/google/callback",
  googleOAuthCallback
);

router.delete(
  "/:id", 
  authMiddleware, 
  deleteEmailConnection);

export default router;
