(function () {
  var s = document.currentScript, slug = s.getAttribute("data-business"), base = new URL(s.src).origin;
  if (!slug) return;
  var f = document.createElement("iframe"), b = document.createElement("button"), open = false;
  f.src = base + "/chat/" + encodeURIComponent(slug); f.title = "Chat with us"; f.loading = "lazy";
  f.style.cssText = "display:none;position:fixed;right:16px;bottom:84px;width:min(380px,calc(100vw - 32px));height:min(560px,calc(100vh - 110px));border:0;border-radius:14px;box-shadow:0 12px 40px rgba(10,59,66,.28);z-index:2147483000;background:#fff";
  b.type = "button"; b.textContent = "Chat with us"; b.setAttribute("aria-expanded", "false");
  b.style.cssText = "position:fixed;right:16px;bottom:20px;padding:14px 20px;border:0;border-radius:999px;background:#0B5A63;color:#fff;font:600 16px system-ui,sans-serif;cursor:pointer;z-index:2147483000";
  b.onclick = function () { open = !open; f.style.display = open ? "block" : "none"; b.textContent = open ? "Close chat" : "Chat with us"; b.setAttribute("aria-expanded", String(open)); };
  document.body.appendChild(f); document.body.appendChild(b);
})();
