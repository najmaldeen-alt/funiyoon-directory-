(() => {
  "use strict";

  const queue = [];
  const recent = new WeakMap();
  let dialog;
  let textNode;
  let closeButton;
  let showing = false;
  let currentItem = null;

  function buildDialog() {
    if (dialog) return;
    dialog = document.createElement("dialog");
    dialog.id = "userNoticeDialog";
    dialog.className = "user-notice-dialog";
    dialog.setAttribute("aria-labelledby", "userNoticeTitle");
    dialog.innerHTML =
      '<div class="user-notice-card">' +
        '<div class="user-notice-mark" aria-hidden="true">!</div>' +
        '<h2 id="userNoticeTitle">تنبيه</h2>' +
        '<p id="userNoticeText" role="alert" aria-live="assertive"></p>' +
        '<button type="button" class="btn full" id="userNoticeClose">حسنًا، فهمت</button>' +
      '</div>';
    document.body.appendChild(dialog);
    textNode = dialog.querySelector("#userNoticeText");
    closeButton = dialog.querySelector("#userNoticeClose");
    closeButton.addEventListener("click", () => {
      const callback = currentItem?.onAcknowledge;
      if (callback) {
        Promise.resolve().then(callback).catch(error => {
          showUserNotice(error?.message || "تعذر حفظ تأكيد قراءة الإشعار.", true);
        });
      }
      dialog.close();
    });
    dialog.addEventListener("cancel", event => event.preventDefault());
    dialog.addEventListener("close", () => {
      showing = false;
      showNext();
    });
  }

  function showNext() {
    if (showing || !queue.length) return;
    buildDialog();
    const item = queue.shift();
    currentItem = item;
    textNode.textContent = item.text;
    dialog.classList.toggle("is-error", item.isError);
    dialog.querySelector("#userNoticeTitle").textContent = item.title || (item.isError ? "تنبيه مهم" : "تم");
    closeButton.textContent = item.buttonLabel || "حسنًا، فهمت";
    showing = true;
    if (!dialog.open) dialog.showModal();
    closeButton.focus();
  }

  function showUserNotice(message, isError = false, onAcknowledge = null, title = null, buttonLabel = null) {
    const text = String(message || "").trim();
    if (!text) return;
    const last = queue[queue.length - 1];
    if ((showing && textNode?.textContent === text) || last?.text === text) return;
    queue.push({ text, isError: Boolean(isError), onAcknowledge, title, buttonLabel });
    showNext();
  }

  window.showUserNotice = showUserNotice;

  function shouldAnnounce(text) {
    if (!text) return false;
    if (/^(جارٍ|جاري|لم يتم تحميل|سيتم التحقق|عدد الصور المعروضة)/.test(text)) return false;
    if (/^\s*[—-]+\s*$/.test(text)) return false;
    return true;
  }

  function inspectStatus(element) {
    if (!(element instanceof HTMLElement)) return;
    const text = (element.innerText || element.textContent || "").replace(/\s+/g, " ").trim();
    if (!shouldAnnounce(text) || recent.get(element) === text) return;
    recent.set(element, text);
    const isError = element.classList.contains("error") ||
      /تعذر|فشل|خطأ|غير صحيح|لا يمكن|مرفوض|لم نتمكن|يرجى المحاولة لاحقًا/.test(text);
    showUserNotice(text, isError);
  }

  function start() {
    const observer = new MutationObserver(records => {
      const changed = new Set();
      for (const record of records) {
        const target = record.target.nodeType === Node.TEXT_NODE ? record.target.parentElement : record.target;
        const status = target?.closest?.('[role="status"]');
        if (status) changed.add(status);
        if (target?.matches?.('[role="status"]')) changed.add(target);
        target?.querySelectorAll?.('[role="status"]').forEach(item => changed.add(item));
      }
      changed.forEach(inspectStatus);
    });
    observer.observe(document.body, { subtree: true, childList: true, characterData: true });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", start, { once: true });
  } else {
    start();
  }
})();
