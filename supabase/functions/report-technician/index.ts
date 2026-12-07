import { createClient } from "npm:@supabase/supabase-js@2.57.0";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const ALLOWED_ORIGIN = "https://najmaldeen-alt.github.io";
const BUCKET = "technician-photos";
const MAX_IMAGE_SIZE = 5 * 1024 * 1024;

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

async function hashIp(value: string) {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest))
    .map(byte => byte.toString(16).padStart(2, "0"))
    .join("");
}

async function validateEvidence(file: File): Promise<"jpg" | "png" | "webp"> {
  if (file.size <= 0 || file.size > MAX_IMAGE_SIZE) {
    throw new Error("يجب ألا يتجاوز حجم الصورة 5 ميجابايت.");
  }

  const bytes = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  const jpeg = file.type === "image/jpeg" &&
    bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  const png = file.type === "image/png" &&
    bytes.length >= 4 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
  const webp = file.type === "image/webp" &&
    bytes.length >= 12 && bytes[0] === 0x52 && bytes[1] === 0x49 &&
    bytes[2] === 0x46 && bytes[3] === 0x46 &&
    bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50;

  if (jpeg) return "jpg";
  if (png) return "png";
  if (webp) return "webp";
  throw new Error("الصورة غير صالحة. الأنواع المقبولة JPG وPNG وWEBP.");
}

async function queueOrphanEvidenceCleanup(path: string): Promise<boolean> {
  const { data, error } = await admin.rpc(
    "enqueue_orphan_report_photo_cleanup",
    { p_photo_path: path }
  );

  if (error) {
    console.error("Could not queue orphan report evidence:", error.message);
    return false;
  }

  if (!data?.queued) {
    if (data?.reason === "photo_is_referenced") {
      console.warn("Evidence path is already referenced by a saved report; leaving it untouched.");
      return true;
    }
    console.error("Orphan evidence was not queued:", data?.reason || "unknown reason");
    return false;
  }

  return true;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (req.method !== "POST") {
    return json({ error: "Method not allowed" }, 405);
  }

  const origin = req.headers.get("origin");
  if (origin && origin !== ALLOWED_ORIGIN) {
    return json({ error: "Origin not allowed" }, 403);
  }

  let uploadedPath: string | null = null;

  try {
    const form = await req.formData();
    const profileId = String(form.get("profile_id") || "");
    const reason = String(form.get("reason") || "");
    const details = String(form.get("details") || "").trim();
    const reporterContact = String(form.get("reporter_contact") || "").trim();
    const website = String(form.get("website") || "");
    const evidenceValue = form.get("evidence");
    const evidence = evidenceValue instanceof File && evidenceValue.size > 0
      ? evidenceValue
      : null;

    if (website.trim()) return json({ ok: true });

    const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
    const allowedReasons = [
      "معلومات غير صحيحة",
      "رقم لا يعمل",
      "محتوى مخالف",
      "انتحال أو احتيال",
      "أخرى"
    ];

    if (!uuidPattern.test(profileId) || !allowedReasons.includes(reason)) {
      return json({ error: "بيانات البلاغ غير مكتملة أو غير صحيحة." }, 400);
    }
    if (details.length > 700 || reporterContact.length > 120) {
      return json({ error: "تجاوزت البيانات الحد المسموح." }, 400);
    }

    const extension = evidence ? await validateEvidence(evidence) : null;

    const ip =
      req.headers.get("cf-connecting-ip") ||
      req.headers.get("x-real-ip") ||
      req.headers.get("x-forwarded-for")?.split(",").pop()?.trim() ||
      "unknown";
    const ipHash = await hashIp(ip);

    const { data: allowed, error: rateError } = await admin.rpc(
      "consume_report_rate_limit",
      { p_ip_hash: ipHash }
    );
    if (rateError) {
      console.error("Report rate-limit check failed:", rateError.message);
      return json({ error: "تعذر استقبال البلاغ حاليًا." }, 503);
    }
    if (!allowed) {
      return json({ error: "وصلت إلى الحد المؤقت للبلاغات. حاول بعد ساعة." }, 429);
    }

    const { data: profile, error: profileError } = await admin
      .from("technician_profiles")
      .select("id,name")
      .eq("id", profileId)
      .eq("is_published", true)
      .maybeSingle();

    if (profileError || !profile) {
      return json({ error: "الملف المطلوب غير متاح." }, 404);
    }

    if (evidence && extension) {
      uploadedPath = "reports/" + crypto.randomUUID() + "." + extension;
      const { error: uploadError } = await admin.storage
        .from(BUCKET)
        .upload(uploadedPath, evidence, {
          contentType: evidence.type,
          cacheControl: "3600",
          upsert: false
        });

      if (uploadError) {
        console.error("Report evidence upload failed:", uploadError.message);
        uploadedPath = null;
        return json({ error: "تعذر رفع صورة البلاغ. يمكنك إعادة المحاولة أو إرسال البلاغ دون صورة." }, 503);
      }
    }

    const { error: insertError } = await admin
      .from("technician_reports")
      .insert({
        profile_id: profile.id,
        technician_name: profile.name,
        reason,
        details,
        reporter_contact: reporterContact || null,
        photo_path: uploadedPath
      });

    if (insertError) {
      console.error("Report insert failed:", insertError.message);
      if (uploadedPath && await queueOrphanEvidenceCleanup(uploadedPath)) {
        uploadedPath = null;
      }
      return json({ error: "تعذر حفظ البلاغ حاليًا. يمكنك إعادة المحاولة لاحقًا." }, 503);
    }

    return json({ ok: true, message: "تم استلام البلاغ وسيتم مراجعته." });
  } catch (error) {
    console.error("Unexpected report error:", error);
    if (uploadedPath && await queueOrphanEvidenceCleanup(uploadedPath)) {
      uploadedPath = null;
    }
    const message = error instanceof Error ? error.message : "";
    return json({
      error: message.startsWith("يجب") || message.startsWith("الصورة")
        ? message
        : "تعذر معالجة البلاغ."
    }, 400);
  }
});
