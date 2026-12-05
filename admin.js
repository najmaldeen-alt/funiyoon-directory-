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

/* عرض الطلبات */
async function loadRequests() {
  $("adminStatus").textContent = "جارٍ تحميل الطلبات...";
  $("requests").innerHTML = "";

  const { data, error } = await client
    .from("technician_applications")
    .select("*")
    .eq("status", "pending")
    .order("created_at", { ascending: false });

  if (error) {
    $("adminStatus").textContent =
      "تعذر تحميل الطلبات: " + error.message;
    return;
  }

  if (!data || !data.length) {
    $("adminStatus").textContent = "لا توجد طلبات حتى الآن.";
    return;
  }

  $("adminStatus").textContent =
    "عدد الطلبات: " + data.length;

  for (const item of data) {
    const card = document.createElement("article");
    card.className = "request";

    const images = await getImages(item.photos);

    const areas = Array.isArray(item.areas)
      ? item.areas.join("، ")
      : "";

    const categories = Array.isArray(item.categories)
      ? item.categories.join("، ")
      : "";

    const statusText = {
      pending: "قيد المراجعة",
      approved: "تمت الموافقة",
      rejected: "مرفوض"
    }[item.status] || item.status;

    card.innerHTML = `
      <h3>${esc(item.name)}</h3>
      <p><b>الهاتف:</b> ${esc(item.phone)}</p>
      <p><b>المدينة والأحياء:</b> ${esc(item.city)} - ${esc(areas)}</p>
      <p><b>التخصصات:</b> ${esc(categories)}</p>
      <p><b>الوصف:</b> ${esc(item.description)}</p>
      <p><b>الحالة:</b> ${esc(statusText)}</p>
      <div>${images}</div>
      <div class="actions">
        <button class="approve" type="button">موافقة</button>
        <button class="reject" type="button">رفض</button>
      </div>
    `;

    card.querySelector(".approve").onclick = () =>
      updateStatus(item.id, "approved");

    card.querySelector(".reject").onclick = () =>
      updateStatus(item.id, "rejected");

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
