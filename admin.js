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
    await loadRequests();
  }
});

/* تحميل صور الطلب */
async function getImages(paths) {
  if (!Array.isArray(paths) || !paths.length) {
    return "";
  }

  const urls = [];

  for (const path of paths) {
    const { data, error } = await client.storage
      .from(BUCKET)
      .createSignedUrl(path, 3600);

    if (!error && data?.signedUrl) {
      urls.push(
        `<a href="${esc(data.signedUrl)}" target="_blank" rel="noopener">
          <img src="${esc(data.signedUrl)}" alt="صورة أعمال الفني">
        </a>`
      );
    }
  }

  return urls.join("");
}

/* عرض الطلبات مع تحكم بالحالات والبحث */
let currentFilter = "pending";

async function loadRequests() {
  $("adminStatus").textContent = "جارٍ تحميل السجلات...";
  $("requests").innerHTML = "";
  const { data, error } = await client.from("technician_applications").select("*").order("created_at", { ascending: false });
  if (error) {
    $("adminStatus").textContent = "تعذر تحميل السجلات: " + error.message;
    return;
  }
  const rows = data || [];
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
  for (const item of filtered) {
    const card = document.createElement("article");
    card.className = "request";
    const images = await getImages(item.photos);
    const areas = Array.isArray(item.areas) ? item.areas.join("، ") : "";
    const categories = Array.isArray(item.categories) ? item.categories.join("، ") : "";
    const labels = { pending: "قيد المراجعة", approved: "مقبول ومنشور", rejected: "مرفوض" };
    const actions = item.status === "pending"
      ? '<button class="approve" type="button" data-status="approved">موافقة ونشر</button><button class="reject" type="button" data-status="rejected">رفض الطلب</button>'
      : '<button class="restore" type="button" data-status="pending">إرجاع إلى المراجعة</button>';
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
    $("requests").appendChild(card);
  }
}

/* الموافقة أو الرفض */
async function updateStatus(id, status) {
  const message = status === "approved"
    ? "هل تريد الموافقة على نشر بيانات هذا الفني؟"
    : "هل تريد رفض هذا الطلب؟";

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
    await loadRequests();
  } else {
    showLogin();
  }
})();
