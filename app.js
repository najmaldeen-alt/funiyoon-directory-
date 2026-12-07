/* إعدادات Supabase */
const SUPABASE_URL = "https://sgclvofeonulndanlpcg.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable_T7cUFsqXKav3L90kO5IAJQ_t8OSQZWG";

const OWNER_EMAIL = "najmaldeen5600@gmail.com";
const BUCKET = "technician-photos";

const categories = [
  ["كهرباء", "bolt"],
  ["سباكة", "pipe"],
  ["تكييف وتبريد", "snow"],
  ["نجارة", "hammer"],
  ["دهانات", "brush"],
  ["حدادة", "anvil"],
  ["أجهزة منزلية", "home"],
  ["تنظيف", "sparkle"],
  ["نقل عفش", "truck"],
  ["بناء وترميم", "bricks"],
  ["ستائر وديكور", "window"],
  ["أخرى", "tools"]
];

/* أيقونات SVG محلية خفيفة بدل الرموز التعبيرية */
const categoryIcons = {
  bolt: '<path d="M13 2 4 14h6l-1 8 11-13h-7l1-7Z"/>',
  pipe: '<path d="M4 4v6a4 4 0 0 0 4 4h8a4 4 0 0 1 4 4v4M2 4h4M2 2v4M18 18h4M18 16v4"/>',
  snow: '<path d="M12 2v20M4 7l16 10M4 17 20 7M8 3l4 3 4-3M8 21l4-3 4 3M3 10l1-3 4 0M16 17l4 0 1-3M3 14l1 3 4 0M16 7l4 0 1 3"/>',
  hammer: '<path d="m14 5 5 5M12 7l5-5 5 5-5 5M3 21l11-11M5 15l4 4"/>',
  brush: '<path d="m14 4 6 6M3 21c4 0 6-2 6-5l10-10-4-4L5 12c-3 0-5 3-2 9Z"/>',
  anvil: '<path d="M3 8h18l-3 5h-5l-2 5h6v3H6v-3h2l2-5H5L3 8ZM8 4h8l2 4H6l2-4Z"/>',
  home: '<path d="m3 11 9-8 9 8v10h-6v-6H9v6H3V11Z"/><path d="M17 4h3v4"/>',
  sparkle: '<path d="m12 2 2.2 6.8L21 11l-6.8 2.2L12 20l-2.2-6.8L3 11l6.8-2.2L12 2ZM19 15l1.2 2.8L23 19l-2.8 1.2L19 23l-1.2-2.8L15 19l2.8-1.2L19 15Z"/>',
  truck: '<path d="M2 5h12v12H2zM14 9h5l3 4v4h-8z"/><circle cx="7" cy="19" r="2"/><circle cx="18" cy="19" r="2"/>',
  bricks: '<path d="M3 4h8v5H3zM13 4h8v5h-8zM3 11h5v5H3zM10 11h11v5H10zM3 18h8v3H3zM13 18h8v3h-8z"/>',
  window: '<rect x="3" y="3" width="18" height="18" rx="1"/><path d="M12 3v18M3 12h18"/>',
  tools: '<path d="m14 6 4-4 4 4-4 4M3 21l11-11M5 5l5 5M3 7l4-4 5 5-4 4M14 14l7 7"/>'
};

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

/* توحيد كتابة العربية حتى يعمل البحث مع اختلاف الهمزات والتاء المربوطة */
function normalizeSearchText(value) {
  return String(value ?? "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/[ًٌٍَُِّْـٰ]/g, "")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/* مرادفات شائعة للتخصصات: السباكة والتمديدات الصحية مثلًا */
function expandSearchTerms(value) {
  const term = normalizeSearchText(value);
  const groups = [
    ["سباك", "سباكه", "تمديدات صحيه", "صحي", "صحيه"],
    ["كهربائي", "كهرباء", "تمديدات كهربائيه"],
    ["تكييف", "تبريد", "مكيف", "مكيفات"],
    ["نجار", "نجاره"],
    ["دهان", "دهانات", "صبغ"],
    ["حداد", "حداده"],
    ["اجهزه منزليه", "اجهزه", "صيانه اجهزه"],
    ["تنظيف", "نظافه"],
    ["نقل عفش", "اثاث"],
    ["بناء", "ترميم", "مقاولات"],
    ["ستائر", "ديكور"]
  ];
  const group = groups.find(items => items.some(item => term === item || term.includes(item)));
  return group || (term ? [term] : []);
}

function matchesCategory(workerCategories, selectedCategory) {
  const terms = expandSearchTerms(selectedCategory);
  return workerCategories.some(category => {
    const value = normalizeSearchText(category);
    return terms.some(term => value.includes(term) || term.includes(value));
  });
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
    button.innerHTML = `<b><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">${categoryIcons[icon]}</svg></b><span>${esc(name)}</span>`;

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

    const all = normalizeSearchText([
      w.name,
      w.city,
      ar,
      w.description,
      ...cs
    ].join(" "));

    const queryTerms = expandSearchTerms(q);
    const normalizedArea = normalizeSearchText(area);
    const normalizedLocation = normalizeSearchText(`${w.city || ""} ${ar}`);

    return (!q || queryTerms.some(term => all.includes(term))) &&
      (!area || normalizedLocation.includes(normalizedArea)) &&
      (!cat || matchesCategory(cs, cat));
  });

  container.innerHTML = "";

  list.forEach(w => {
    const cs = Array.isArray(w.categories) ? w.categories : [];
    const ar = Array.isArray(w.areas) ? w.areas.join("، ") : "";
    const phone = String(w.phone || "").replace(/[^\d+]/g, "");
    const digits = phone.replace(/\D/g, "");
    const whatsapp = digits.startsWith("966")
      ? digits
      : digits.startsWith("05") && digits.length === 10
        ? "966" + digits.slice(1)
        : digits.startsWith("5") && digits.length === 9
          ? "966" + digits
          : digits;

    const card = document.createElement("article");
    card.className = "worker";

    const photo = w.photoUrl
      ? `<div class="worker-photo"><img src="${esc(w.photoUrl)}" alt="أعمال ${esc(w.name)}" loading="lazy" decoding="async"></div>`
      : `<div class="worker-avatar" aria-hidden="true">${esc(String(w.name || "ف").trim().charAt(0) || "ف")}</div>`;

    card.innerHTML = `
      <div class="worker-top">
        ${photo}
        <div class="worker-identity">
          <span class="verified-label"><i aria-hidden="true">✓</i> مدرج في الدليل</span>
          <h3>${esc(w.name)}</h3>
          <div class="muted worker-location">${ar ? "⌖ " + esc(ar) : esc(w.city || "")}</div>
        </div>
      </div>
      <p class="worker-description">${esc(w.description || "للتواصل والاستفسار عن الخدمة مباشرة.")}</p>
      <div class="tags">
        ${cs.map(c => `<span>${esc(c)}</span>`).join("")}
      </div>
      <div class="worker-actions">
        ${phone ? `<a href="tel:${esc(phone)}">اتصال</a>` : ""}
        ${whatsapp ? `
          <a class="alt" target="_blank" rel="noopener noreferrer"
             href="https://wa.me/${esc(whatsapp)}">واتساب</a>
        ` : ""}
      </div>
    `;

    card.querySelector(".worker-actions")?.insertAdjacentHTML("beforeend", '<button class="report-worker" type="button">إبلاغ</button>');
    card.querySelector(".report-worker")?.addEventListener("click", () => {
      $("reportForm").reset();
      $("reportProfileId").value = w.id;
      $("reportTechnicianName").textContent = "الملف: " + (w.name || "");
      $("reportStatus").textContent = "";
      $("reportDialog").showModal();
    });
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
    .from("technician_profiles")
    .select("id,name,phone,city,areas,categories,description,photos")
    .eq("is_published", true)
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
  $("closeReport")?.addEventListener("click", () => $("reportDialog")?.close());
  $("reportForm")?.addEventListener("submit", async event => {
    event.preventDefault();
    const button = event.currentTarget.querySelector('button[type="submit"]');
    button.disabled = true;
    $("reportStatus").textContent = "جارٍ إرسال البلاغ...";
    try {
      const response = await fetch(SUPABASE_URL + "/functions/v1/report-technician", {
        method: "POST",
        headers: { "apikey": SUPABASE_ANON_KEY, "Content-Type": "application/json" },
        body: JSON.stringify({
          profile_id: $("reportProfileId").value,
          reason: $("reportReason").value,
          details: $("reportDetails").value,
          reporter_contact: $("reportContact").value,
          website: $("reportWebsite").value
        })
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || "تعذر إرسال البلاغ.");
      $("reportStatus").textContent = "شكرًا لك، تم استلام البلاغ وسيتم مراجعته.";
      event.currentTarget.reset();
      setTimeout(() => $("reportDialog")?.close(), 1200);
    } catch (error) {
      $("reportStatus").textContent = error.message || "تعذر إرسال البلاغ.";
    } finally { button.disabled = false; }
  });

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
