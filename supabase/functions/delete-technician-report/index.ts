import { createClient } from "npm:@supabase/supabase-js@2.57.0";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const ALLOWED_ORIGIN = "https://najmaldeen-alt.github.io";
const BUCKET = "technician-photos";

const corsHeaders = {
  "Access-Control-Allow-Origin": ALLOWED_ORIGIN,
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin"
};

const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false }
});

function json(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json; charset=utf-8" }
  });
}

async function requireAdmin(req: Request) {
  const header = req.headers.get("authorization") || "";
  const token = header.replace(/^Bearer\s+/i, "").trim();
  if (!token) return null;

  const { data: authData, error: authError } = await admin.auth.getUser(token);
  if (authError || !authData.user) return null;

  const { data: adminRow, error: adminError } = await admin
    .from("admins")
    .select("user_id")
    .eq("user_id", authData.user.id)
    .maybeSingle();

  if (adminError || !adminRow) return null;
  return authData.user;
}

async function listPending() {
  const { data, error } = await admin.rpc("list_report_photo_cleanups");
  if (error) throw new Error("تعذر قراءة قائمة تنظيف الصور.");
  return Array.isArray(data) ? data : [];
}

async function processPending(maxItems = 10) {
  let processed = 0;
  let lastError = "";

  for (let i = 0; i < maxItems; i++) {
    const { data: claimed, error: claimError } = await admin.rpc("claim_report_photo_cleanup");
    if (claimError) {
      lastError = "تعذر حجز مهمة تنظيف الصورة.";
      break;
    }

    const task = Array.isArray(claimed) ? claimed[0] : null;
    if (!task) break;

    try {
      const match = String(task.photo_path || "").match(/^reports\/([^/]+)$/);
      if (!match) throw new Error("مسار صورة غير صالح؛ بقيت المهمة في قائمة التنظيف.");

      const filename = match[1];
      const { data: objects, error: listError } = await admin.storage
        .from(BUCKET)
        .list("reports", { search: filename, limit: 100 });

      if (listError) throw new Error("تعذر التحقق من وجود الصورة في التخزين.");

      const exists = Array.isArray(objects) && objects.some(item => item.name === filename);
      if (exists) {
        const { error: removeError } = await admin.storage
          .from(BUCKET)
          .remove([task.photo_path]);
        if (removeError) throw new Error("تعذر حذف الصورة من التخزين.");
      }

      const { data: completed, error: finishError } = await admin.rpc(
        "finish_report_photo_cleanup",
        { p_report_id: task.report_id, p_lease_token: task.lease_token }
      );

      if (finishError || completed !== true) {
        throw new Error("حُذفت الصورة أو لم تعد موجودة، لكن تعذر تأكيد إغلاق مهمة التنظيف.");
      }

      processed++;
    } catch (error) {
      const message = error instanceof Error ? error.message : "تعذر تنظيف الصورة.";
      const { data: released, error: releaseError } = await admin.rpc(
        "fail_report_photo_cleanup",
        {
          p_report_id: task.report_id,
          p_lease_token: task.lease_token,
          p_error: message
        }
      );

      lastError = releaseError || released !== true
        ? "تعذر تسجيل فشل مهمة التنظيف؛ ستتاح إعادة المحاولة بعد انتهاء مهلة الحجز."
        : message;
      break;
    }
  }

  return { processed, error: lastError };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const origin = req.headers.get("origin");
  if (origin && origin !== ALLOWED_ORIGIN) return json({ error: "Origin not allowed" }, 403);

  try {
    const user = await requireAdmin(req);
    if (!user) return json({ error: "غير مخوّل لتنفيذ هذا الإجراء." }, 401);

    const body = await req.json().catch(() => ({}));
    const action = String(body.action || "");

    if (action === "list_pending") {
      const tasks = await listPending();
      return json({ ok: true, tasks });
    }

    if (action === "retry_pending") {
      const result = await processPending(20);
      const tasks = await listPending();
      return json({
        ok: true,
        processed: result.processed,
        pending: tasks.length,
        error: result.error || null
      });
    }

    if (action === "delete_report") {
      const reportId = String(body.report_id || "");
      const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
      if (!uuidPattern.test(reportId)) {
        return json({ error: "معرّف البلاغ غير صالح." }, 400);
      }

      const { data: deletion, error: deleteError } = await admin.rpc(
        "delete_technician_report_atomic",
        { p_report_id: reportId }
      );

      if (deleteError) {
        console.error("Atomic report deletion failed:", deleteError.message);
        return json({ error: "تعذر حذف البلاغ. لم يتم تأكيد الحذف." }, 500);
      }

      if (!deletion?.deleted) {
        const messages: Record<string, string> = {
          not_found: "البلاغ غير موجود أو سبق حذفه.",
          not_reviewed: "لا يمكن حذف البلاغ قبل مراجعته أو إغلاقه.",
          unsafe_photo_path: "مسار صورة البلاغ غير آمن؛ لم يُحذف البلاغ.",
          photo_path_in_use: "الصورة مرتبطة ببلاغ آخر؛ لم يُحذف البلاغ.",
          photo_already_queued: "الصورة موجودة في قائمة تنظيف سابقة؛ لم يُحذف البلاغ."
        };
        return json({ error: messages[deletion?.reason] || "لم يتم حذف البلاغ." }, 409);
      }

      const cleanup = await processPending(10);
      const tasks = await listPending();

      return json({
        ok: true,
        report_deleted: true,
        processed: cleanup.processed,
        cleanup_pending: tasks.some((task: { report_id: string }) => task.report_id === reportId),
        pending_count: tasks.length,
        cleanup_error: cleanup.error || null
      });
    }

    return json({ error: "الإجراء المطلوب غير معروف." }, 400);
  } catch (error) {
    console.error("Report deletion function error:", error);
    return json({ error: "تعذر إكمال العملية حاليًا. حدّث لوحة الإدارة للتحقق من الحالة." }, 500);
  }
});
