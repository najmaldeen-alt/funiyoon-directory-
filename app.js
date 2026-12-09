/* إعدادات Supabase */
const SUPABASE_URL = "https://sgclvofeonulndanlpcg.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable_T7cUFsqXKav3L90kO5IAJQ_t8OSQZWG";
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

/* أيقونات SVG محلية خفيفة */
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
let multiCats = [];
let isLoaded = false;
let loadError = "";
const signedUrlCache = new Map();

/* تحميل مكتبة Supabase */
function loadSupabaseLibrary() {
  return new Promise((resolve, reject) => {
    if (window.supabase) {
      resolve();
      return;
    }

    const script = document.createElement("script");
    script.src = "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.57.0";
    script.onload = resolve;
    script.onerror = () => reject(new Error("تعذر الاتصال بخدمة البيانات."));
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

/* تحويل الأرقام العربية والفارسية إلى إنجليزية */
function toWesternDigits(value) {
  return String(value ?? "")
    .replace(/[٠-٩]/g, d => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)))
    .replace(/[۰-۹]/g, d => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)));
}

/* تنسيق أرقام الهواتف السعودية للاتصال وواتساب */
function normalizeSaudiPhone(raw) {
  const western = toWesternDigits(raw);
  const tel = western.replace(/[^\d+]/g, "");
  let digits = tel.replace(/\D/g, "");

  if (digits.startsWith("00966")) digits = digits.slice(2);
  if (digits.startsWith("96605") && digits.length >= 13) {
    digits = "966" + digits.slice(4);
  } else if (digits.startsWith("05") && digits.length === 10) {
    digits = "966" + digits.slice(1);
  } else if (digits.startsWith("5") && digits.length === 9) {
    digits = "966" + digits;
  }

  return { tel, whatsapp: digits };
}

/* توحيد كتابة العربية حتى يعمل البحث مع اختلاف الهمزات والتاء المربوطة والأرقام */
function normalizeSearchText(value) {
  return toWesternDigits(value)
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

const synonymGroups = [
  ["سباك", "سباكه", "تمديدات صحيه", "صحي", "صحيه", "ادوات صحيه"],
  ["كهربائي", "كهرباء", "تمديدات كهربائيه", "اعمال كهربائيه", "كهربا"],
  ["تكييف", "تبريد", "مكيف", "مكيفات", "تكييف وتبريد"],
  ["نجار", "نجاره", "خشب", "ابواب"],
  ["دهان", "دهانات", "صبغ", "بويه"],
  ["حداد", "حداده", "لحام"],
  ["اجهزه منزليه", "اجهزه", "صيانه اجهزه", "غسالات", "ثلاجات"],
  ["تنظيف", "نظافه", "تنظيف منازل"],
  ["نقل عفش", "نقل", "عفش", "اثاث", "نقل اثاث"],
  ["بناء", "ترميم", "مقاولات", "بناء وترميم"],
  ["ستائر", "ديكور", "ستائر وديكور"],
  ["اخري", "اخرى", "متنوع"]
];

/* مرادفات التخصصات */
function expandTerm(token) {
  const term = normalizeSearchText(token);
  if (!term) return [];
  const matches = new Set([term]);

  for (const group of synonymGroups) {
    if (group.some(item => item === term || (term.length >= 3 && (item.includes(term) || term.includes(item))))) {
      group.forEach(item => matches.add(item));
    }
  }
  return Array.from(matches);
}

function matchesCategory(workerCategories, selectedCategory) {
  const terms = expandTerm(selectedCategory);
  return workerCategories.some(category => {
    const value = normalizeSearchText(category);
    return terms.some(term => value.includes(term) || term.includes(value));
  });
}

/* إنشاء اتصال قاعدة البيانات */
async function connectDatabase() {
  await loadSupabaseLibrary();
  supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
}

/* مزامنة التظليل البصري على شبكة التخصصات */
function syncCategoryButtons(activeCategory) {
  document.querySelectorAll(".category").forEach(item => {
    item.classList.toggle("active", Boolean(activeCategory) && item.dataset.cat === activeCategory);
  });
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
    button.dataset.cat = name;
    button.innerHTML = `<b><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">${categoryIcons[icon]}</svg></b><span>${esc(name)}</span>`;

    button.onclick = () => {
      multiCats = [];
      chosen = chosen === name ? "" : name;
      select.value = chosen;
      syncCategoryButtons(chosen);
      render();
      $("directory")?.scrollIntoView({ behavior: "smooth" });
    };

    grid.appendChild(button);
  });
}

/* توقيع دفعة من الصور بطلب واحد مع كاش في الذاكرة */
async function batchSignPaths(paths) {
  const now = Date.now();
  const uniqueMissing = [...new Set(paths.filter(path => {
    if (!path) return false;
    const cached = signedUrlCache.get(path);
    return !cached || cached.expiresAt <= now + 60000;
  }))];

  /* تقسيم الطلبات حتى لا يؤدي كبر عدد الصور إلى فشل توقيع الدفعة كاملة */
  for (let start = 0; start < uniqueMissing.length; start += 50) {
    const chunk = uniqueMissing.slice(start, start + 50);
    try {
      const { data, error } = await supabaseClient
        .storage
        .from(BUCKET)
        .createSignedUrls(chunk, 3600);

      if (error || !Array.isArray(data)) continue;

      for (const row of data) {
        if (row?.path && row?.signedUrl) {
          signedUrlCache.set(row.path, {
            url: row.signedUrl,
            expiresAt: Date.now() + 55 * 60 * 1000
          });
        }
      }
    } catch {
      /* تعطل الصور لا ينبغي أن يعطل عرض دليل الفنيين */
    }
  }
}

/* فتح معرض صور أعمال الفني */
async function openGallery(worker) {
  const dialog = $("galleryDialog");
  const grid = $("galleryGrid");
  const status = $("galleryStatus");
  if (!dialog || !grid || !status) return;

  $("galleryTitle").textContent = "صور أعمال " + (worker.name || "الفني");
  grid.innerHTML = "";
  status.textContent = "جارٍ تحميل الصور...";
  dialog.showModal();

  const paths = Array.isArray(worker.photos) ? worker.photos.filter(Boolean) : [];
  if (!paths.length) {
    status.textContent = "لا توجد صور مرفقة لهذا الملف.";
    return;
  }

  try {
    await batchSignPaths(paths);
    const urls = paths.map(path => {
      const cached = signedUrlCache.get(path);
      return cached && cached.expiresAt > Date.now() + 30000 ? cached.url : null;
    }).filter(Boolean);
    if (!urls.length) {
      status.textContent = "تعذر تحميل الصور حاليًا.";
      return;
    }
    status.textContent = `عدد الصور المعروضة: ${urls.length}`;
    urls.forEach((url, index) => {
      const link = document.createElement("a");
      link.href = url;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      link.className = "gallery-item";
      const img = document.createElement("img");
      img.src = url;
      img.alt = `عمل ${index + 1} للفني ${worker.name || ""}`;
      img.loading = "lazy";
      link.appendChild(img);
      grid.appendChild(link);
    });
  } catch {
    status.textContent = "حدث خطأ أثناء عرض الصور.";
  }
}

/* إعادة ضبط البحث */
function resetFilters() {
  if ($("q")) $("q").value = "";
  if ($("area")) $("area").value = "";
  if ($("cat")) $("cat").value = "";
  chosen = "";
  multiCats = [];
  syncCategoryButtons("");
  render();
}

/* تحديث حالة التحميل والفراغ والخطأ */
function updateDirectoryState(filteredCount) {
  const loadingEl = $("loading");
  const emptyEl = $("empty");
  const countEl = $("count");
  const resetBtn = $("resetSearchBtn");

  const hasFilters = Boolean(
    ($("q")?.value || "").trim() ||
    ($("area")?.value || "").trim() ||
    chosen ||
    ($("cat")?.value || "") ||
    multiCats.length
  );

  if (resetBtn) resetBtn.hidden = !hasFilters;

  if (!isLoaded) {
    if (loadingEl) loadingEl.hidden = false;
    if (emptyEl) emptyEl.hidden = true;
    if (countEl) countEl.textContent = "جارٍ التحميل...";
    return;
  }

  if (loadingEl) loadingEl.hidden = true;
  if (countEl) countEl.textContent = filteredCount + " فني";

  if (!emptyEl) return;

  if (loadError) {
    emptyEl.hidden = false;
    $("emptyTitle").textContent = "تعذر تحميل الدليل";
    $("emptyDesc").textContent = loadError;
    $("emptyActions").innerHTML = '<button type="button" class="btn light" id="retryLoadBtn">إعادة المحاولة</button>';
    $("retryLoadBtn")?.addEventListener("click", reloadWorkers);
    return;
  }

  if (filteredCount > 0) {
    emptyEl.hidden = true;
    return;
  }

  emptyEl.hidden = false;
  if (workers.length === 0) {
    $("emptyTitle").textContent = "لا توجد ملفات منشورة حاليًا";
    $("emptyDesc").textContent = "لم تتم إضافة فنيين معتمدين إلى الدليل بعد.";
    $("emptyActions").innerHTML = '<a class="btn light" href="technician.html">أضف أول فني</a>';
  } else {
    $("emptyTitle").textContent = "لا توجد نتائج مطابقة لبحثك";
    $("emptyDesc").textContent = "جرّب تغيير كلمات البحث أو الحي أو اختيار تخصص آخر.";
    $("emptyActions").innerHTML = '<button type="button" class="btn light" id="clearEmptyFiltersBtn">عرض جميع الفنيين</button>';
    $("clearEmptyFiltersBtn")?.addEventListener("click", resetFilters);
  }
}

/* عرض الفنيين المعتمدين فقط */
function render() {
  const container = $("workers");
  if (!container) return;

  const qRaw = ($("q")?.value || "").trim();
  const areaRaw = ($("area")?.value || "").trim();
  const cat = chosen || ($("cat")?.value || "");

  const qTokens = normalizeSearchText(qRaw).split(" ").filter(Boolean);
  const areaTokens = normalizeSearchText(areaRaw).split(" ").filter(Boolean);

  const list = workers.filter(w => {
    const cs = Array.isArray(w.categories) ? w.categories : [];
    const ar = Array.isArray(w.areas) ? w.areas.join(" ") : "";
    const { tel, whatsapp } = normalizeSaudiPhone(w.phone);

    const all = normalizeSearchText([
      w.name,
      w.city,
      ar,
      w.description,
      tel,
      whatsapp,
      ...cs
    ].join(" "));

    const locationText = normalizeSearchText(`${w.city || ""} ${ar}`);

    const matchesQ = !qTokens.length || qTokens.every(token => {
      const expanded = expandTerm(token);
      return expanded.some(term => all.includes(term));
    });

    const matchesArea = !areaTokens.length || areaTokens.every(token => locationText.includes(token));

    const matchesCat = multiCats.length
      ? multiCats.some(c => matchesCategory(cs, c))
      : (!cat || matchesCategory(cs, cat));

    return matchesQ && matchesArea && matchesCat;
  });

  container.innerHTML = "";

  list.forEach(w => {
    const cs = Array.isArray(w.categories) ? w.categories : [];
    const ar = Array.isArray(w.areas) ? w.areas.join("، ") : "";
    const { tel, whatsapp } = normalizeSaudiPhone(w.phone);
    const photos = Array.isArray(w.photos) ? w.photos.filter(Boolean) : [];
    const thumbCache = photos.length ? signedUrlCache.get(photos[0]) : null;
    const thumbUrl = thumbCache && thumbCache.expiresAt > Date.now() + 30000 ? thumbCache.url : "";

    const card = document.createElement("article");
    card.className = "worker";

    const photo = thumbUrl
      ? `<div class="worker-photo"><img src="${esc(thumbUrl)}" alt="أعمال ${esc(w.name)}" loading="lazy" decoding="async"></div>`
      : `<div class="worker-avatar" aria-hidden="true">${esc(String(w.name || "ف").trim().charAt(0) || "ف")}</div>`;

    card.innerHTML = `
      <div class="worker-top">
        ${photo}
        <div class="worker-identity">
          <span class="verified-label"><i aria-hidden="true">✓</i> مدرج في الدليل</span>
          <h3>${esc(w.name)}</h3>
          <div class="muted worker-location">${ar ? "⌖ " + esc(w.city ? w.city + " — " + ar : ar) : esc(w.city || "")}</div>
        </div>
      </div>
      <p class="worker-description">${esc(w.description || "للتواصل والاستفسار عن الخدمة مباشرة.")}</p>
      <div class="tags">
        ${cs.map(c => `<span>${esc(c)}</span>`).join("")}
      </div>
      <div class="worker-actions">
        ${tel ? `<a href="tel:${esc(tel)}">اتصال</a>` : ""}
        ${whatsapp ? `<a class="alt" target="_blank" rel="noopener noreferrer" href="https://wa.me/${esc(whatsapp)}">واتساب</a>` : ""}
        ${photos.length ? `<button class="worker-gallery-btn" type="button">الصور (${photos.length})</button>` : ""}
        <button class="report-worker" type="button">إبلاغ</button>
      </div>
    `;

    card.querySelector(".worker-gallery-btn")?.addEventListener("click", () => openGallery(w));
    card.querySelector(".worker-photo")?.addEventListener("click", () => openGallery(w));

    card.querySelector(".report-worker")?.addEventListener("click", () => {
      $("reportForm").reset();
      $("reportProfileId").value = w.id;
      $("reportTechnicianName").textContent = "الملف: " + (w.name || "");
      $("reportStatus").textContent = "";
      $("reportDialog").showModal();
    });

    container.appendChild(card);
  });

  updateDirectoryState(list.length);
}

/* جلب الفنيين المنشورين عبر View المخصص مع توافق احتياطي */
async function loadWorkers() {
  isLoaded = false;
  loadError = "";
  updateDirectoryState(0);

  let result = await supabaseClient
    .from("published_technicians")
    .select("id,name,phone,city,areas,categories,description,photos")
    .order("created_at", { ascending: false });

  if (result.error) {
    console.error("published_technicians query failed:", result.error);
    throw new Error("تعذر تحميل الدليل حاليًا. يرجى المحاولة مرة أخرى لاحقًا.");
  }

  workers = result.data || [];
  isLoaded = true;
  render();

  /* توقيع الصورة الأولى لكل فني بدفعة واحدة بعد عرض البطاقات */
  const firstPaths = workers
    .map(item => (Array.isArray(item.photos) && item.photos.length ? item.photos[0] : ""))
    .filter(Boolean);

  if (firstPaths.length) {
    await batchSignPaths(firstPaths);
    render();
  }
}

async function reloadWorkers() {
  try {
    if (!supabaseClient) await connectDatabase();
    await loadWorkers();
  } catch (error) {
    isLoaded = true;
    loadError = error.message || "حدث خطأ أثناء تحميل الدليل.";
    updateDirectoryState(0);
  }
}

/* قراءة معاملات البحث من الرابط لدعم صفحات المناطق والتخصصات */
function applyUrlFilters() {
  const params = new URLSearchParams(window.location.search);
  const q = params.get("q");
  const area = params.get("area");
  const cat = params.get("cat");
  const cats = params.get("cats");

  if (q && $("q")) $("q").value = q;
  if (area && $("area")) $("area").value = area;
  if (cat && $("cat")) {
    chosen = cat;
    $("cat").value = cat;
    syncCategoryButtons(cat);
  }
  if (cats) {
    multiCats = cats.split(",").map(x => x.trim()).filter(Boolean);
  }

  if (q || area || cat || cats) {
    setTimeout(() => $("directory")?.scrollIntoView({ behavior: "smooth" }), 200);
  }
}

const MAX_REPORT_IMAGE_BYTES = 5 * 1024 * 1024;
const ALLOWED_REPORT_TYPES = ["image/jpeg", "image/png", "image/webp"];

async function verifyReportImageBytes(file) {
  const buf = await file.slice(0, 12).arrayBuffer();
  const b = new Uint8Array(buf);
  const isJpg = b.length >= 3 && b[0] === 0xFF && b[1] === 0xD8 && b[2] === 0xFF;
  const isPng = b.length >= 4 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4E && b[3] === 0x47;
  const isWebp = b.length >= 12 &&
    b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 &&
    b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50;
  return (file.type === "image/jpeg" && isJpg) ||
         (file.type === "image/png" && isPng) ||
         (file.type === "image/webp" && isWebp);
}

function canvasToBlob(canvas, type, quality) {
  return new Promise(resolve => canvas.toBlob(resolve, type, quality));
}

async function compressReportImage(file) {
  if (!ALLOWED_REPORT_TYPES.includes(file.type)) {
    throw new Error("الصور المقبولة للبلاغ هي JPG وPNG وWEBP فقط.");
  }
  if (!fi  $("reportForm")?.addEventListener("submit", async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const button = form.querySelector('button[type="submit"]');
    button.disabled = true;

    try {
      const fd = new FormData();
      fd.append("profile_id", $("reportProfileId").value);
      fd.append("reason", $("reportReason").value);
      fd.append("details", $("reportDetails").value.trim());
      fd.append("reporter_contact", $("reportContact").value.trim());
      fd.append("website", $("reportWebsite").value);

      const evidenceInput = $("reportEvidence");
      const rawFile = evidenceInput?.files?.[0] || null;
      if (rawFile) {
        $("reportStatus").textContent = "جارٍ تجهيز وضغط الصورة...";
        const compressedFile = await compressReportImage(rawFile);
        if (!compressedFile || compressedFile.size <= 0 || compressedFile.size >= MAX_REPORT_IMAGE_BYTES) {
          throw new Error("تعذر ضغط الصورة إلى أقل من 5 ميجابايت. يرجى اختيار صورة أصغر.");
        }
        fd.append("evidence", compressedFile, compressedFile.name);
      }

      $("reportStatus").textContent = "جارٍ إرسال البلاغ...";

      const response = await fetch(SUPABASE_URL + "/functions/v1/report-technician", {
        method: "POST",
        headers: { "apikey": SUPABASE_ANON_KEY },
        body: fd
      });

      const result = await response.json().catch(() => ({}));
      if (response.status === 429) {
        throw new Error("تم تجاوز الحد المسموح للبلاغات مؤقتًا، يرجى المحاولة لاحقًا.");
      }
      if (!response.ok || result?.ok === false) {
        throw new Error(result.error || "تعذر إرسال البلاغ.");
      }

      $("reportStatus").textContent = "شكرًا لك، تم استلام البلاغ وسيتم مراجعته.";
      form.reset();
      setTimeout(() => $("reportDialog")?.close(), 1200);
    } catch (error) {
      $("reportStatus").textContent = error.message || "تعذر إرسال البلاغ.";
    } finally {
      button.disabled = false;
    }
  });w, h);

          const qList = outType === "image/png" ? [undefined] : qualities;
          for (const q of qList) {
            const blob = await canvasToBlob(canvas, outType, q);
            if (!blob || blob.type !== outType) continue;
            if (blob.size > 0 && blob.size < MAX_REPORT_IMAGE_BYTES) {
              const ext = outType === "image/png" ? "png" : outType === "image/webp" ? "webp" : "jpg";
              const baseName = (file.name || "evidence").replace(/\.[^.]+$/, "");
              return new File([blob], `${baseName}.${ext}`, {
                type: outType,
                lastModified: Date.now()
              });
            }
          }
        }
      }

      throw new Error("تعذر ضغط الصورة إلى أقل من 5 ميجابايت. يرجى اختيار صورة أصغر حجمًا أو بدقة أقل.");
    } finally {
      canvas.width = 0;
      canvas.height = 0;
    }
  } finally {
    bitmap?.close?.();
    if (objectUrl) URL.revokeObjectURL(objectUrl);
  }
}

/* تشغيل الموقع */
async function startApp() {
  setupCategories();
  applyUrlFilters();

  $("searchForm")?.addEventListener("submit", event => {
    event.preventDefault();
    render();
    $("directory")?.scrollIntoView({ behavior: "smooth" });
  });

  $("q")?.addEventListener("input", render);
  $("area")?.addEventListener("input", render);
  $("resetSearchBtn")?.addEventListener("click", resetFilters);

  $("cat")?.addEventListener("change", event => {
    multiCats = [];
    chosen = event.target.value || "";
    syncCategoryButtons(chosen);
    render();
  });

  const reportDialog = $("reportDialog");
  $("closeReport")?.addEventListener("click", () => reportDialog?.close());
  reportDialog?.addEventListener("click", event => {
    if (event.target === reportDialog) reportDialog.close();
  });

  const galleryDialog = $("galleryDialog");
  $("closeGallery")?.addEventListener("click", () => galleryDialog?.close());
  galleryDialog?.addEventListener("click", event => {
    if (event.target === galleryDialog) galleryDialog.close();
  });

  $("reportForm")?.addEventListener("submit", async event => {
    event.preventDefault();
    const button = event.currentTarget.querySelector('button[type="submit"]');
    button.disabled = true;
    $("reportStatus").textContent = "جارٍ إرسال البلاغ...";

    try {
      const evidence = $("reportEvidence")?.files?.[0] || null;
      if (evidence) {
        if (!["image/jpeg", "image/png", "image/webp"].includes(evidence.type)) throw new Error("الصور المقبولة JPG وPNG وWEBP فقط.");
        if (evidence.size > 5 * 1024 * 1024) throw new Error("يجب ألا يتجاوز حجم الصورة 5 ميجابايت.");
      }

      const payload = new FormData();
      payload.append("profile_id", $("reportProfileId").value);
      payload.append("reason", $("reportReason").value);
      payload.append("details", $("reportDetails").value.trim());
      payload.append("reporter_contact", $("reportContact").value.trim());
      payload.append("website", $("reportWebsite").value);
      if (evidence) payload.append("evidence", evidence, evidence.name);

      const response = await fetch(SUPABASE_URL + "/functions/v1/report-technician", {
        method: "POST",
        headers: { "apikey": SUPABASE_ANON_KEY },
        body: payload
      });

      const result = await response.json().catch(() => ({}));
      if (response.status === 429) {
        throw new Error("تم تجاوز الحد المسموح للبلاغات حاليًا، يرجى المحاولة لاحقًا.");
      }
      if (!response.ok) {
        throw new Error(result.error || "تعذر إرسال البلاغ حاليًا.");
      }

      $("reportStatus").textContent = "شكرًا لك، تم استلام البلاغ وسيتم مراجعته.";
      event.currentTarget.reset();
      setTimeout(() => reportDialog?.close(), 1200);
    } catch (error) {
      $("reportStatus").textContent = error.message || "تعذر إرسال البلاغ.";
    } finally {
      button.disabled = false;
    }
  });

  const menuBtn = $("menuBtn");
  const nav = $("nav");
  menuBtn?.addEventListener("click", () => {
    const isOpen = nav?.classList.toggle("open");
    menuBtn.setAttribute("aria-expanded", isOpen ? "true" : "false");
  });

  nav?.querySelectorAll("a").forEach(link => {
    link.addEventListener("click", () => {
      nav.classList.remove("open");
      menuBtn?.setAttribute("aria-expanded", "false");
    });
  });

  if ($("year")) {
    $("year").textContent = new Date().getFullYear();
  }

  await reloadWorkers();
}

startApp();
