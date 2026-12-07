// بوابة الفنيين: تستخدم إعدادات إعادة التوجيه المعتمدة في Supabase Auth.
const SUPABASE_URL = "https://sgclvofeonulndanlpcg.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable_T7cUFsqXKav3L90kO5IAJQ_t8OSQZWG";
const BUCKET = "technician-photos";
const client = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
const $ = id => document.getElementById(id);
let currentUser = null;
let currentProfile = null;
let recoveryMode = new URLSearchParams(window.location.search).get('mode') === 'recovery' || window.location.hash.includes('type=recovery');
const AUTH_REDIRECT_URL = new URL("./technician.html", window.location.href).href;

function message(id, text, isError=false) {
  const el=$(id); if(!el) return;
  el.textContent=text;
  el.classList.toggle("error",isError);
}
function split(value) {
  return String(value||"").split(/[,،\n]/).map(x=>x.trim()).filter(Boolean);
}
function toggleAuth(mode) {
  $("signupForm").classList.toggle("account-hidden",mode!=="signup");
  $("loginForm").classList.toggle("account-hidden",mode!=="login");
  $("showSignup").classList.toggle("active",mode==="signup");
  $("showLogin").classList.toggle("active",mode==="login");
  message("authMessage","");
}
function setBusy(form,busy) {
  const button=form.querySelector('button[type="submit"]');
  if(button) button.disabled=busy;
}
function showDashboard(user) {
  currentUser=user;
  $("authPanel").classList.add("account-hidden");
  $("dashboard").classList.remove("account-hidden");
  $("accountEmail").textContent=user.email||"";
}
async function uploadPhotos(files,userId) {
  if(files.length>6) throw new Error("يمكنك إضافة 6 صور كحد أقصى.");
  const paths=[];
  for(const file of files) {
    if(!["image/jpeg","image/png","image/webp"].includes(file.type))
      throw new Error("الصور المقبولة JPG وPNG وWEBP فقط.");
    if(!file.size || file.size>5*1024*1024)
      throw new Error("حجم كل صورة يجب ألا يتجاوز 5 ميجابايت.");
  }
  try {
    for(const file of files) {
      const ext=file.type==="image/png"?"png":file.type==="image/webp"?"webp":"jpg";
      const path="technicians/"+userId+"/"+crypto.randomUUID()+"."+ext;
      const {error}=await client.storage.from(BUCKET).upload(path,file,{contentType:file.type,upsert:false});
      if(error) throw error;
      paths.push(path);
    }
    return paths;
  } catch(error) {
    if(paths.length) {
      const {error:cleanupError}=await client.storage.from(BUCKET).remove(paths);
      if(cleanupError) console.error("تعذر تنظيف الصور غير المكتملة:",cleanupError);
    }
    throw error;
  }
}

function escapeText(value) {
  return String(value??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
}

async function loadNotifications(userId) {
  const host=$("notifications");
  host.textContent="جارٍ تحميل الإشعارات...";
  const {data,error}=await client.from("technician_notifications")
    .select("id,title,message,created_at,read_at")
    .eq("user_id",userId).order("created_at",{ascending:false}).limit(20);
  if(error) {
    host.textContent="تعذر تحميل الإشعارات: "+error.message;
    return;
  }
  host.innerHTML="";
  if(!data?.length) {
    host.textContent="لا توجد إشعارات جديدة حاليًا.";
    return;
  }
  for(const item of data) {
    const card=document.createElement("article");
    card.className="account-notification"+(item.read_at?" is-read":"");
    const date=new Date(item.created_at).toLocaleString("ar-SA");
    card.innerHTML="<b>"+escapeText(item.title)+"</b><p>"+escapeText(item.message)+"</p><small>"+escapeText(date)+"</small>";
    if(!item.read_at) {
      const button=document.createElement("button");
      button.type="button"; button.className="btn light";
      button.textContent="تحديد كمقروء";
      button.addEventListener("click",async()=>{
        button.disabled=true;
        const {error:updateError}=await client.from("technician_notifications")
          .update({read_at:new Date().toISOString()}).eq("id",item.id);
        if(updateError) { button.disabled=false; message("dashboardMessage","تعذر تحديث الإشعار: "+updateError.message,true); }
        else { card.classList.add("is-read"); button.remove(); }
      });
      card.appendChild(button);
    }
    host.appendChild(card);
  }
}
function readForm(form) {
  const fd=new FormData(form);
  const data={
    name:String(fd.get("name")||"").trim(),
    phone:String(fd.get("phone")||"").trim(),
    city:String(fd.get("city")||"").trim(),
    areas:split(fd.get("areas")),
    categories:split(fd.get("categories")),
    description:String(fd.get("description")||"").trim()
  };
  if(!data.name||!data.phone||!data.city||!data.areas.length||!data.categories.length)
    throw new Error("يرجى إكمال الاسم والهاتف والمدينة والأحياء والتخصصات.");
  return data;
}
async function loadAccount(user) {
  showDashboard(user);
  message("accountState","جارٍ تحميل ملفك...");
  await loadNotifications(user.id);
  const [profileResult, appResult]=await Promise.all([
    client.from("technician_profiles").select("*").eq("user_id",user.id).maybeSingle(),
    client.from("technician_applications").select("id,status,created_at,name,phone,city,areas,categories,description,photos").eq("user_id",user.id).order("created_at",{ascending:false}).limit(1)
  ]);
  if(profileResult.error) throw profileResult.error;
  if(appResult.error) throw appResult.error;
  currentProfile=profileResult.data;
  const latest=(appResult.data||[])[0];
  if(currentProfile?.is_published) {
    const form=$("profileForm");
    for(const key of ["name","phone","city","description"]) form.elements[key].value=currentProfile[key]||"";
    form.elements.areas.value=(currentProfile.areas||[]).join("، ");
    form.elements.categories.value=(currentProfile.categories||[]).join("، ");
    $("profileForm").classList.remove("account-hidden");
    $("applicationForm").classList.add("account-hidden");
    const pendingEdit = latest?.status === "pending" &&
      new Date(latest.created_at).getTime() > new Date(currentProfile.updated_at || currentProfile.created_at).getTime();
    Array.from(form.elements).forEach(el => { el.disabled = pendingEdit; });
    message("accountState", pendingEdit
      ? "ملفك الحالي ما زال منشورًا. توجد تعديلات جديدة قيد مراجعة الإدارة، ولن تتغير بياناتك العامة حتى الموافقة عليها."
      : "ملفك المهني منشور. أي تعديل ترسله سيذهب للمراجعة أولًا، وتبقى النسخة الحالية ظاهرة للزوار حتى الموافقة.");
    return;
  }
  $("profileForm").classList.add("account-hidden");
  $("applicationForm").classList.remove("account-hidden");
  const source=currentProfile||latest;
  if(source) {
    const form=$("applicationForm");
    for(const key of ["name","phone","city","description"]) form.elements[key].value=source[key]||"";
    form.elements.areas.value=(source.areas||[]).join("، ");
    form.elements.categories.value=(source.categories||[]).join("، ");
  }
  if(latest && latest.status==="pending") {
    $("applicationForm").classList.add("account-hidden");
    message("accountState","طلبك قيد المراجعة. ستتمكن من إدارة ملفك بعد موافقة الإدارة.");
  } else if(latest && latest.status==="rejected") {
    message("accountState","لم تتم الموافقة على طلبك السابق. راجع بياناتك ثم أرسل طلبًا جديدًا.");
  } else if(currentProfile && !currentProfile.is_published) {
    message("accountState","ملفك غير منشور حاليًا. يمكنك تحديث بياناتك وإرسالها للمراجعة من جديد.");
  } else {
    message("accountState","أكمل بياناتك المهنية لإرسال طلب الانضمام.");
  }
}
$("showSignup").addEventListener("click",()=>toggleAuth("signup"));
$("showLogin").addEventListener("click",()=>toggleAuth("login"));

$("signupForm").addEventListener("submit",async e=>{
  e.preventDefault();
  const form=e.currentTarget; setBusy(form,true); message("authMessage","جارٍ إنشاء الحساب...");
  const email=$("signupEmail").value.trim();
  const password=$("signupPassword").value;
  if(password!==$("signupConfirm").value) {
    message("authMessage","كلمتا المرور غير متطابقتين.",true); setBusy(form,false); return;
  }
  try {
    const {data,error}=await client.auth.signUp({email,password,options:{emailRedirectTo:AUTH_REDIRECT_URL}});
    if(error) throw error;
    if(data.session && data.user) {
      await loadAccount(data.user);
    } else {
      toggleAuth("login");
      $("loginEmail").value=email;
      message("authMessage","تم إنشاء الحساب. تحقق من بريدك الإلكتروني واضغط رابط التأكيد، ثم سجّل الدخول لإكمال بياناتك.");
    }
  } catch(err) {
    const target=$("dashboard").classList.contains("account-hidden")?"authMessage":"dashboardMessage";
    message(target,"تعذر إنشاء الحساب: "+(err.message||"حدث خطأ."),true);
  }
  finally { setBusy(form,false); }
});
$("loginForm").addEventListener("submit",async e=>{
  e.preventDefault(); const form=e.currentTarget; setBusy(form,true);
  message("authMessage","جارٍ تسجيل الدخول...");
  try {
    const {data,error}=await client.auth.signInWithPassword({email:$("loginEmail").value.trim(),password:$("loginPassword").value});
    if(error) throw error;
    await loadAccount(data.user);
  } catch(err) {
    const target=$("dashboard").classList.contains("account-hidden")?"authMessage":"dashboardMessage";
    message(target,"تعذر تسجيل الدخول: "+(err.message||"تحقق من البريد وكلمة المرور."),true);
  }
  finally { setBusy(form,false); }
});
$("resetPassword").addEventListener("click",async()=>{
  const email=$("loginEmail").value.trim();
  if(!email) { message("authMessage","اكتب بريدك الإلكتروني أولًا لإرسال رابط إعادة التعيين.",true); return; }
  const {error}=await client.auth.resetPasswordForEmail(email,{redirectTo:AUTH_REDIRECT_URL});
  message("authMessage",error?"تعذر إرسال الرابط: "+error.message:"إذا كان البريد مسجلًا، فسيصلك رابط إعادة تعيين كلمة المرور.");
});
$("logoutBtn").addEventListener("click",async()=>{
  await client.auth.signOut(); currentUser=null; currentProfile=null;
  $("dashboard").classList.add("account-hidden"); $("authPanel").classList.remove("account-hidden");
  toggleAuth("login"); message("authMessage","تم تسجيل الخروج.");
});
$("applicationForm").addEventListener("submit",async e=>{
  e.preventDefault(); const form=e.currentTarget; setBusy(form,true);
  message("dashboardMessage","جارٍ رفع الصور وإرسال الطلب...");
  let uploadedPaths=[];
  let applicationSaved=false;
  try {
    const data=readForm(form);
    const files=Array.from(form.elements.photos.files||[]);
    const previousPhotos=currentProfile?.photos||[];
    if(previousPhotos.length+files.length>6) throw new Error("إجمالي الصور لا يمكن أن يتجاوز 6 صور.");
    uploadedPaths=await uploadPhotos(files,currentUser.id);
    const photos=[...previousPhotos,...uploadedPaths];
    const {error}=await client.from("technician_applications").insert({
      ...data,user_id:currentUser.id,photos,status:"pending"
    });
    if(error) throw error;
    applicationSaved=true;
    form.reset(); form.classList.add("account-hidden");
    message("accountState","تم استلام طلبك بنجاح وهو الآن قيد المراجعة.");
    message("dashboardMessage","سيظهر ملفك في الدليل بعد موافقة الإدارة.");
  } catch(err) {
    if(!applicationSaved && uploadedPaths.length) {
      const {error:cleanupError}=await client.storage.from(BUCKET).remove(uploadedPaths);
      if(cleanupError) console.error("تعذر تنظيف الصور بعد فشل إرسال الطلب:",cleanupError);
    }
    message("dashboardMessage","تعذر إرسال الطلب: "+(err.message||"حدث خطأ."),true);
  }
  finally { setBusy(form,false); }
});
$("profileForm").addEventListener("submit",async e=>{
  e.preventDefault(); const form=e.currentTarget; setBusy(form,true);
  message("dashboardMessage","جارٍ حفظ التعديلات...");
  try {
    const data=readForm(form);
    const files=Array.from(form.elements.photos.files||[]);
    const oldPhotos=currentProfile.photos||[];
    if(oldPhotos.length+files.length>6) throw new Error("إجمالي الصور لا يمكن أن يتجاوز 6 صور.");
    const newPhotos=files.length?await uploadPhotos(files,currentUser.id):[];
    const {error}=await client.from("technician_applications").insert({
      ...data,
      user_id:currentUser.id,
      photos:[...oldPhotos,...newPhotos],
      status:"pending"
    });
    if(error) {
      if(newPhotos.length) {
        const {error:cleanupError}=await client.storage.from(BUCKET).remove(newPhotos);
        if(cleanupError) console.error("تعذر تنظيف الصور بعد فشل إرسال التعديلات:",cleanupError);
      }
      throw error;
    }
    form.elements.photos.value="";
    Array.from(form.elements).forEach(el => { el.disabled = true; });
    message("accountState","تم إرسال تعديلاتك إلى الإدارة للمراجعة. سيظل ملفك السابق منشورًا كما هو حتى تتم الموافقة.");
    message("dashboardMessage","وصلت التعديلات بنجاح وهي الآن قيد المراجعة.");
  } catch(err) { message("dashboardMessage","تعذر حفظ التعديلات: "+(err.message||"حدث خطأ."),true); }
  finally { setBusy(form,false); }
});
/* معالجة رابط استعادة كلمة المرور من Supabase Auth */
client.auth.onAuthStateChange((event) => {
  if (event === "PASSWORD_RECOVERY") {
    recoveryMode = true;
    $("authPanel").classList.add("account-hidden");
    $("dashboard").classList.add("account-hidden");
    $("recoveryPanel").classList.remove("account-hidden");
    message("recoveryMessage","أدخل كلمة المرور الجديدة.");
  }
});

$("passwordRecoveryForm")?.addEventListener("submit", async event => {
  event.preventDefault();
  const form=event.currentTarget;
  setBusy(form,true);
  const password=$("newPassword").value;
  const confirmation=$("confirmNewPassword").value;
  if(password.length<8 || password!==confirmation) {
    message("recoveryMessage",password.length<8
      ?"كلمة المرور يجب ألا تقل عن 8 أحرف."
      :"كلمتا المرور غير متطابقتين.",true);
    setBusy(form,false);
    return;
  }
  try {
    const {error}=await client.auth.updateUser({password});
    if(error) throw error;
    await client.auth.signOut();
    $("recoveryPanel").classList.add("account-hidden");
    $("authPanel").classList.remove("account-hidden");
    toggleAuth("login");
    message("authMessage","تم تغيير كلمة المرور بنجاح. يمكنك تسجيل الدخول الآن.");
    window.history.replaceState({},document.title,window.location.pathname);
  } catch(err) {
    message("recoveryMessage","تعذر تغيير كلمة المرور: "+(err.message||"حدث خطأ."),true);
  } finally {
    setBusy(form,false);
  }
});

(async function init(){
  try {
    const {data,error}=await client.auth.getSession();
    if(error) throw error;
    if(data.session && !recoveryMode) await loadAccount(data.session.user);
  } catch(err) { message("authMessage","تعذر تهيئة الحساب: "+(err.message||"تحقق من الاتصال."),true); }
})();
