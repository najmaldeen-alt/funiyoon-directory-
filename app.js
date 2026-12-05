/* إعدادات Supabase */
const SUPABASE_URL = "https://sgclvofeonulndanlpcg.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable_T7cUFsqXKav3L90kO5IAJQ_t8OSQZWG";

const OWNER_EMAIL = "najmaldeen5600@gmail.com";
const BUCKET = "technician-photos";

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

const $ = id => document.getElementById(id);

let supabaseClient = null;
let workers = [];
let chosen = "";

/* تحميل مكتبة Supabase */
function loadSupabaseLibrary() {
  return new Promise((resolve, reject) => {
    if (window.supabase) {
      resolve();
      return;
    }

    const script = document.createElement("script");
    script.src =
      "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.57.0";

    script.onload = resolve;
    script.onerror = () =>
      reject(new Error("تعذر تحميل مكتبة Supabase"));

    document.head.appendChild(script);
  });
}

/* حماية النصوص المعروضة */
function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, c => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  }[c]));
}

/* تحويل النص إلى قائمة */
function splitList(value) {
  return String(value || "")
    .split(/[,،\n]/)
    .map(x => x.trim())
    .filter(Boolean);
}

/* إنشاء اتصال قاعدة البيانات */
async function connectDatabase() {
  if (SUPABASE_ANON_KEY === "ضع_مفتاح_anon_هنا") {
    throw new Error("لم تضع مفتاح Supabase العام في app.js");
  }

  await loadSupabaseLibrary();

  supabaseClient = window.supabase.createClient(
    SUPABASE_URL,
    SUPABASE_ANON_KEY
  );
}

/* إعداد قائمة التخصصات */
function setupCategories() {
  const select = $("cat");
  const grid = $("categoryGrid");

  if (!select || !grid) return;

  categories.forEach(([name, icon]) => {
    const option = document.createElement("option");
    option.value = name;
    option.textContent = name;
    select.appendChild(option);

    const button = document.createElement("button");
    button.type = "button";
    button.className = "category";
    button.innerHTML = `<b>${icon}</b>${esc(name)}`;

    button.onclick = () => {
      chosen = chosen === name ? "" : name;
      select.value = chosen;

      document.querySelectorAll(".category").forEach(item => {
        item.classList.remove("active");
      });

      if (chosen) button.classList.add("active");

      render();
      $("directory")?.scrollIntoView({ behavior: "smooth" });
    };

    grid.appendChild(button);
  });
}

/* الحصول على رابط صورة معتمد */
async function getPhotoUrl(path) {
  if (!path) return "";

  const { data, error } = await supabaseClient
    .storage
    .from(BUCKET)
    .createSignedUrl(path, 3600);

  if (error || !data) return "";

  return data.signedUrl;
}

/* عرض الفنيين المعتمدين فقط */
function render() {
  const container = $("workers");
  if (!container) return;

  const q = ($("q")?.value || "").trim().toLowerCase();
  const area = ($("area")?.value || "").trim().toLowerCase();
  const cat = chosen || ($("cat")?.value || "");

  const list = workers.filter(w => {
    const cs = Array.isArray(w.categories) ? w.categories : [];
    const ar = Array.isArray(w.areas) ? w.areas.join(" ") : "";

    const all = [
      w.name,
      w.city,
      ar,
      w.description,
      ...cs
    ].join(" ").toLowerCase();

    return (!q || all.includes(q)) &&
      (!area || `${w.city || ""} ${ar}`.toLowerCase().includes(area)) &&
      (!cat || cs.includes(cat));
  });

  container.innerHTML = "";

  list.forEach(w => {
    const cs = Array.isArray(w.categories) ? w.categories : [];
    const ar = Array.isArray(w.areas) ? w.areas.join("، ") : "";
    const phone = String(w.phone || "").replace(/[^\d+]/g, "");
    const whatsapp = phone.replace(/\D/g, "");

    const card = document.createElement("article");
    card.className = "worker";

    const photo = w.photoUrl
      ? `<img src="${esc(w.photoUrl)}" alt="صورة ${esc(w.name)}" style="width:100%;max-height:220px;object-fit:cover;border-radius:12px;margin-bottom:12px">`
      : "";

    card.innerHTML = `
      ${photo}
      <h3>${esc(w.name)}</h3>
      <div class="muted">
        ${esc(w.city || "")}
        ${ar ? " · " + esc(ar) : ""}
      </div>
      <p>${esc(w.description || "للتواصل والاستفسار عن الخدمة مباشرة.")}</p>
      <div class="tags">
        ${cs.map(c => `<span>${esc(c)}</span>`).join("")}
      </div>
      ${phone ? `<a href="tel:${esc(phone)}">اتصال</a>` : ""}
      ${whatsapp ? `
        <a class="alt" target="_blank" rel="noopener"
           href="https://wa.me/${esc(whatsapp)}">واتساب</a>
      ` : ""}
    `;

    container.appendChild(card);
  });

  if ($("count")) {
    $("count").textContent = list.length + " فني";
  }

  if ($("empty")) {
    $("empty").style.display = list.length ? "none" : "block";
  }
}

/* جلب الطلبات التي وافق عليها المسؤول */
async function loadWorkers() {
  const { data, error } = await supabaseClient
    .from("technician_applications")
    .select("id,name,phone,city,areas,categories,description,photos")
    .eq("status", "approved")
    .order("created_at", { ascending: false });

  if (error) {
    console.error("خطأ تحميل الفنيين:", error);
    throw error;
  }

  workers = [];

  for (const item of (data || [])) {
    let photoUrl = "";

    if (Array.isArray(item.photos) && item.photos.length) {
      photoUrl = await getPhotoUrl(item.photos[0]);
    }

    workers.push({
      ...item,
      photoUrl
    });
  }

  render();
}

/* إرسال طلب تسجيل فني */
async function submitApplication(event) {
  event.preventDefault();

  const form = event.target;
  const status = $("status");
  const button = form.querySelector('button[type="submit"], button:not([type])');

  const formData = new FormData(form);

  const name = String(formData.get("name") || "").trim();
  const phone = String(formData.get("phone") || "").trim();
  const areas = splitList(formData.get("areas"));
  const categoriesList = splitList(formData.get("categories"));
  const description = String(formData.get("description") || "").trim();

  if (!name || !phone || !areas.length || !categoriesList.length) {
    status.textContent = "يرجى تعبئة الاسم والهاتف والمدينة أو الأحياء والتخصصات.";
    return;
  }

  if (button) button.disabled = true;
  status.textContent = "جارٍ إرسال طلبك، يرجى الانتظار...";

  const photoPaths = [];
  let applicationSaved = false;

  try {
    const applicationId = crypto.randomUUID();
    const photosInput = form.querySelector('input[type="file"]');
    const files = photosInput ? Array.from(photosInput.files || []) : [];

    if (files.length > 6) {
      throw new Error("يمكنك اختيار 6 صور كحد أقصى.");
    }

    // التحقق من جميع الصور قبل بدء أي رفع إلى التخزين.
    for (const file of files) {
      if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
        throw new Error("الصور المقبولة هي JPG وPNG وWEBP فقط.");
      }
      if (!file.size || file.size > 5 * 1024 * 1024) {
        throw new Error("حجم الصورة يجب أن يكون أكبر من صفر وألا يتجاوز 5 ميجابايت.");
      }
    }

    /* رفع الصور إلى المجلد الخاص */
    for (const file of files) {
      const extension = file.type === "image/png"
        ? "png"
        : file.type === "image/webp"
          ? "webp"
          : "jpg";

      const path =
        `applications/${applicationId}/${crypto.randomUUID()}.${extension}`;

      const { error: uploadError } = await supabaseClient
        .storage
        .from(BUCKET)
        .upload(path, file, {
          contentType: file.type,
          upsert: false
        });

      if (uploadError) throw uploadError;

      photoPaths.push(path);
    }

    /* حفظ الطلب بحالة انتظار المراجعة */
    const { error: insertError } = await supabaseClient
      .from("technician_applications")
      .insert({
        id: applicationId,
        name,
        phone,
        city: areas[0],
        areas,
        categories: categoriesList,
        description,
        photos: photoPaths,
        status: "pending"
      });

    if (insertError) throw insertError;
    applicationSaved = true;

    status.textContent =
      "تم استلام طلبك بنجاح. سيظهر في الدليل بعد مراجعة المسؤول والموافقة عليه.";

    form.reset();

  } catch (error) {
    console.error("خطأ إرسال الطلب:", error);

    // تنظيف الصور التي رُفعت إذا لم يكتمل حفظ الطلب.
    if (!applicationSaved && photoPaths.length) {
      const { error: cleanupError } = await supabaseClient
        .storage
        .from(BUCKET)
        .remove(photoPaths);
      if (cleanupError) {
        console.error("تعذر تنظيف الصور المؤقتة:", cleanupError);
      }
    }

    status.textContent =
      "تعذر إرسال الطلب: " + (error.message || "حدث خطأ غير معروف.");
  } finally {
    if (button) button.disabled = false;
  }
}

/* تشغيل الموقع */
async function startApp() {
  setupCategories();

  $("searchBtn")?.addEventListener("click", render);
  $("q")?.addEventListener("input", render);
  $("area")?.addEventListener("input", render);

  $("cat")?.addEventListener("change", () => {
    chosen = "";

    document.querySelectorAll(".category").forEach(item => {
      item.classList.remove("active");
    });

    render();
  });

  $("joinForm")?.addEventListener("submit", submitApplication);

  $("menuBtn")?.addEventListener("click", () => {
    $("nav")?.classList.toggle("open");
  });

  if ($("year")) {
    $("year").textContent = new Date().getFullYear();
  }

  try {
    await connectDatabase();
    await loadWorkers();
  } catch (error) {
    console.error(error);

    if ($("empty")) {
      $("empty").style.display = "block";
      $("empty").innerHTML = `
        <h3>تعذر تحميل الدليل</h3>
        <p>${esc(error.message || "تحقق من اتصال قاعدة البيانات.")}</p>
      `;
    }
  }
}

startApp();
