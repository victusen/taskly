import { ProjectAccessError } from "../services/projectAccessService.js";
import {
  InvitationValidationError,
} from "../utils/invitationValidation.js";
import {
  acceptInvitation,
  createInvitations,
  InvitationServiceError,
  listProjectMembers,
  removeProjectMember,
} from "../services/invitationService.js";

export const invitationController = {
  async create(req, res) {
    req.auditContext = {
      action: "invitation.send",
      projectId: req.body?.project_id || null,
    };
    try {
      const result = await createInvitations(
        req.user.id,
        req.user.email,
        req.body,
      );
      return res.status(result.failed_emails.length ? 207 : 201).json({
        success: true,
        data: result,
      });
    } catch (error) {
      if (error instanceof InvitationValidationError || error instanceof ProjectAccessError || error instanceof InvitationServiceError) {
        return res.status(error.status).json({
          success: false,
          code: error.code,
          message: error.message,
          fieldErrors: error.fieldErrors,
        });
      }

      console.error("[CREATE INVITATIONS]", {
        code: error.code || "UNKNOWN",
        message: error.message || "Unknown invitation insert error.",
      });
      return res.status(500).json({
        success: false,
        code: "SERVER_ERROR",
        message: "Could not save the invitation. Please try again.",
      });
    }
  },

  async accept(req, res) {
    req.auditContext = { action: "invitation.accept" };
    try {
      const data = await acceptInvitation(req.user.id, req.user.email, req.body?.token);
      req.auditContext = {
        ...req.auditContext,
        invitationId: data.invitation_id,
        projectId: data.project_id,
      };
      return res.status(200).json({ success: true, data });
    } catch (error) {
      if (error instanceof InvitationServiceError) {
        return res.status(error.status).json({
          success: false,
          code: error.code,
          message: error.message,
        });
      }
      console.error("[ACCEPT INVITATION]", {
        code: error.code || "UNKNOWN",
        message: error.message || "Unknown invitation acceptance error.",
      });
      return res.status(500).json({
        success: false,
        code: "INVITATION_ACCEPT_FAILED",
        message: "Could not accept this invitation. Please try again.",
      });
    }
  },

  async listMembers(req, res) {
    req.auditContext = {
      action: "project.members.list",
      projectId: req.params.projectId,
    };
    try {
      const data = await listProjectMembers(req.user.id, req.params.projectId);
      return res.status(200).json({ success: true, data });
    } catch (error) {
      if (error instanceof InvitationServiceError) {
        return res.status(error.status).json({
          success: false,
          code: error.code,
          message: error.message,
        });
      }
      console.error("[LIST PROJECT MEMBERS]", error);
      return res.status(500).json({
        success: false,
        code: "MEMBERS_LOAD_FAILED",
        message: "Could not load this project's members.",
      });
    }
  },

  async removeMember(req, res) {
    req.auditContext = {
      action: "project.member.remove",
      projectId: req.params.projectId,
      membershipId: req.params.membershipId,
    };
    try {
      const data = await removeProjectMember(
        req.user.id,
        req.params.projectId,
        req.params.membershipId,
      );
      return res.status(200).json({ success: true, data });
    } catch (error) {
      if (error instanceof InvitationServiceError) {
        return res.status(error.status).json({
          success: false,
          code: error.code,
          message: error.message,
        });
      }
      console.error("[REMOVE PROJECT MEMBER]", error);
      return res.status(500).json({
        success: false,
        code: "MEMBER_REMOVE_FAILED",
        message: "Could not remove this project member.",
      });
    }
  },
};
