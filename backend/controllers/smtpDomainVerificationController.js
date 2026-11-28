import {
  confirmSmtpDomainVerification,
  getSmtpDomainVerification as getSmtpDomainVerificationState,
  requestSmtpDomainVerification,
} from "../services/smtpDomainVerificationService.js";

function sendError(res, error, tag) {
  if (error?.status && error?.code) {
    return res.status(error.status).json({
      success: false,
      code: error.code,
      message: error.message,
    });
  }
  console.error(tag, error);
  return res.status(500).json({
    success: false,
    code: "SERVER_ERROR",
    message: "Could not verify this sending mailbox.",
  });
}

export async function createSmtpDomainVerification(req, res) {
  try {
    const data = await requestSmtpDomainVerification({
      user: req.user,
      userId: req.user.id,
      projectId: req.body?.projectId,
      senderEmail: req.body?.senderEmail,
      provider: req.body?.provider,
      acceptedTerms: req.body?.acceptedTerms,
    });
    return res.status(201).json({ success: true, data });
  } catch (error) {
    return sendError(res, error, "[SMTP DOMAIN VERIFICATION REQUEST]");
  }
}

export async function confirmSmtpDomain(req, res) {
  try {
    const data = await confirmSmtpDomainVerification({
      userId: req.user.id,
      projectId: req.body?.projectId,
      connectionId: req.body?.connectionId,
      code: req.body?.code,
    });
    return res.status(200).json({ success: true, data });
  } catch (error) {
    return sendError(res, error, "[SMTP DOMAIN VERIFICATION CONFIRM]");
  }
}

export async function getSmtpDomainVerification(req, res) {
  try {
    const data = await getSmtpDomainVerificationState({
      userId: req.user.id,
      projectId: req.query.project_id,
      connectionId: req.params.connectionId,
    });
    return res.status(200).json({ success: true, data });
  } catch (error) {
    return sendError(res, error, "[SMTP DOMAIN VERIFICATION LOOKUP]");
  }
}
