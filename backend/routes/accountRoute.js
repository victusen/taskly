import { Router } from "express";
import { supabase } from "../config/supabase.js";
import { authMiddleware } from "../middleware/authMiddleware.js";
import { effectivePlanTier } from "../services/planService.js";
import { shouldShowFreePlanBanner } from "../utils/freePlanBannerEligibility.js";

const router = Router();

export async function loadUserPaymentHistory(userId, database = supabase) {
  const { data, error } = await database
    .from("payments")
    .select("status, resolved_at, created_at")
    .eq("user_id", userId)
    .order("resolved_at", { ascending: false, nullsFirst: false })
    .limit(50);

  if (error) throw error;
  if (!Array.isArray(data)) {
    throw new Error("Supabase returned an invalid payment history result.");
  }
  return data.map((payment) => ({
    status: payment.status,
    resolved_at: payment.resolved_at,
    created_at: payment.created_at,
  }));
}

router.get("/payments", authMiddleware, async (req, res) => {
  try {
    const payments = await loadUserPaymentHistory(req.user.id);
    return res.status(200).json({ success: true, data: { payments } });
  } catch (error) {
    console.error("[BILLING PAYMENT HISTORY] Could not load payment history:", error);
    return res.status(500).json({
      success: false,
      code: "BILLING_HISTORY_UNAVAILABLE",
      message: "Could not load your payment history.",
    });
  }
});

/* The one place the frontend learns the effective plan. Expiry is checked here, not trusted from a stored word. */
router.get("/", authMiddleware, async (req, res) => {
  const { data, error } = await supabase
    .from("users")
    .select("email, created_at, plan_tier, billing_cycle_ends_at")
    .eq("id", req.user.id)
    .maybeSingle();

  if (error) {
    return res.status(500).json({ success: false, code: "SERVER_ERROR", message: "Could not load your account." });
  }

  const now = new Date();
  const plan = effectivePlanTier(data, now);
  const showFreePlanBanner = shouldShowFreePlanBanner(plan, data?.created_at, now);
  const isTimeLimitedPlan = plan === "paid" || plan === "business";
  const cycleEnd = data?.billing_cycle_ends_at
    ? new Date(data.billing_cycle_ends_at)
    : null;
  const cycleIsCurrent = cycleEnd !== null && Number.isFinite(cycleEnd.getTime()) && cycleEnd > new Date();

  return res.status(200).json({
    success: true,
    data: {
      email: data?.email ?? null,
      plan,
      plan_tier: plan,
      show_free_plan_banner: showFreePlanBanner,
      billing_cycle_ends_at:
        isTimeLimitedPlan && cycleIsCurrent
          ? data.billing_cycle_ends_at
          : null,
    },
  });
});

export default router;