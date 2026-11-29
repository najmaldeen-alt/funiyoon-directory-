
// بريد إدارة الموقع لاستقبال طلبات تسجيل الفنيين.
const OWNER_EMAIL = "najmaldeen5600@gmail.com";

const categories = [
  ["كهرباء", "⚡"],
  ["سباكة", "🚰"],
  ["تكييف وتبريد", "❄️"],
  ["نجارة", "🪚"],
  ["دهانات", "🖌️"],
  ["حدادة", "🔩"],
  ["أجهزة منزلية", "🧰"],
  ["تنظيف", "🧹"],
  ["نقل عفش", "🚚"],
  ["بناء وترميم", "🧱"],
  ["ستائر وديكور", "🪟"],
  ["أخرى", "🛠️"]
];

let workers = [];
let chosen = "";

const $ = id => document.getElementById(id);

function esc(v) {
  return String(v ?? "").replace(/[&<>"']/g, c => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  }[c]));
}

categories.forEach(([name, icon]) => {
  let o = document.createElement("option");
  o.value = name;
  o.textContent = name;
  $("cat").append(o);

  let b = document.createElement("button");
  b.className = "category";
  b.innerHTML = `<b>${icon}</b>${name}`;

  b.onclick = () => {
    chosen = chosen === name ? "" : name;
    $("cat").value = chosen;

    document.querySelectorAll(".category").forEach(x =>
      x.classList.remove("active")
    );

    if (chosen) b.classList.add("active");

    render();
    $("directory").scrollIntoView({ behavior: "smooth" });
  };

  $("categoryGrid").append(b);
});

function render() {
  let q = $("q").value.toLowerCase().trim();
  let area = $("area").value.toLowerCase().trim();
  let cat = chosen || $("cat").value;

  let list = workers.filter(w => {
    let cs = Array.isArray(w.categories)
      ? w.categories
      : [w.category || ""];

    let ar = Array.isArray(w.areas)
      ? w.areas.join(" ")
      : w.areas || "";

    let all = [
      w.name,
      w.city,
      ar,
      w.description,
      ...cs
    ].join(" ").toLowerCase();

    return (!q || all.includes(q)) &&
      (!area || [w.city, ar].join(" ").toLowerCase().includes(area)) &&
      (!cat || cs.includes(cat));
  });

  $("workers").innerHTML = "";

  list.forEach(w => {
    let cs = Array.isArray(w.categories)
      ? w.categories
      : [w.category || ""];

    let ar = Array.isArray(w.areas)
      ? w.areas.join("، ")
      : w.areas || "";

    let phone = String(w.phone || "").replace(/[^\d+]/g, "");
    let wa = phone.replace(/\D/g, "");

    let el = document.createElement("article");
    el.className = "worker";

    el.innerHTML = `
      <h3>${esc(w.name)}</h3>
      <div class="muted">
        ${esc(w.city || "")} ${ar ? "· " + esc(ar) : ""}
      </div>
      <p>${esc(w.description || "للتواصل والاستفسار عن الخدمة مباشرة.")}</p>
      <div class="tags">
        ${cs.map(c => `<span>${esc(c)}</span>`).join("")}
      </div>
      ${phone ? `<a href="tel:${esc(phone)}">اتصال</a>` : ""}
      ${wa ? `<a class="alt" target="_blank" rel="noopener" href="https://wa.me/${esc(wa)}">واتساب</a>` : ""}
    `;

    $("workers").append(el);
  });

  $("count").textContent = list.length + " فني";
  $("empty").style.display = list.length ? "none" : "block";
}

async function load() {
  try {
    let r = await fetch("workers.json", { cache: "no-store" });
    let d = await r.json();
    workers = Array.isArray(d) ? d : [];
  } catch (e) {
    workers = [];
  }

  render();
}

$("searchBtn").onclick = render;
$("q").oninput = render;
$("area").oninput = render;

$("cat").onchange = () => {
  chosen = "";

  document.querySelectorAll(".category").forEach(x =>
    x.classList.remove("active")
  );

  render();
};

// إرسال طلب تسجيل فني عبر تطبيق البريد
$("joinForm").onsubmit = e => {
  e.preventDefault();

  let f = new FormData(e.target);

  let body = [
    `الاسم: ${f.get("name")}`,
    `الهاتف: ${f.get("phone")}`,
    `المدينة والأحياء: ${f.get("areas")}`,
    `التخصصات: ${f.get("categories")}`,
    `الوصف: ${f.get("description")}`,
    `رابط الأعمال: ${f.get("portfolio")}`
  ].join("\n");

  $("status").textContent =
    "سيتم فتح تطبيق البريد. لن تُنشر البيانات إلا بعد الموافقة.";

  location.href =
    `mailto:${OWNER_EMAIL}?subject=${encodeURIComponent("طلب إضافة فني")}&body=${encodeURIComponent(body)}`;
};

$("menuBtn").onclick = () =>
  $("nav").classList.toggle("open");

$("year").textContent = new Date().getFullYear();

load();
