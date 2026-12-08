const SUPABASE_URL = "https://sgclvofeonulndanlpcg.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable_T7cUFsqXKav3L90kO5IAJQ_t8OSQZWG";
const BUCKET = "technician-photos";

const client = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
const $ = id => document.getElementById(id);

let currentFilter = "pending";
let cachedProfilesByUserId = new Map();
let cachedProfilesById = new Map();
let cachedLivePhotoPaths = new Set();
let adminSearchTimer = null;

function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, c => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  }[c]));
}

function normalizeSearch(value) {
  return String(value ?? "")
    .replace(/[٠-٩]/g, d => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)))
    .toLowerCase()
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .trim();
}

function safeAdminError(err, fallback) {
  const msg = String(err?.message || "");
  if (msg.toLowerCase().includes("invalid login credentials")) {
    return "البريد الإلكتروني أو كلمة المرور غير صحيحة.";
  }
  if (msg.toLowerCase().includes("network") || msg.toLowerCase().includes("failed to fetch")) {
    return "تعذر الاتصال بالخادم، تحقق من الاتصال.";
  }
  return fallback + (msg ? " (" + msg + ")" : "");
}

/* التأكد من أن الحساب مسؤول */
async function checkAdmin() {
  const { data: { user }, error: userError } = await client.auth.getUser();

  if (userError || !user) {
    showLogin();
    return false;
  }

  const { data, error } = await client
    .from("admins")
    .select("user_id")
    .eq("user_id", user.id)
    .maybeSingle();

  if (error) {
    showLogin();
    $("loginStatus").textContent = safeAdminError(error, "تعذر التحقق من صلاحيات الحساب بسبب مشكلة اتصال. لم يتم تسجيل خروجك.");
    return false;
  }

  if (!data) {
    await client.auth.signOut();
    showLogin();
    $("loginStatus").textContent = "هذا الحساب غير مخوّل لإدارة الموقع.";
    return false;
  }

  $("loginBox").hidden = true;
  $("dashboard").hidden = false;
  return true;
}

function showLogin() {
  $("loginBox").hidden = false;
  $("dashboard").hidden = true;
}

/* تسجيل الدخول */
$("loginForm").addEventListener("submit", async event => {
  event.preventDefault();
  const submitBtn = event.currentTarget.querySelector('button[type="submit"]');
  if (submitBtn) submitBtn.disabled = true;
  $("loginStatus").textContent = "جارٍ تسجيل الدخول...";

  try {
    const email = $("email").value.trim();
    const password = $("password").value;

    const { error } = await client.auth.signInWithPassword({ email, password });
    if (error) {
      $("loginStatus").textContent = safeAdminError(error, "فشل تسجيل الدخول");
      return;
    }

    if (await checkAdmin()) {
      $("loginStatus").textContent = "";
      await refreshAll();
    }
  } catch (error) {
    $("loginStatus").textContent = safeAdminError(error, "تعذر إكمال تسجيل الدخول حاليًا.");
  } finally {
    if (submitBtn) submitBtn.disabled = false;
  }
});

/* توقيع جميع صور الطلبات المعروضة بدفعة واحدة */
async function signAllImages(rows) {
  const paths = [];
  for (const item of rows) {
    if (Array.isArray(item.photos)) {
      item.photos.forEach(p => { if (p) paths.push(p); });
    }
  }
  const uniquePaths = [...new Set(paths)];
  const map = new Map();
  if (!uniquePaths.length) return map;

  for (let start = 0; start < uniquePaths.length; start += 50) {
    try {
      const { data, error } = await client.storage
        .from(BUCKET)
        .createSignedUrls(uniquePaths.slice(start, start + 50), 3600);
      if (error || !Array.isArray(data)) continue;
      data.forEach(row => {
        if (row?.path && row?.signedUrl) map.set(row.path, row.signedUrl);
      });
    } catch {
      /* تعذر توقيع صورة لا يمنع تحميل بقية الطلبات */
    }
  }
  return map;
}

function renderImagesHtml(paths, signedMap) {
  if (!Array.isArray(paths) || !paths.length) return "";
  return paths
    .map(path => {
      const url = signedMap.get(path);
      if (!url) return "";
      return `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer"><img src="${esc(url)}" alt="صورة أعمال الفني" loading="lazy"></a>`;
    })
    .join("");
}

function isEditApplication(item, profile) {
  return Boolean(
    item.status === "pending" &&
    profile &&
    profile.is_published &&
    profile.application_id !== item.id
  );
}

/* عرض الطلبات وطلبات التعديل */
async function loadRequests() {
  const refreshBtn = $("refreshBtn");
  if (refreshBtn) refreshBtn.disabled = true;
  $("adminStatus").textContent = "جارٍ تحميل السجلات...";
  $("requests").innerHTML = "";

  try {
    const [applicationsResult, profilesResult] = await Promise.all([
      client.from("technician_applications").select("*").order("created_at", { ascending: false }),
      client.from("technician_profiles").select("id,user_id,application_id,is_published,name,phone,city,areas,categories,description,photos")
    ]);

    if (applicationsResult.error) {
      $("adminStatus").textContent = safeAdminError(applicationsResult.error, "تعذر تحميل السجلات");
      return;
    }
    if (profilesResult.error) {
      $("adminStatus").textContent = safeAdminError(profilesResult.error, "تعذر تحميل الملفات");
      return;
    }

    const rows = applicationsResult.data || [];
    const profiles = profilesResult.data || [];

    cachedProfilesByUserId = new Map();
    cachedProfilesById = new Map();
    cachedLivePhotoPaths = new Set();

    profiles.forEach(p => {
      if (p.user_id) cachedProfilesByUserId.set(p.user_id, p);
      cachedProfilesById.set(p.id, p);
      if (p.is_published && Array.isArray(p.photos)) {
        p.photos.forEach(path => { if (path) cachedLivePhotoPaths.add(path); });
      }
    });

    const counts = { pending: 0, approved: 0, rejected: 0, edits: 0 };
    rows.forEach(item => {
      if (counts[item.status] !== undefined) counts[item.status]++;
      const profile = item.user_id ? cachedProfilesByUserId.get(item.user_id) : null;
      if (isEditApplication(item, profile)) counts.edits++;
    });

    const publishedCount = profiles.filter(p => p.is_published).length;
    if ($("totalCount")) $("totalCount").textContent = rows.length;
    if ($("publishedCount")) $("publishedCount").textContent = publishedCount;
    if ($("pendingCount")) $("pendingCount").textContent = counts.pending;
    if ($("editCount")) $("editCount").textContent = counts.edits;
    if ($("approvedCount")) $("approvedCount").textContent = counts.approved;
    if ($("rejectedCount")) $("rejectedCount").textContent = counts.rejected;

    const term = normalizeSearch($("adminSearch")?.value || "");
    const filtered = rows.filter(item => {
      const profile = item.user_id ? cachedProfilesByUserId.get(item.user_id) : null;
      const matchesFilter = currentFilter === "all"
        ? true
        : currentFilter === "edits"
          ? isEditApplication(item, profile)
          : item.status === currentFilter;

      if (!matchesFilter) return false;
      if (!term) return true;

      const haystack = normalizeSearch([
        item.name,
        item.phone,
        item.city,
        item.description,
        ...(Array.isArray(item.areas) ? item.areas : []),
        ...(Array.isArray(item.categories) ? item.categories : [])
      ].join(" "));

      return haystack.includes(term);
    });

    $("adminStatus").textContent = "السجلات المعروضة: " + filtered.length + " من " + rows.length;

    if (!filtered.length) {
      $("requests").innerHTML = '<div class="admin-empty">لا توجد سجلات تطابق هذا العرض.</div>';
      return;
    }

    const signedMap = await signAllImages(filtered);
    const labels = { pending: "قيد المراجعة", approved: "مقبول", rejected: "مرفوض" };

    for (const item of filtered) {
      const card = document.createElement("article");
      card.className = "request";

      const profile = item.user_id ? cachedProfilesByUserId.get(item.user_id) : null;
      const isEdit = isEditApplication(item, profile);
      const isCurrentLive = Boolean(profile && profile.is_published && profile.application_id === item.id);
      const isSuperseded = Boolean(item.status === "approved" && profile && profile.application_id !== item.id);

      const images = renderImagesHtml(item.photos, signedMap);
      const areas = Array.isArray(item.areas) ? item.areas.join("، ") : "";
      const categories = Array.isArray(item.categories) ? item.categories.join("، ") : "";
      const dateStr = item.created_at ? new Date(item.created_at).toLocaleString("ar-SA") : "";

      let statusBadges = `<span class="status-pill ${esc(item.status)}">${esc(labels[item.status] || item.status || "غير معروف")}</span>`;
      if (isEdit) {
        statusBadges += ' <span class="status-pill edit">طلب تعديل لملف منشور</span>';
      } else if (isCurrentLive) {
        statusBadges += ' <span class="status-pill approved">منشور حاليًا</span>';
      } else if (isSuperseded) {
        statusBadges += ' <span class="status-pill">نسخة سابقة (استُبدلت بطلب أحدث)</span>';
      }

      let actions = "";
      if (item.status === "pending") {
        actions =
          '<button class="approve" type="button" data-status="approved">' + (isEdit ? "اعتماد التعديل ونشره" : "موافقة ونشر") + '</button>' +
          '<button class="reject" type="button" data-status="rejected">' + (isEdit ? "رفض التعديل (يبقى القديم)" : "رفض الطلب") + '</button>';
      } else if (item.status === "rejected") {
        actions =
          '<button class="restore" type="button" data-status="pending">إرجاع إلى المراجعة</button>' +
          '<button class="delete-request" type="button" data-delete="true">حذف الطلب وصوره</button>';
      } else if (item.status === "approved") {
        if (isCurrentLive) {
          actions = '<button class="restore" type="button" data-status="pending">إلغاء النشر وإعادته للمراجعة</button>';
        } else if (!isSuperseded) {
          actions = '<button class="restore" type="button" data-status="pending">إعادة إلى المراجعة</button>';
        }
      }

      const diffHtml = isEdit ? `
        <div class="edit-diff">
          <strong>البيانات المنشورة حاليًا (تبقى ظاهرة حتى الموافقة):</strong>
          <p><b>الاسم:</b> ${esc(profile.name)} | <b>الهاتف:</b> ${esc(profile.phone)}</p>
          <p><b>الموقع:</b> ${esc(profile.city)} - ${esc((profile.areas || []).join("، "))}</p>
          <p><b>التخصصات:</b> ${esc((profile.categories || []).join("، "))}</p>
          <p><b>الوصف:</b> ${esc(profile.description || "—")}</p>
        </div>
      ` : "";

      card.innerHTML = `
        <div class="request-head">
          <h3>${esc(item.name)}</h3>
          <div class="status-pills">${statusBadges}</div>
        </div>
        ${diffHtml}
        <p><b>الهاتف:</b> ${esc(item.phone)}</p>
        <p><b>المدينة والأحياء:</b> ${esc(item.city)} - ${esc(areas)}</p>
        <p><b>التخصصات:</b> ${esc(categories)}</p>
        <p><b>الوصف:</b> ${esc(item.description || "—")}</p>
        ${dateStr ? `<p class="muted"><b>تاريخ الإرسال:</b> ${esc(dateStr)}</p>` : ""}
        <div class="request-images">${images}</div>
        <div class="actions">${actions}</div>
      `;

      card.querySelectorAll("[data-status]").forEach(button => {
        button.addEventListener("click", () => {
          updateStatus(item, button.dataset.status, card).catch(() => {
            $("adminStatus").textContent = "تعذر تنفيذ الإجراء بسبب مشكلة اتصال. حدّث القائمة للتحقق من الحالة.";
            setCardBusy(card, false);
          });
        });
      });
      card.querySelector("[data-delete]")?.addEventListener("click", () => {
        deleteRejectedApplication(item, card).catch(() => {
          $("adminStatus").textContent = "تعذر إكمال الحذف بسبب مشكلة اتصال. حدّث القائمة قبل إعادة المحاولة.";
          setCardBusy(card, false);
        });
      });
      $("requests").appendChild(card);
    }
  } catch {
    $("adminStatus").textContent = "تعذر تحميل السجلات بسبب مشكلة اتصال مؤقتة. حاول تحديث القائمة.";
  } finally {
    if (refreshBtn) refreshBtn.disabled = false;
  }
}

function setCardBusy(card, busy) {
  card?.querySelectorAll("button").forEach(btn => { btn.disabled = busy; });
}

/* حذف الطلب المرفوض أولًا، ثم تنظيف الصور التي لم تعد مستخدمة */
async function deleteRejectedApplication(item, card) {
  if (item.status !== "rejected") return;
  if (!confirm("سيتم حذف الطلب المرفوض نهائيًا، ثم حذف صوره التي لا تستخدمها أي طلبات أو ملفات منشورة. لا يمكن التراجع. هل تريد المتابعة؟")) return;

  setCardBusy(card, true);
  $("adminStatus").textContent = "جارٍ حذف الطلب المرفوض...";

  const { data: deletedRows, error: deleteError } = await client
    .from("technician_applications")
    .delete()
    .eq("id", item.id)
    .eq("status", "rejected")
    .select("id");

  if (deleteError) {
    $("adminStatus").textContent = "تعذر حذف سجل الطلب: " + deleteError.message;
    setCardBusy(card, false);
    return;
  }

  if (!deletedRows?.length) {
    $("adminStatus").textContent = "لم يُحذف الطلب؛ ربما تغيرت حالته أو حُذف مسبقًا. حدّث القائمة.";
    await loadRequests();
    return;
  }

  const paths = [...new Set(Array.isArray(item.photos) ? item.photos.filter(Boolean) : [])];
  const safePathsToDelete = [];

  for (const path of paths) {
    if (cachedLivePhotoPaths.has(path)) continue;

    const [applicationRefs, profileRefs] = await Promise.all([
      client.from("technician_applications").select("id").contains("photos", [path]).limit(1),
      client.from("technician_profiles").select("id").contains("photos", [path]).limit(1)
    ]);

    if (applicationRefs.error || profileRefs.error) {
      $("adminStatus").textContent = "حُذف الطلب، لكن تعذر التحقق من استخدام بعض الصور؛ لم نحذف الصور لتجنب إتلاف طلب آخر.";
      await loadRequests();
      return;
    }

    if (!applicationRefs.data?.length && !profileRefs.data?.length) {
      safePathsToDelete.push(path);
    }
  }
  if (safePathsToDelete.length) {
    const { error: photoError } = await client.storage.from(BUCKET).remove(safePathsToDelete);
    if (photoError) {
      $("adminStatus").textContent = "حُذف الطلب، لكن تعذر تنظيف بعض صوره غير المستخدمة: " + photoError.message;
      await loadRequests();
      return;
    }
  }

  $("adminStatus").textContent = "تم حذف الطلب المرفوض وتنظيف صوره غير المستخدمة بنجاح.";
  await loadRequests();
}

async function callReportDeletionFunction(action, payload = {}) {
  const { data: { session }, error: sessionError } = await client.auth.getSession();
  if (sessionError || !session?.access_token) {
    throw new Error("انتهت جلسة الإدارة. سجّل الدخول مرة أخرى.");
  }

  const response = await fetch(SUPABASE_URL + "/functions/v1/delete-technician-report", {
    method: "POST",
    headers: {
      "apikey": SUPABASE_ANON_KEY,
      "Authorization": "Bearer " + session.access_token,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({ action, ...payload })
  });

  const result = await response.json().catch(() => ({}));
  if (!response.ok || result.ok === false) {
    throw new Error(result.error || "تعذر تنفيذ عملية إدارة البلاغ.");
  }
  return result;
}

async function syncPendingReportCleanups() {
  const status = $("reportCleanupStatus");
  const retryButton = $("retryReportCleanupBtn");
  if (!status) return;

  try {
    const result = await callReportDeletionFunction("list_pending");
    const tasks = Array.isArray(result.tasks) ? result.tasks : [];
    status.textContent = tasks.length
      ? "صور بانتظار التنظيف: " + tasks.length + ". لم تُحذف أي صورة لم يكتمل التحقق منها."
      : "لا توجد صور معلقة للتنظيف.";
    if (retryButton) retryButton.hidden = tasks.length === 0;
  } catch (error) {
    status.textContent = "تعذر التحقق من قائمة تنظيف الصور: " + (error.message || "خطأ اتصال.");
    if (retryButton) retryButton.hidden = true;
  }
}

async function deleteReviewedReport(item, card) {
  if (!["reviewed", "dismissed"].includes(item.status)) return;
  if (!confirm("سيُحذف سجل البلاغ نهائيًا. وإذا أرفق صورة، فستدخل قائمة تنظيف آمنة ولا تُزال إلا بعد التحقق من أنها تخص هذا البلاغ وحده. هل تريد المتابعة؟")) return;

  setCardBusy(card, true);
  $("reportsStatus").textContent = "جارٍ حذف البلاغ وإضافة صورته إلى مسار التنظيف الآمن...";

  try {
    const result = await callReportDeletionFunction("delete_report", { report_id: item.id });
    if (result.report_deleted !== true) {
      throw new Error("لم يؤكد الخادم حذف سجل البلاغ. حدّث القائمة للتحقق من حالته.");
    }

    await refreshAll();

    const cleanupPending = result.cleanup_pending === true;
    const pendingCount = Number(result.pending_count || 0);
    if (cleanupPending || result.cleanup_error || pendingCount > 0) {
      $("reportsStatus").textContent =
        "حُذف سجل البلاغ، لكن لا يمكن تأكيد اكتمال تنظيف الصور. المهام المعلقة حاليًا: " +
        pendingCount + "." +
        (result.cleanup_error ? " تفاصيل: " + result.cleanup_error : "") +
        " راجع حالة التنظيف قبل اعتبار العملية مكتملة.";
    } else {
      $("reportsStatus").textContent = "تم حذف سجل البلاغ والتحقق من خلو قائمة تنظيف الصور من المهام المعلقة.";
    }
  } catch (error) {
    $("reportsStatus").textContent = error.message || "تعذر حذف البلاغ. حدّث القائمة للتحقق من حالته.";
    setCardBusy(card, false);
  }
}

async function retryPendingReportCleanups() {
  const button = $("retryReportCleanupBtn");
  if (button) button.disabled = true;
  $("reportCleanupStatus").textContent = "جارٍ إعادة محاولة تنظيف الصور المعلقة...";

  try {
    const result = await callReportDeletionFunction("retry_pending");
    await loadReports();

    const processed = Number(result.processed || 0);
    const pending = Number(result.pending || 0);
    if (result.error) {
      $("reportCleanupStatus").textContent =
        "تعذر إكمال تنظيف الصور. تمت معالجة " + processed +
        " مهمة، وما زال عدد المهام المعلقة " + pending + ". التفاصيل: " + result.error;
    } else if (pending > 0) {
      $("reportCleanupStatus").textContent =
        "انتهت المحاولة، لكنها لم تُكمل التنظيف. تمت معالجة " + processed +
        " مهمة، وما زال عدد المهام المعلقة " + pending + ".";
    } else {
      $("reportCleanupStatus").textContent =
        "اكتمل تنظيف الصور المعلقة بنجاح. تمت معالجة " + processed + " مهمة، ولا توجد مهام متبقية.";
    }
    if (button) button.hidden = pending === 0;
  } catch (error) {
    $("reportCleanupStatus").textContent = error.message || "تعذرت إعادة المحاولة.";
  } finally {
    if (button) button.disabled = false;
  }
}

/* تحميل بلاغات الزوار مع ربط مباشر بملف الفني */
async function loadReports() {
  const status = $("reportsStatus");
  const host = $("reportsList");
  const refreshBtn = $("refreshReportsBtn");
  if (!status || !host) return;

  if (refreshBtn) refreshBtn.disabled = true;
  status.textContent = "جارٍ تحميل البلاغات...";
  host.innerHTML = "";

  try {
    const { data, error } = await client
      .from("technician_reports")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(100);

    if (error) {
      status.textContent = "تعذر تحميل البلاغات: " + error.message;
      return;
    }

    const rows = data || [];
    await syncPendingReportCleanups();
    const reportPhotoPaths = [...new Set(rows.map(item => item.photo_path).filter(Boolean))];
    const reportPhotoUrls = new Map();
    if (reportPhotoPaths.length) {
      for (let start = 0; start < reportPhotoPaths.length; start += 50) {
        try {
          const { data: signedPhotos, error: signedError } = await client.storage
            .from(BUCKET)
            .createSignedUrls(reportPhotoPaths.slice(start, start + 50), 3600);
          if (signedError || !Array.isArray(signedPhotos)) continue;
          signedPhotos.forEach(photo => {
            if (photo?.path && photo?.signedUrl) reportPhotoUrls.set(photo.path, photo.signedUrl);
          });
        } catch {
          /* تبقى البلاغات ظاهرة حتى لو تعذر تحميل بعض الصور */
        }
      }
    }
    const openCount = rows.filter(item => item.status === "open").length;
    if ($("reportCount")) $("reportCount").textContent = openCount;
    status.textContent = "البلاغات المفتوحة: " + openCount + " — إجمالي المعروض: " + rows.length;

    if (!rows.length) {
      host.innerHTML = '<div class="admin-empty">لا توجد بلاغات حتى الآن.</div>';
      return;
    }

    const labels = { open: "جديد", reviewed: "تمت المراجعة", dismissed: "مغلق" };

    for (const item of rows) {
      const card = document.createElement("article");
      card.className = "request";
      const profile = item.profile_id ? cachedProfilesById.get(item.profile_id) : null;
      const profileStatusText = profile
        ? (profile.is_published ? "منشور حاليًا" : "مخفي / غير منشور")
        : "غير موجود في الدليل";

      card.innerHTML =
        '<div class="request-head"><h3>' + esc(item.technician_name) + '</h3>' +
        '<div class="status-pills"><span class="status-pill ' + esc(item.status) + '">' + esc(labels[item.status] || item.status) + '</span>' +
        '<span class="status-pill">' + esc(profileStatusText) + '</span></div></div>' +
        '<p><b>سبب البلاغ:</b> ' + esc(item.reason) + '</p>' +
        '<p><b>التفاصيل:</b> ' + esc(item.details || "—") + '</p>' +
        '<p><b>وسيلة التواصل:</b> ' + esc(item.reporter_contact || "لم يترك وسيلة تواصل") + '</p>' +
        '<p><b>التاريخ:</b> ' + esc(new Date(item.created_at).toLocaleString("ar-SA")) + '</p>' +
        (item.photo_path && reportPhotoUrls.has(item.photo_path)
          ? '<div class="report-evidence"><b>صورة الدليل:</b><a href="' + esc(reportPhotoUrls.get(item.photo_path)) + '" target="_blank" rel="noopener noreferrer"><img src="' + esc(reportPhotoUrls.get(item.photo_path)) + '" alt="صورة مرفقة مع البلاغ" loading="lazy"></a></div>'
          : (item.photo_path ? '<p class="account-muted">تعذر تحميل صورة الدليل.</p>' : '<p class="account-muted">لم تُرفق صورة.</p>')) +
        '<div class="actions">' +
        (item.status !== "reviewed" ? '<button class="approve" type="button" data-report-status="reviewed">تمت المراجعة</button>' : "") +
        (item.status !== "dismissed" ? '<button class="reject" type="button" data-report-status="dismissed">إغلاق البلاغ</button>' : "") +
        (profile?.is_published && profile?.application_id ? '<button class="restore" type="button" data-unpublish="true">إلغاء نشر الملف</button>' : "") +
        (["reviewed", "dismissed"].includes(item.status) ? '<button class="delete-request" type="button" data-delete-report="true">حذف البلاغ نهائيًا</button>' : "") +
        '</div>';

      card.querySelectorAll("[data-report-status]").forEach(button => {
        button.addEventListener("click", () => {
          updateReportStatus(item.id, button.dataset.reportStatus, card).catch(() => {
            $("reportsStatus").textContent = "تعذر تحديث البلاغ بسبب مشكلة اتصال. حدّث القائمة للتحقق.";
            setCardBusy(card, false);
          });
        });
      });
      card.querySelector("[data-unpublish]")?.addEventListener("click", () => {
        unpublishFromReport(item, profile, card).catch(() => {
          $("reportsStatus").textContent = "تعذر إلغاء النشر بسبب مشكلة اتصال. حدّث القائمة للتحقق.";
          setCardBusy(card, false);
        });
      });
      card.querySelector("[data-delete-report]")?.addEventListener("click", () => {
        deleteReviewedReport(item, card).catch(() => {
          $("reportsStatus").textContent = "تعذر حذف البلاغ. حدّث القائمة للتحقق من الحالة.";
          setCardBusy(card, false);
        });
      });
      host.appendChild(card);
    }
  } catch {
    status.textContent = "تعذر تحميل البلاغات بسبب مشكلة اتصال مؤقتة. حاول تحديث القائمة.";
  } finally {
    if (refreshBtn) refreshBtn.disabled = false;
  }
}

async function unpublishFromReport(reportItem, profile, card) {
  if (!profile?.application_id) return;
  if (!confirm("سيتم إلغاء نشر ملف (" + (profile.name || reportItem.technician_name) + ") وإخفاؤه عن الزوار، مع تحديث البلاغ في عملية واحدة. هل تريد المتابعة؟")) return;

  setCardBusy(card, true);
  $("reportsStatus").textContent = "جارٍ إلغاء نشر الملف وتحديث البلاغ...";

  const { data, error } = await client.rpc("admin_unpublish_technician_from_report", {
    p_report_id: reportItem.id
  });

  if (error) {
    $("reportsStatus").textContent = "تعذر تنفيذ العملية دون تغيير جزئي: " + error.message;
    setCardBusy(card, false);
    return;
  }

  if (!data?.unpublished) {
    const reasons = {
      profile_not_found: "لم يعد الملف المرتبط بالبلاغ موجودًا.",
      application_link_missing: "لا يوجد طلب انضمام مرتبط بهذا الملف.",
      already_unpublished: "الملف غير منشور بالفعل."
    };
    $("reportsStatus").textContent = reasons[data?.reason] || "لم تكتمل العملية. حدّث القائمة للتحقق من الحالة.";
    setCardBusy(card, false);
    await refreshAll();
    return;
  }

  $("reportsStatus").textContent = "تم إلغاء نشر الملف وتحديث البلاغ بنجاح.";
  await refreshAll();
}

async function updateReportStatus(id, status, card) {
  const msg = status === "reviewed" ? "تأكيد وضع البلاغ كتمت مراجعته؟" : "تأكيد إغلاق البلاغ؟";
  if (!confirm(msg)) return;

  setCardBusy(card, true);
  $("reportsStatus").textContent = "جارٍ تحديث البلاغ...";

  const { error } = await client
    .from("technician_reports")
    .update({ status, reviewed_at: new Date().toISOString() })
    .eq("id", id);

  if (error) {
    $("reportsStatus").textContent = "تعذر تحديث البلاغ: " + error.message;
    setCardBusy(card, false);
    return;
  }

  await loadReports();
}

/* الموافقة أو الرفض أو الإرجاع للمراجعة */
async function updateStatus(item, status, card) {
  const messages = {
    approved: "هل تريد الموافقة على نشر بيانات هذا الفني؟",
    rejected: "هل تريد رفض هذا الطلب؟",
    pending: "هل تريد إرجاع هذا الطلب إلى حالة المراجعة؟ (سيتم إخفاء الملف المرتبط به إن كان منشورًا)"
  };

  if (!confirm(messages[status] || "تأكيد تحديث حالة الطلب؟")) return;

  setCardBusy(card, true);
  $("adminStatus").textContent = "جارٍ تحديث الطلب...";

  const { error } = await client
    .from("technician_applications")
    .update({
      status,
      reviewed_at: new Date().toISOString()
    })
    .eq("id", item.id);

  if (error) {
    $("adminStatus").textContent = "تعذر تحديث الطلب: " + error.message;
    setCardBusy(card, false);
    return;
  }

  $("adminStatus").textContent = "تم تحديث حالة الطلب بنجاح.";
  await refreshAll();
}

async function refreshAll() {
  await loadRequests();
  await loadReports();
}

$("refreshBtn").addEventListener("click", refreshAll);
$("refreshReportsBtn")?.addEventListener("click", loadReports);
$("retryReportCleanupBtn")?.addEventListener("click", retryPendingReportCleanups);
$("adminSearch")?.addEventListener("input", () => {
  clearTimeout(adminSearchTimer);
  adminSearchTimer = setTimeout(loadRequests, 300);
});

document.querySelectorAll("[data-filter]").forEach(button => {
  button.addEventListener("click", () => {
    currentFilter = button.dataset.filter;
    document.querySelectorAll("[data-filter]").forEach(x => x.classList.toggle("active", x === button));
    loadRequests();
  });
});

/* تسجيل الخروج */
$("logoutBtn").addEventListener("click", async () => {
  const button = $("logoutBtn");
  button.disabled = true;
  try {
    const { error } = await client.auth.signOut();
    if (error) throw error;
    showLogin();
    $("loginStatus").textContent = "تم تسجيل الخروج.";
  } catch (error) {
    $("reportsStatus").textContent = safeAdminError(error, "تعذر تسجيل الخروج. حاول مرة أخرى.");
  } finally {
    button.disabled = false;
  }
});

/* بدء الصفحة */
(async function start() {
  try {
    const { data, error } = await client.auth.getSession();
    if (error) throw error;
    if (data.session && await checkAdmin()) {
      await refreshAll();
    } else {
      showLogin();
    }
  } catch (error) {
    showLogin();
    $("loginStatus").textContent = safeAdminError(error, "تعذر تهيئة لوحة الإدارة. تحقق من الاتصال ثم أعد المحاولة.");
  }
})();
