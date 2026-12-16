DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'invitations_supported_role_check'
      AND conrelid = 'public.invitations'::regclass
  ) THEN
    ALTER TABLE public.invitations
      ADD CONSTRAINT invitations_supported_role_check
      CHECK (role IN ('admin', 'editor', 'viewer')) NOT VALID;
  END IF;
END;
$$;

CREATE TABLE IF NOT EXISTS public.workspace_memberships (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  project_id uuid NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  invitation_id uuid NULL REFERENCES public.invitations(id) ON DELETE SET NULL,
  role text NOT NULL CHECK (role IN ('admin', 'editor', 'viewer')),
  created_at timestamptz NOT NULL DEFAULT now(),
  removed_at timestamptz NULL,
  removed_by uuid NULL REFERENCES public.users(id) ON DELETE SET NULL,
  CONSTRAINT workspace_memberships_not_self CHECK (owner_user_id <> user_id)
);

CREATE UNIQUE INDEX IF NOT EXISTS workspace_memberships_active_account_unique
  ON public.workspace_memberships (owner_user_id, user_id)
  WHERE project_id IS NULL AND removed_at IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS workspace_memberships_active_project_unique
  ON public.workspace_memberships (project_id, user_id)
  WHERE project_id IS NOT NULL AND removed_at IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS workspace_memberships_invitation_unique
  ON public.workspace_memberships (invitation_id)
  WHERE invitation_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS workspace_memberships_user_active_idx
  ON public.workspace_memberships (user_id)
  WHERE removed_at IS NULL;

CREATE INDEX IF NOT EXISTS workspace_memberships_owner_active_idx
  ON public.workspace_memberships (owner_user_id, project_id, user_id)
  WHERE removed_at IS NULL;

ALTER TABLE public.workspace_memberships ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.workspace_memberships FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.workspace_memberships TO service_role;

CREATE OR REPLACE FUNCTION public.accept_bzade_invitation(
  p_token_hash text,
  p_user_id uuid,
  p_email text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  invite public.invitations%ROWTYPE;
  project_owner_id uuid;
  membership_id uuid;
BEGIN
  IF p_token_hash IS NULL OR p_token_hash !~ '^[a-f0-9]{64}$'
     OR p_user_id IS NULL OR p_email IS NULL THEN
    RETURN jsonb_build_object('code', 'INVALID_INVITATION');
  END IF;

  SELECT * INTO invite
  FROM public.invitations
  WHERE token_hash = p_token_hash
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('code', 'INVALID_INVITATION');
  END IF;

  IF invite.status <> 'pending' THEN
    RETURN jsonb_build_object('code', 'INVITATION_NOT_PENDING');
  END IF;

  IF invite.expires_at <= now() THEN
    UPDATE public.invitations SET status = 'expired' WHERE id = invite.id;
    RETURN jsonb_build_object('code', 'INVITATION_EXPIRED');
  END IF;

  IF invite.invited_email <> lower(trim(p_email)) THEN
    RETURN jsonb_build_object('code', 'INVITATION_EMAIL_MISMATCH');
  END IF;

  IF invite.role NOT IN ('admin', 'editor', 'viewer') THEN
    RETURN jsonb_build_object('code', 'INVITATION_ROLE_UNSUPPORTED');
  END IF;

  IF invite.scope = 'project' THEN
    SELECT user_id INTO project_owner_id
    FROM public.projects
    WHERE id = invite.project_id AND status IN ('active', 'paused');

    IF project_owner_id IS NULL THEN
      RETURN jsonb_build_object('code', 'INVITATION_PROJECT_UNAVAILABLE');
    END IF;
  ELSIF invite.scope = 'account' THEN
    project_owner_id := invite.inviter_id;
  ELSE
    RETURN jsonb_build_object('code', 'INVITATION_SCOPE_UNSUPPORTED');
  END IF;

  BEGIN
    INSERT INTO public.workspace_memberships (
      owner_user_id, user_id, project_id, invitation_id, role
    )
    VALUES (
      project_owner_id,
      p_user_id,
      CASE WHEN invite.scope = 'project' THEN invite.project_id ELSE NULL END,
      invite.id,
      invite.role
    )
    RETURNING id INTO membership_id;
  EXCEPTION WHEN unique_violation THEN
    UPDATE public.invitations
    SET status = 'revoked', responded_at = now()
    WHERE id = invite.id;
    RETURN jsonb_build_object('code', 'ALREADY_A_MEMBER');
  END;

  UPDATE public.invitations
  SET status = 'accepted', responded_at = now()
  WHERE id = invite.id;

  RETURN jsonb_build_object(
    'code', 'ACCEPTED',
    'membership_id', membership_id,
    'scope', invite.scope,
    'project_id', invite.project_id,
    'invitation_id', invite.id
  );
END;
$$;

REVOKE ALL ON FUNCTION public.accept_bzade_invitation(text, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.accept_bzade_invitation(text, uuid, text) TO service_role;

CREATE OR REPLACE FUNCTION public.remove_bzade_membership(
  p_owner_user_id uuid,
  p_project_id uuid,
  p_membership_id uuid,
  p_removed_by uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  membership public.workspace_memberships%ROWTYPE;
  removed_at_value timestamptz := now();
BEGIN
  IF p_owner_user_id IS NULL OR p_project_id IS NULL
     OR p_membership_id IS NULL OR p_removed_by IS NULL
     OR p_owner_user_id <> p_removed_by THEN
    RETURN jsonb_build_object('code', 'INVALID_REQUEST');
  END IF;

  SELECT * INTO membership
  FROM public.workspace_memberships
  WHERE id = p_membership_id
    AND owner_user_id = p_owner_user_id
    AND removed_at IS NULL
    AND (project_id = p_project_id OR project_id IS NULL)
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('code', 'MEMBER_NOT_FOUND');
  END IF;

  IF membership.project_id IS NULL THEN
    UPDATE public.workspace_memberships
    SET removed_at = removed_at_value, removed_by = p_removed_by
    WHERE owner_user_id = p_owner_user_id
      AND user_id = membership.user_id
      AND removed_at IS NULL;
  ELSE
    UPDATE public.workspace_memberships
    SET removed_at = removed_at_value, removed_by = p_removed_by
    WHERE id = membership.id AND removed_at IS NULL;
  END IF;

  RETURN jsonb_build_object(
    'code', 'REMOVED',
    'id', membership.id,
    'user_id', membership.user_id,
    'project_id', membership.project_id,
    'role', membership.role,
    'removed_at', removed_at_value,
    'scope', CASE WHEN membership.project_id IS NULL THEN 'account' ELSE 'project' END
  );
END;
$$;

REVOKE ALL ON FUNCTION public.remove_bzade_membership(uuid, uuid, uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.remove_bzade_membership(uuid, uuid, uuid, uuid) TO service_role;
