// بوابة الفنيين: تستخدم إعدادات إعادة التوجيه المعتمدة في Supabase Auth.
const SUPABASE_URL = "https://sgclvofeonulndanlpcg.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable_T7cUFsqXKav3L90kO5IAJQ_t8OSQZWG";
const BUCKET = "technician-photos";
const client = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
const $ = id => document.getElementById(id);
const AUTH_REDIRECT_URL = new URL("./technician.html", window.location.href).href;

let currentUser = null;
let currentProfile = null;
let keptAppPhotos = [];
let keptProfilePhotos = [];
let isRecoveryMode = false;

// Prevent the SIGNED_IN event and initial getSession() from loading the same
// technician account twice when they complete concurrently.
let accountLoadPromise = null;
let accountLoadUserId = null;

// حماية واجهة المصادقة من النقر المتكرر وإرسال الطلبات المتزامنة.
let loginAttemptInFlight = false;
let loginCooldownUntil = 0;
let loginFailureStreak = 0;
let recoveryEmailInFlight = false;
let recoveryEmailCooldownUntil = 0;

function startButtonCooldown(button, seconds, label, prefix = "يمكنك المحاولة بعد") {
  if (!button) return;
  if (button._cooldownInterval) window.clearInterval(button._cooldownInterval);
  const endsAt = Date.now() + seconds * 1000;
  button.disabled = true;

  const update = () => {
    const remaining = Math.max(0, Math.ceil((endsAt - Date.now()) / 1000));
    if (remaining === 0) {
      window.clearInterval(button._cooldownInterval);
      button._cooldownInterval = null;
      button.disabled = false;
      button.textContent = label;
      return;
    }
    button.textContent = prefix + " " + remaining + " ثانية";
  };

  update();
  button._cooldownInterval = window.setInterval(update, 250);
}

function isRateLimitError(err) {
  const msg = String(err?.message || "").toLowerCase();
  return msg.includes("rate limit") || msg.includes("too many requests") || msg.includes("429");
}

function message(id, text, isError = false) {
  const el = $(id);
  if (!el) return;
  el.textContent = text;
  el.classList.toggle("error", isError);
}

function split(value) {
  return String(value || "").split(/[,،\n]/).map(x => x.trim()).filter(Boolean);
}

function toWesternDigits(value) {
  return String(value ?? "")
    .replace(/[٠-٩]/g, d => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)))
    .replace(/[۰-۹]/g, d => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)));
}

function escapeText(value) {
  return String(value ?? "").replace(/[&<>"']/g, c => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  }[c]));
}

/* ترجمة أخطاء المصادقة والبيانات لرسائل عربية واضحة دون كشف تفاصيل تقنية */
function friendlyError(err, fallback = "حدث خطأ غير متوقع، يرجى المحاولة مرة أخرى.") {
  const msg = String(err?.message || "").toLowerCase();
  if (msg.includes("invalid login credentials")) return "البريد الإلكتروني أو كلمة المرور غير صحيحة.";
  if (msg.includes("email not confirmed")) return "يرجى تأكيد بريدك الإلكتروني عبر الرابط المرسل إليك أولًا.";
  if (msg.includes("user already registered")) return "هذا البريد الإلكتروني مسجل بالفعل. يمكنك تسجيل الدخول.";
  if (msg.includes("technician_applications_one_pending_per_user") || msg.includes("duplicate key value violates unique constraint")) {
    return "لديك طلب قيد المراجعة بالفعل. انتظر نتيجة الإدارة قبل إرسال طلب جديد.";
  }
  if (msg.includes("password should be at least")) return "يجب أن تتكون كلمة المرور من 8 أحرف على الأقل.";
  if (msg.includes("rate limit") || msg.includes("too many requests")) return "تم إرسال محاولات كثيرة مؤقتًا، يرجى الانتظار قليلًا.";
  if (msg.includes("network") || msg.includes("failed to fetch")) return "تعذر الاتصال بالخادم، تحقق من اتصالك بالإنترنت.";
  if (err?.isUserError) return err.message;
  return fallback;
}

function userError(msg) {
  const err = new Error(msg);
  err.isUserError = true;
  return err;
}

function toggleAuth(mode) {
  $("signupForm").classList.toggle("account-hidden", mode !== "signup");
  $("loginForm").classList.toggle("account-hidden", mode !== "login");
  $("recoveryForm").classList.toggle("account-hidden", mode !== "recovery");
  $("authTabs").classList.toggle("account-hidden", mode === "recovery");
  $("showSignup").classList.toggle("active", mode === "signup");
  $("showLogin").classList.toggle("active", mode === "login");
  message("authMessage", "");
}

function setBusy(form, busy) {
  form.querySelectorAll("button").forEach(button => { button.disabled = busy; });
}

function showDashboard(user) {
  currentUser = user;
  $("authPanel").classList.add("account-hidden");
  $("dashboard").classList.remove("account-hidden");
  $("accountEmail").textContent = user.email || "";
}

function showRecoveryScreen() {
  isRecoveryMode = true;
  $("dashboard").classList.add("account-hidden");
  $("authPanel").classList.remove("account-hidden");
  toggleAuth("recovery");
  message("authMessage", "أدخل كلمة المرور الجديدة لإكمال استعادة حسابك.");
}

/* التحقق من البصمة الثنائية للصورة (Magic Bytes) لمنع تزييف امتدادات الملفات */
async function validateImageSignature(file) {
  const buffer = await file.slice(0, 12).arrayBuffer();
  const b = new Uint8Array(buffer);
  const isJpeg = b.length >= 3 && b[0] === 0xFF && b[1] === 0xD8 && b[2] === 0xFF;
  const isPng = b.length >= 4 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4E && b[3] === 0x47;
  const isWebp = b.length >= 12 &&
    b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 &&
    b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50;

  if (file.type === "image/jpeg" && isJpeg) return "jpg";
  if (file.type === "image/png" && isPng) return "png";
  if (file.type === "image/webp" && isWebp) return "webp";
  throw userError("محتوى الصورة غير صالح. يرجى اختيار صور JPG أو PNG أو WEBP حقيقية.");
}

async function uploadPhotos(files, userId) {
  if (files.length > 6) throw userError("يمكنك إضافة 6 صور كحد أقصى.");
  const validated = [];

  for (const file of files) {
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      throw userError("الصور المقبولة JPG وPNG وWEBP فقط.");
    }
    if (!file.size || file.size > 5 * 1024 * 1024) {
      throw userError("حجم كل صورة يجب ألا يتجاوز 5 ميجابايت.");
    }
    const ext = await validateImageSignature(file);
    validated.push({ file, ext });
  }

  const paths = [];
  try {
    for (const item of validated) {
      const path = "technicians/" + userId + "/" + crypto.randomUUID() + "." + item.ext;
      const { error } = await client.storage.from(BUCKET).upload(path, item.file, {
        contentType: item.file.type,
        upsert: false
      });
      if (error) throw error;
      paths.push(path);
    }
    return paths;
  } catch (error) {
    if (paths.length) {
      await client.storage.from(BUCKET).remove(paths).catch(() => {});
    }
    throw error;
  }
}

/* عرض الصور الحالية مع خيار إزالتها من الطلب الجديد دون المساس بالملف المنشور حاليًا */
async function renderExistingPhotos(containerId, pathsGetter, pathsSetter) {
  const host = $(containerId);
  if (!host) return;
  const paths = pathsGetter();
  host.innerHTML = "";

  if (!paths.length) {
    host.classList.add("account-hidden");
    return;
  }

  host.classList.remove("account-hidden");
  const title = document.createElement("p");
  title.className = "account-muted photo-preview-title";
  title.textContent = `الصور المرفقة الحالية (${paths.length}): يمكنك إزالة أي صورة من الطلب الجديد.`;
  host.appendChild(title);

  const urlMap = new Map();
  const { data } = await client.storage.from(BUCKET).createSignedUrls(paths, 3600).catch(() => ({ data: null }));
  if (Array.isArray(data)) {
    data.forEach(item => {
      if (item?.path && item?.signedUrl) urlMap.set(item.path, item.signedUrl);
    });
  }

  const list = document.createElement("div");
  list.className = "photo-preview-list";

  paths.forEach((path, idx) => {
    const chip = document.createElement("div");
    chip.className = "photo-chip";
    const url = urlMap.get(path);
    if (url) {
      const img = document.createElement("img");
      img.src = url;
      img.alt = "صورة مرفقة " + (idx + 1);
      chip.appendChild(img);
    } else {
      const span = document.createElement("span");
      span.textContent = "صورة #" + (idx + 1);
      chip.appendChild(span);
    }

    const removeBtn = document.createElement("button");
    removeBtn.type = "button";
    removeBtn.className = "photo-remove-btn";
    removeBtn.textContent = "إزالة";
    removeBtn.addEventListener("click", () => {
      pathsSetter(pathsGetter().filter(p => p !== path));
      renderExistingPhotos(containerId, pathsGetter, pathsSetter);
    });
    chip.appendChild(removeBtn);
    list.appendChild(chip);
  });

  host.appendChild(list);
}

async function loadNotifications(userId) {
  const host = $("notifications");
  host.textContent = "جارٍ تحميل الإشعارات...";
  const { data, error } = await client.from("technician_notifications")
    .select("id,title,message,created_at,read_at")
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(20);

  if (error) {
    host.textContent = "تعذر تحميل الإشعارات حاليًا.";
    return;
  }

  host.innerHTML = "";
  if (!data?.length) {
    host.textContent = "لا توجد إشعارات جديدة حاليًا.";
    return;
  }

  for (const item of data) {
    const card = document.createElement("article");
    card.className = "account-notification" + (item.read_at ? " is-read" : "");
    const date = new Date(item.created_at).toLocaleString("ar-SA");
    card.innerHTML =
      "<b>" + escapeText(item.title) + "</b>" +
      "<p>" + escapeText(item.message) + "</p>" +
      "<small>" + escapeText(date) + "</small>";

    if (!item.read_at) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "btn light";
      button.textContent = "تحديد كمقروء";

      const markAsRead = async () => {
        button.disabled = true;
        const { error: updateError } = await client.from("technician_notifications")
          .update({ read_at: new Date().toISOString() })
          .eq("id", item.id);
        if (updateError) {
          button.disabled = false;
          throw updateError;
        }
        card.classList.add("is-read");
        button.remove();
      };

      button.addEventListener("click", async () => {
        try {
          await markAsRead();
        } catch {
          message("dashboardMessage", "تعذر تحديث حالة الإشعار بسبب مشكلة اتصال. حاول مرة أخرى.", true);
        }
      });
      card.appendChild(button);

      if (typeof window.showUserNotice === "function") {
        window.showUserNotice(
          item.title + "\n\n" + item.message,
          false,
          markAsRead,
          "إشعار من إدارة الموقع",
          "قرأت الإشعار"
        );
      }
    }
    host.appendChild(card);
  }
}

function readForm(form) {
  const fd = new FormData(form);
  const rawPhone = toWesternDigits(String(fd.get("phone") || "").trim());
  const data = {
    name: String(fd.get("name") || "").trim(),
    phone: rawPhone,
    city: String(fd.get("city") || "").trim(),
    areas: split(fd.get("areas")),
    categories: split(fd.get("categories")),
    description: String(fd.get("description") || "").trim()
  };

  if (!data.name || !data.phone || !data.city || !data.areas.length || !data.categories.length) {
    throw userError("يرجى إكمال الاسم والهاتف والمدينة والأحياء والتخصصات.");
  }

  if (data.name.length > 120 || data.phone.length > 30 || data.city.length > 100) {
    throw userError("تأكد من أن الاسم لا يتجاوز 120 حرفًا، والهاتف 30، والمدينة 100.");
  }
  if (data.areas.length > 20 || data.areas.some(item => item.length > 80)) {
    throw userError("يمكنك إدخال 20 حيًا كحد أقصى، وبحد 80 حرفًا لكل حي.");
  }
  if (data.categories.length > 20 || data.categories.some(item => item.length > 80)) {
    throw userError("يمكنك إدخال 20 تخصصًا كحد أقصى، وبحد 80 حرفًا لكل تخصص.");
  }
  if (data.description.length > 1200) {
    throw userError("وصف الخدمات لا يمكن أن يتجاوز 1200 حرف.");
  }

  const digitsCount = data.phone.replace(/\D/g, "").length;
  if (digitsCount < 8 || digitsCount > 15) {
    throw userError("يرجى إدخال رقم هاتف أو واتساب صحيح.");
  }

  return data;
}

function fillForm(form, source) {
  if (!form || !source) return;
  for (const key of ["name", "phone", "city", "description"]) {
    form.elements[key].value = source[key] || "";
  }
  form.elements.areas.value = (source.areas || []).join("، ");
  form.elements.categories.value = (source.categories || []).join("، ");
}

async function loadAccountData(user) {
  showDashboard(user);
  message("accountState", "جارٍ تحميل ملفك...");
  message("dashboardMessage", "");
  await loadNotifications(user.id);

  const [profileResult, appsResult] = await Promise.all([
    client.from("technician_profiles").select("*").eq("user_id", user.id).maybeSingle(),
    client.from("technician_applications")
      .select("id,status,created_at,name,phone,city,areas,categories,description,photos")
      .eq("user_id", user.id)
      .order("created_at", { ascending: false })
      .limit(10)
  ]);

  if (profileResult.error) throw profileResult.error;
  if (appsResult.error) throw appsResult.error;

  currentProfile = profileResult.data;
  const applications = appsResult.data || [];
  const latest = applications[0] || null;
  const pendingApp = applications.find(item => item.status === "pending") || null;

  if (currentProfile?.is_published) {
    $("applicationForm").classList.add("account-hidden");

    if (pendingApp) {
      $("profileForm").classList.add("account-hidden");
      message(
        "accountState",
        "ملفك منشور حاليًا للزوار، ولديك طلب تعديل قيد المراجعة. ستبقى بياناتك المنشورة السابقة ظاهرة حتى توافق الإدارة على التعديلات الجديدة."
      );
      return;
    }

    const latestIsRejectedEdit = latest &&
      latest.status === "rejected" &&
      latest.id !== currentProfile.application_id &&
      new Date(latest.created_at) >= new Date(currentProfile.updated_at || currentProfile.created_at);

    const source = latestIsRejectedEdit ? latest : currentProfile;
    fillForm($("profileForm"), source);
    keptProfilePhotos = Array.isArray(source.photos) ? [...source.photos] : [];
    await renderExistingPhotos("profileExistingPhotos", () => keptProfilePhotos, v => { keptProfilePhotos = v; });

    $("profileForm").classList.remove("account-hidden");
    message(
      "accountState",
      latestIsRejectedEdit
        ? "ملفك السابق ما زال منشورًا للزوار، لكن لم تتم الموافقة على طلب التعديل الأخير. يمكنك مراجعة البيانات وإرسال طلب تعديل جديد."
        : "ملفك المهني منشور حاليًا. يمكنك إرسال طلب تعديل جديد للمراجعة مع بقاء البيانات الحالية ظاهرة حتى الموافقة."
    );
    return;
  }

  $("profileForm").classList.add("account-hidden");

  if (pendingApp) {
    $("applicationForm").classList.add("account-hidden");
    message("accountState", "طلبك قيد المراجعة. لن يظهر ملفك للزوار حتى توافق الإدارة.");
    return;
  }

  const source = latest || currentProfile;
  if (source) {
    fillForm($("applicationForm"), source);
    keptAppPhotos = Array.isArray(source.photos) ? [...source.photos] : [];
  } else {
    $("applicationForm").reset();
    keptAppPhotos = [];
  }

  await renderExistingPhotos("appExistingPhotos", () => keptAppPhotos, v => { keptAppPhotos = v; });
  $("applicationForm").classList.remove("account-hidden");

  if (latest && latest.status === "rejected") {
    message("accountState", "لم تتم الموافقة على طلبك السابق. راجع بياناتك ثم أرسل طلبًا جديدًا.");
  } else if (currentProfile && !currentProfile.is_published) {
    message("accountState", "ملفك غير منشور حاليًا. يمكنك تحديث بياناتك وإرسالها للمراجعة من جديد.");
  } else {
    message("accountState", "أكمل بياناتك المهنية لإرسال طلب الانضمام.");
  }
}

// Reuse an in-flight load for the same account instead of issuing duplicate
// profile, application, and notification queries.
function loadAccount(user) {
  if (!user?.id) return Promise.resolve();
  if (accountLoadPromise && accountLoadUserId === user.id) {
    return accountLoadPromise;
  }

  const pending = loadAccountData(user);
  accountLoadUserId = user.id;
  accountLoadPromise = pending;

  pending.then(
    () => {
      if (accountLoadPromise === pending) {
        accountLoadPromise = null;
        accountLoadUserId = null;
      }
    },
    () => {
      if (accountLoadPromise === pending) {
        accountLoadPromise = null;
        accountLoadUserId = null;
      }
    }
  );

  return pending;
}

$("showSignup").addEventListener("click", () => toggleAuth("signup"));
$("showLogin").addEventListener("click", () => toggleAuth("login"));

$("signupForm").addEventListener("submit", async e => {
  e.preventDefault();
  const form = e.currentTarget;
  setBusy(form, true);
  message("authMessage", "جارٍ إنشاء الحساب...");

  const email = $("signupEmail").value.trim();
  const password = $("signupPassword").value;
  if (password !== $("signupConfirm").value) {
    message("authMessage", "كلمتا المرور غير متطابقتين.", true);
    setBusy(form, false);
    return;
  }

  try {
    const { data, error } = await client.auth.signUp({
      email,
      password,
      options: { emailRedirectTo: AUTH_REDIRECT_URL }
    });
    if (error) throw error;

    if (data.session && data.user) {
      await loadAccount(data.user);
    } else {
      toggleAuth("login");
      $("loginEmail").value = email;
      message("authMessage", "تم إنشاء الحساب. تحقق من بريدك الإلكتروني واضغط رابط التأكيد، ثم سجّل الدخول لإكمال بياناتك.");
    }
  } catch (err) {
    message("authMessage", friendlyError(err, "تعذر إنشاء الحساب حاليًا."), true);
  } finally {
    setBusy(form, false);
  }
});

$("loginForm").addEventListener("submit", async e => {
  e.preventDefault();
  const form = e.currentTarget;
  const loginButton = form.querySelector('button[type="submit"]');

  // يمنع Enter أو النقر المتكرر من إطلاق طلب ثانٍ أثناء المحاولة أو فترة الانتظار.
  if (loginAttemptInFlight) return;
  if (Date.now() < loginCooldownUntil) {
    const remaining = Math.ceil((loginCooldownUntil - Date.now()) / 1000);
    message("authMessage", "يرجى الانتظار " + remaining + " ثانية قبل إعادة المحاولة.", true);
    return;
  }

  loginAttemptInFlight = true;
  let authenticationFailed = false;
  let authenticationError = null;
  setBusy(form, true);
  message("authMessage", "جارٍ تسجيل الدخول...");

  try {
    const { data, error } = await client.auth.signInWithPassword({
      email: $("loginEmail").value.trim(),
      password: $("loginPassword").value
    });
    if (error) {
      authenticationFailed = true;
      authenticationError = error;
      throw error;
    }
    loginFailureStreak = 0;
    await loadAccount(data.user);
  } catch (err) {
    message("authMessage", friendlyError(err, "تعذر تسجيل الدخول، تحقق من البريد وكلمة المرور."), true);
  } finally {
    loginAttemptInFlight = false;
    setBusy(form, false);

    if (authenticationFailed) {
      loginFailureStreak = Math.min(loginFailureStreak + 1, 6);
      const seconds = isRateLimitError(authenticationError)
        ? Math.min(300, 60 * (2 ** (loginFailureStreak - 1)))
        : Math.min(30, 5 * (2 ** (loginFailureStreak - 1)));
      loginCooldownUntil = Date.now() + seconds * 1000;
      startButtonCooldown(loginButton, seconds, "تسجيل الدخول", "إعادة المحاولة بعد");
      message(
        "authMessage",
        friendlyError(authenticationError, "تعذر تسجيل الدخول، تحقق من البريد وكلمة المرور.") +
          " يمكنك المحاولة مجددًا بعد " + seconds + " ثانية.",
        true
      );
    }
  }
});

$("resetPassword").addEventListener("click", async () => {
  const email = $("loginEmail").value.trim();
  const btn = $("resetPassword");
  if (!email) {
    message("authMessage", "اكتب بريدك الإلكتروني أولًا لإرسال رابط إعادة التعيين.", true);
    return;
  }
  if (recoveryEmailInFlight) return;
  if (Date.now() < recoveryEmailCooldownUntil) {
    const remaining = Math.ceil((recoveryEmailCooldownUntil - Date.now()) / 1000);
    message("authMessage", "يرجى الانتظار " + remaining + " ثانية قبل طلب رابط جديد.", true);
    return;
  }

  recoveryEmailInFlight = true;
  btn.disabled = true;
  message("authMessage", "جارٍ إرسال رابط الاستعادة...");
  let cooldownSeconds = 0;
  try {
    const { error } = await client.auth.resetPasswordForEmail(email, { redirectTo: AUTH_REDIRECT_URL });
    if (error) throw error;
    cooldownSeconds = 60;
    message("authMessage", "إذا كان البريد مسجلًا، فسيصلك رابط إعادة التعيين. يمكنك طلب رابط آخر بعد دقيقة.");
  } catch (err) {
    cooldownSeconds = isRateLimitError(err) ? 120 : 15;
    message(
      "authMessage",
      friendlyError(err, "تعذر إرسال رابط إعادة التعيين حاليًا.") +
        " انتظر " + cooldownSeconds + " ثانية قبل المحاولة مجددًا.",
      true
    );
  } finally {
    recoveryEmailInFlight = false;
    recoveryEmailCooldownUntil = Date.now() + cooldownSeconds * 1000;
    if (cooldownSeconds > 0) {
      startButtonCooldown(btn, cooldownSeconds, "نسيت كلمة المرور؟", "إعادة الطلب بعد");
    } else {
      btn.disabled = false;
    }
  }
});

$("recoveryForm").addEventListener("submit", async e => {
  e.preventDefault();
  const form = e.currentTarget;
  const password = $("recoveryPassword").value;
  if (password !== $("recoveryConfirm").value) {
    message("authMessage", "كلمتا المرور غير متطابقتين.", true);
    return;
  }
  setBusy(form, true);
  message("authMessage", "جارٍ تحديث كلمة المرور...");
  try {
    const { data, error } = await client.auth.updateUser({ password });
    if (error) throw error;
    isRecoveryMode = false;
    form.reset();
    if (window.location.hash) {
      history.replaceState(null, "", window.location.pathname + window.location.search);
    }
    if (data?.user) {
      await loadAccount(data.user);
      message("dashboardMessage", "تم تحديث كلمة المرور بنجاح.");
    } else {
      toggleAuth("login");
      message("authMessage", "تم تحديث كلمة المرور بنجاح. يمكنك الآن تسجيل الدخول.");
    }
  } catch (err) {
    message("authMessage", friendlyError(err, "تعذر تحديث كلمة المرور."), true);
  } finally {
    setBusy(form, false);
  }
});

$("logoutBtn").addEventListener("click", async () => {
  await client.auth.signOut();
  currentUser = null;
  currentProfile = null;
  keptAppPhotos = [];
  keptProfilePhotos = [];
  isRecoveryMode = false;
  $("dashboard").classList.add("account-hidden");
  $("authPanel").classList.remove("account-hidden");
  toggleAuth("login");
  message("authMessage", "تم تسجيل الخروج.");
});

/* إرسال طلب انضمام جديد (أو إعادة تقديم بعد رفض) */
$("applicationForm").addEventListener("submit", async e => {
  e.preventDefault();
  const form = e.currentTarget;
  setBusy(form, true);
  message("dashboardMessage", "جارٍ رفع الصور وإرسال الطلب...");

  let uploadedPaths = [];
  let applicationSaved = false;

  try {
    const data = readForm(form);
    const files = Array.from(form.elements.photos.files || []);
    if (keptAppPhotos.length + files.length > 6) {
      throw userError("إجمالي الصور لا يمكن أن يتجاوز 6 صور.");
    }
    uploadedPaths = files.length ? await uploadPhotos(files, currentUser.id) : [];
    const photos = [...keptAppPhotos, ...uploadedPaths];

    const { error } = await client.from("technician_applications").insert({
      ...data,
      user_id: currentUser.id,
      photos,
      status: "pending"
    });
    if (error) throw error;

    applicationSaved = true;
    form.reset();
    form.classList.add("account-hidden");
    message("accountState", "تم استلام طلبك بنجاح وهو الآن قيد المراجعة.");
    message("dashboardMessage", "سيظهر ملفك في الدليل بعد موافقة الإدارة.");
  } catch (err) {
    if (!applicationSaved && uploadedPaths.length) {
      await client.storage.from(BUCKET).remove(uploadedPaths).catch(() => {});
    }
    message("dashboardMessage", friendlyError(err, "تعذر إرسال الطلب حاليًا."), true);
  } finally {
    setBusy(form, false);
  }
});

/* إرسال طلب تعديل لملف منشور كسجل جديد مستقل بحالة pending دون المساس بالملف المنشور */
$("profileForm").addEventListener("submit", async e => {
  e.preventDefault();
  const form = e.currentTarget;
  setBusy(form, true);
  message("dashboardMessage", "جارٍ إرسال طلب التعديل للمراجعة...");

  let uploadedPaths = [];
  let applicationSaved = false;

  try {
    const data = readForm(form);
    const files = Array.from(form.elements.photos.files || []);
    if (keptProfilePhotos.length + files.length > 6) {
      throw userError("إجمالي الصور لا يمكن أن يتجاوز 6 صور.");
    }
    uploadedPaths = files.length ? await uploadPhotos(files, currentUser.id) : [];
    const photos = [...keptProfilePhotos, ...uploadedPaths];

    const { error } = await client.from("technician_applications").insert({
      ...data,
      user_id: currentUser.id,
      photos,
      status: "pending"
    });
    if (error) throw error;

    applicationSaved = true;
    form.elements.photos.value = "";
    form.classList.add("account-hidden");
    message(
      "accountState",
      "تم استلام طلب التعديل بنجاح وهو قيد المراجعة. ستبقى بياناتك الحالية منشورة حتى تتم الموافقة على التعديلات الجديدة."
    );
    message("dashboardMessage", "تم إرسال التعديلات للمراجعة بنجاح.");
  } catch (err) {
    if (!applicationSaved && uploadedPaths.length) {
      await client.storage.from(BUCKET).remove(uploadedPaths).catch(() => {});
    }
    message("dashboardMessage", friendlyError(err, "تعذر إرسال طلب التعديل حاليًا."), true);
  } finally {
    setBusy(form, false);
  }
});

client.auth.onAuthStateChange((event, session) => {
  if (event === "PASSWORD_RECOVERY") {
    showRecoveryScreen();
  } else if (event === "SIGNED_IN" && session?.user && !isRecoveryMode && !currentUser) {
    loadAccount(session.user).catch(err => {
      message("authMessage", friendlyError(err, "تعذر تحميل بيانات الحساب."), true);
    });
  }
});

(async function init() {
  try {
    if (window.location.hash.includes("type=recovery")) {
      showRecoveryScreen();
      return;
    }
    const { data, error } = await client.auth.getSession();
    if (error) throw error;
    if (data.session && !isRecoveryMode) {
      await loadAccount(data.session.user);
    }
  } catch (err) {
    message("authMessage", friendlyError(err, "تعذر تهيئة الحساب، تحقق من الاتصال."), true);
  }
})();
