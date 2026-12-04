// "Install app" button for the Morning Blasters PWA. Self-contained: builds its own button, dialog and CSS.
//  - Android / desktop Chrome & Edge: one tap opens the browser's native install prompt.
//  - iPhone / iPad (Safari has no install prompt): the button opens a short "Add to Home Screen" guide.
//  - Hidden when the app is already installed / running as an installed app.
(() => {
  const standalone = () =>
    matchMedia("(display-mode: standalone)").matches || matchMedia("(display-mode: fullscreen)").matches || navigator.standalone === true;
  if (standalone()) return;

  const ua = navigator.userAgent;
  const isIOS = /iphone|ipad|ipod/i.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

  let deferred = null;          // the browser's saved install prompt
  let btn = null, dlg = null;

  const css = `
  .install-pill{display:inline-flex;align-items:center;gap:6px;font:inherit;font-size:.9rem;font-weight:700;color:#fff;cursor:pointer;
    background:rgba(255,255,255,.16);border:1px solid rgba(255,255,255,.4);border-radius:999px;padding:7px 14px;white-space:nowrap}
  .install-pill:hover{background:rgba(255,255,255,.26)}
  .install-pill[hidden]{display:none}
  #install-help ol{text-align:left;margin:10px 0 14px;padding-left:22px;line-height:1.6}
  #install-help h3{margin:0 0 4px}`;

  function mount() {
    if (btn) return btn;
    const style = document.createElement("style"); style.textContent = css; document.head.appendChild(style);
    btn = document.createElement("button");
    btn.type = "button"; btn.className = "install-pill"; btn.hidden = true;
    btn.setAttribute("aria-label", "Install the Morning Blasters app");
    btn.textContent = "📲 Install App";
    (document.querySelector(".month-wrap") || document.querySelector(".header-inner") || document.body).appendChild(btn);
    btn.addEventListener("click", onClick);
    return btn;
  }

  function help() {
    if (!dlg) {
      dlg = document.createElement("dialog"); dlg.id = "install-help";
      document.body.appendChild(dlg);
    }
    dlg.innerHTML = isIOS
      ? `<h3>Install on iPhone / iPad</h3><ol>
           <li>Open this page in <b>Safari</b>.</li>
           <li>Tap the <b>Share</b> button (square with an arrow).</li>
           <li>Scroll down and tap <b>Add to Home Screen</b>.</li>
           <li>Tap <b>Add</b>. The Morning Blasters icon appears on your home screen.</li></ol>
         <button class="btn" id="install-close" type="button">Got it</button>`
      : `<h3>Install the app</h3><ol>
           <li>Open the browser menu (<b>⋮</b> or the install icon in the address bar).</li>
           <li>Choose <b>Install app</b> or <b>Add to Home screen</b>.</li></ol>
         <button class="btn" id="install-close" type="button">Got it</button>`;
    dlg.querySelector("#install-close").onclick = () => dlg.close();
    dlg.showModal();
  }

  async function onClick() {
    if (!deferred) return help();                       // iOS, or the prompt was already used
    deferred.prompt();
    const choice = await deferred.userChoice.catch(() => ({}));
    deferred = null;                                    // a saved prompt can only be used once
    if (choice.outcome === "accepted") btn.hidden = true;
  }

  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();                                  // keep the event so OUR button can trigger it
    deferred = e; mount().hidden = false;
  });
  window.addEventListener("appinstalled", () => { deferred = null; if (btn) btn.hidden = true; });
  matchMedia("(display-mode: standalone)").addEventListener?.("change", (e) => { if (e.matches && btn) btn.hidden = true; });

  if (isIOS) mount().hidden = false;                     // iOS never fires beforeinstallprompt
})();
