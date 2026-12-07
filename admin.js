const SUPABASE_URL = "https://sgclvofeonulndanlpcg.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable_T7cUFsqXKav3L90kO5IAJQ_t8OSQZWG";
const BUCKET = "technician-photos";

const client = window.supabase.createClient(
  SUPABASE_URL,
  SUPABASE_ANON_KEY
);

const $ = id => document.getElementById(id);

function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, c => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  }[c]));
}

/* التأكد من أن الحساب مسؤول */
async function checkAdmin() {
  const { data: { user }, error: userError } =
    await client.auth.getUser();

  if (userError || !user) {
    showLogin();
    return false;
  }

  const { data, error } = await client
    .from("admins")
    .select("user_id")
    .eq("user_id", user.id)
    .maybeSingle();

  if (error || !data) {
    await client.auth.signOut();
    showLogin();
    $("loginStatus").textContent =
      "هذا الحساب غير مخوّل لإدارة الموقع.";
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

  $("loginStatus").textContent = "جارٍ تسجيل الدخول...";

  const email = $("email").value.trim();
  const password = $("password").value;

  const { error } = await client.auth.signInWithPassword({
    email,
    password
  });

  if (error) {
    $("loginStatus").textContent =
      "فشل تسجيل الدخول: " + error.message;
    return;
  }

  if (await checkAdmin()) {
    $("loginStatus").textContent = "";
    await Promise.all([loadRequests(),loadReports()]);
  }
});

/* تحميل صور الطلب */
async function getImages(paths) {
  if (!Array.isArray(paths) || !paths.length) {
    return "";
  }

  const { data, error } = await client.storage.from(BUCKET).createSignedUrls(paths,3600);
  if(error || !Array.isArray(data)) return "";
  return data.filter(item=>item?.signedUrl).map(item =>
    `<a href="${esc(item.signedUrl)}" target="_blank" rel="noopener">
      <img src="${esc(item.signedUrl)}" alt="صورة أعمال الفني" loading="lazy">
    </a>`
  ).join("");
}

/* عرض الطلبات مع تحكم بالحالات والبحث */
let currentFilter = "pending";

async function loadRequests() {
  $("adminStatus").textContent = "جارٍ تحميل السجلات...";
  $("requests").innerHTML = "";
  const [applicationsResult, profilesResult] = await Promise.all([
    client.from("technician_applications").select("*").order("created_at", { ascending: false }),
    client.from("technician_profiles").select("id", { count: "exact", head: true }).eq("is_published", true)
  ]);
  if (applicationsResult.error) {
    $("adminStatus").textContent = "تعذر تحميل السجلات: " + applicationsResult.error.message;
    return;
  }
  if (profilesResult.error) {
    $("adminStatus").textContent = "تعذر تحميل عدد الملفات المنشورة: " + profilesResult.error.message;
    return;
  }
  const rows = applicationsResult.data || [];
  if ($("totalCount")) $("totalCount").textContent = rows.length;
  if ($("publishedCount")) $("publishedCount").textContent = profilesResult.count ?? 0;
  const term = ($("adminSearch")?.value || "").trim().toLowerCase();
  const counts = { pending: 0, approved: 0, rejected: 0 };
  rows.forEach(item => { if (counts[item.status] !== undefined) counts[item.status]++; });
  if ($("pendingCount")) $("pendingCount").textContent = counts.pending;
  if ($("approvedCount")) $("approvedCount").textContent = counts.approved;
  if ($("rejectedCount")) $("rejectedCount").textContent = counts.rejected;
  const filtered = rows.filter(item => (currentFilter === "all" || item.status === currentFilter) && [
    item.name, item.phone, item.city, item.description,
    ...(Array.isArray(item.areas) ? item.areas : []),
    ...(Array.isArray(item.categories) ? item.categories : [])
  ].join(" ").toLowerCase().includes(term));
  $("adminStatus").textContent = "السجلات المعروضة: " + filtered.length + " من " + rows.length;
  if (!filtered.length) {
    $("requests").innerHTML = '<div class="admin-empty">لا توجد سجلات تطابق هذا العرض.</div>';
    return;
  }
  const imagesById = new Map(await Promise.all(filtered.map(async item => [item.id, await getImages(item.photos)])));
  for (const item of filtered) {
    const card = document.createElement("article");
    card.className = "request";
    const images = imagesById.get(item.id) || "";
    const areas = Array.isArray(item.areas) ? item.areas.join("، ") : "";
    const categories = Array.isArray(item.categories) ? item.categories.join("، ") : "";
    const labels = { pending: "قيد المراجعة", approved: "مقبول ومنشور", rejected: "مرفوض" };
    const actions = item.status === "pending"
      ? '<button class="approve" type="button" data-status="approved">موافقة ونشر</button><button class="reject" type="button" data-status="rejected">رفض الطلب</button>'
      : item.status === "rejected"
        ? '<button class="restore" type="button" data-status="pending">إرجاع إلى المراجعة</button><button class="delete-request" type="button" data-delete="true">حذف الطلب وصوره</button>'
        : '<button class="restore" type="button" data-status="pending">إلغاء النشر وإعادته للمراجعة</button>';
    card.innerHTML = `
      <div class="request-head"><h3>${esc(item.name)}</h3><span class="status-pill ${esc(item.status)}">${esc(labels[item.status] || item.status || "غير معروف")}</span></div>
      <p><b>الهاتف:</b> ${esc(item.phone)}</p>
      <p><b>المدينة والأحياء:</b> ${esc(item.city)} - ${esc(areas)}</p>
      <p><b>التخصصات:</b> ${esc(categories)}</p>
      <p><b>الوصف:</b> ${esc(item.description)}</p>
      <div class="request-images">${images}</div><div class="actions">${actions}</div>`;
    card.querySelectorAll("[data-status]").forEach(button => {
      button.onclick = () => updateStatus(item.id, button.dataset.status);
    });
    card.querySelector("[data-delete]")?.addEventListener("click",()=>deleteRejectedApplication(item));
    $("requests").appendChild(card);
  }
}

/* حذف طلب مرفوض وصوره من التخزين */
async function deleteRejectedApplication(item) {
  if(item.status!=="rejected") return;
  if(!confirm("سيتم حذف الطلب المرفوض وصوره نهائيًا. لا يمكن التراجع. هل تريد المتابعة؟")) return;
  $("adminStatus").textContent="جارٍ حذف الطلب وصوره...";
  const paths=Array.isArray(item.photos)?item.photos:[];
  if(paths.length) {
    const {error:photoError}=await client.storage.from(BUCKET).remove(paths);
    if(photoError) {
      $("adminStatus").textContent="لم يُحذف الطلب لأن حذف الصور تعذر: "+photoError.message;
      return;
    }
  }
  const {error}=await client.from("technician_applications").delete()
    .eq("id",item.id).eq("status","rejected");
  if(error) {
    $("adminStatus").textContent="تعذر حذف سجل الطلب: "+error.message+"؛ الصور المرتبطة به حُذفت.";
    return;
  }
  $("adminStatus").textContent="تم حذف الطلب المرفوض وصوره.";
  await loadRequests();
}

/* تحميل بلاغات الزوار */
async function loadReports() {
  const status=$("reportsStatus");
  const host=$("reportsList");
  if(!status||!host) return;
  status.textContent="جارٍ تحميل البلاغات...";
  host.innerHTML="";
  const {data,error}=await client.from("technician_reports").select("*")
    .order("created_at",{ascending:false}).limit(100);
  if(error) {
    status.textContent="تعذر تحميل البلاغات: "+error.message;
    return;
  }
  const rows=data||[];
  const openCount=rows.filter(item=>item.status==="open").length;
  if($("reportCount")) $("reportCount").textContent=openCount;
  status.textContent="البلاغات المفتوحة: "+openCount+" — إجمالي المعروض: "+rows.length;
  if(!rows.length) {
    host.innerHTML='<div class="admin-empty">لا توجد بلاغات حتى الآن.</div>';
    return;
  }
  for(const item of rows) {
    const card=document.createElement("article");
    card.className="request";
    const labels={open:"جديد",reviewed:"تمت المراجعة",dismissed:"مغلق"};
    card.innerHTML=
      '<div class="request-head"><h3>'+esc(item.technician_name)+'</h3><span class="status-pill '+esc(item.status)+'">'+esc(labels[item.status]||item.status)+'</span></div>'+
      '<p><b>سبب البلاغ:</b> '+esc(item.reason)+'</p>'+
      '<p><b>التفاصيل:</b> '+esc(item.details||"—")+'</p>'+
      '<p><b>وسيلة التواصل:</b> '+esc(item.reporter_contact||"لم يترك وسيلة تواصل")+'</p>'+
      '<p><b>التاريخ:</b> '+esc(new Date(item.created_at).toLocaleString("ar-SA"))+'</p>'+
      '<div class="actions">'+
      (item.status!=="reviewed"?'<button class="approve" type="button" data-report-status="reviewed">تمت المراجعة</button>':"")+
      (item.status!=="dismissed"?'<button class="reject" type="button" data-report-status="dismissed">إغلاق البلاغ</button>':"")+
      '</div>';
    card.querySelectorAll("[data-report-status]").forEach(button=>{
      button.addEventListener("click",()=>updateReportStatus(item.id,button.dataset.reportStatus));
    });
    host.appendChild(card);
  }
}

async function updateReportStatus(id,status) {
  if(!confirm(status==="reviewed"?"تأكيد وضع البلاغ كتمت مراجعته؟":"تأكيد إغلاق البلاغ؟")) return;
  $("reportsStatus").textContent="جارٍ تحديث البلاغ...";
  const {error}=await client.from("technician_reports").update({
    status,reviewed_at:new Date().toISOString()
  }).eq("id",id);
  if(error) {
    $("reportsStatus").textContent="تعذر تحديث البلاغ: "+error.message;
    return;
  }
  await loadReports();
}

/* الموافقة أو الرفض */
async function updateStatus(id, status) {
  const prompts = {
    approved: "هل تريد الموافقة على الطلب ونشر بيانات الفني أو اعتماد تعديلاته؟",
    rejected: "هل تريد رفض هذا الطلب؟",
    pending: "هل تريد إعادة الطلب إلى المراجعة وإيقاف نشر الملف المرتبط به؟"
  };
  const message = prompts[status] || "هل تريد تغيير حالة هذا الطلب؟";

  if (!confirm(message)) return;

  $("adminStatus").textContent = "جارٍ تحديث الطلب...";

  const { error } = await client
    .from("technician_applications")
    .update({
      status,
      reviewed_at: new Date().toISOString()
    })
    .eq("id", id);

  if (error) {
    $("adminStatus").textContent =
      "تعذر تحديث الطلب: " + error.message;
    return;
  }

  $("adminStatus").textContent = "تم تحديث حالة الطلب.";
  await loadRequests();
}

/* تحديث الطلبات */
$("refreshBtn").addEventListener("click", loadRequests);
$("refreshReportsBtn")?.addEventListener("click",loadReports);
$("adminSearch")?.addEventListener("input", loadRequests);
document.querySelectorAll("[data-filter]").forEach(button => button.addEventListener("click", () => {
  currentFilter = button.dataset.filter;
  document.querySelectorAll("[data-filter]").forEach(x => x.classList.toggle("active", x === button));
  loadRequests();
}));

/* تسجيل الخروج */
$("logoutBtn").addEventListener("click", async () => {
  await client.auth.signOut();
  showLogin();
  $("loginStatus").textContent = "تم تسجيل الخروج.";
});

/* بدء الصفحة */
(async function start() {
  const { data } = await client.auth.getSession();

  if (data.session && await checkAdmin()) {
    await Promise.all([loadRequests(),loadReports()]);
  } else {
    showLogin();
  }
})();
