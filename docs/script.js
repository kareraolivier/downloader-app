(() => {
  const REPO = "kareraolivier/downloader-app";
  // Fixed names uploaded by scripts/upload-stable-assets.mjs on every release:
  // the browser downloads the file straight away, with no GitHub page.
  const DIRECT_BASE = "https://github.com/" + REPO + "/releases/latest/download/";
  const FILES = {
    win: "VideoVault-windows-setup.exe",
    winMsi: "VideoVault-windows.msi",
    macArm: "VideoVault-mac-apple-silicon.dmg",
    macIntel: "VideoVault-mac-intel.dmg",
    appimage: "VideoVault-linux.AppImage",
    deb: "VideoVault-linux.deb",
    rpm: "VideoVault-linux.rpm",
  };
  const root = document.documentElement;
  root.classList.add("js");
  const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;

  /* ---------- Which computer is this? ---------- */
  const ua = navigator.userAgent;
  const isTouchMac = /Macintosh/.test(ua) && navigator.maxTouchPoints > 1;
  let os = "windows";
  if (/Android|iPhone|iPad|iPod/.test(ua) || isTouchMac) os = "mobile";
  else if (/Mac/.test(ua)) os = "mac";
  else if (/Linux|X11|CrOS/.test(ua)) os = "linux";

  let macArch = "arm";
  if (os === "mac") {
    try {
      const gl = document.createElement("canvas").getContext("webgl");
      const info = gl && gl.getExtension("WEBGL_debug_renderer_info");
      const renderer = info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : "";
      if (/Intel|AMD|Radeon/i.test(renderer)) macArch = "intel";
    } catch {
      /* keep the default */
    }
  }

  const assets = {};
  let version = "";

  const formatSize = (bytes) => {
    const mb = bytes / 1048576;
    return mb >= 1024 ? (mb / 1024).toFixed(1) + " GB" : Math.round(mb) + " MB";
  };

  function renderGet() {
    const label = document.getElementById("get-label");
    const btn = document.getElementById("get-btn");
    const note = document.getElementById("get-note");
    const alt = document.getElementById("get-alt");
    const v = version ? "Version " + version : "";
    const withSize = (key) =>
      [v, assets[key] ? formatSize(assets[key].size) : ""].filter(Boolean).join(", ");
    const link = (key) => DIRECT_BASE + FILES[key];

    if (os === "windows") {
      label.textContent = "Download for Windows";
      btn.href = link("win");
      note.textContent = ["Windows 10 and 11", withSize("win")].filter(Boolean).join(". ") + ".";
    } else if (os === "mac") {
      const key = macArch === "intel" ? "macIntel" : "macArm";
      const other = macArch === "intel" ? "macArm" : "macIntel";
      label.textContent = "Download for Mac";
      btn.href = link(key);
      note.textContent =
        [macArch === "intel" ? "For Intel Macs" : "For Apple silicon (M1 and newer)", withSize(key)]
          .filter(Boolean)
          .join(". ") + ".";
      alt.innerHTML = "";
      const a = document.createElement("a");
      a.href = link(other);
      a.textContent =
        macArch === "intel"
          ? "Have an Apple silicon Mac? Get that version"
          : "Have an Intel Mac? Get that version";
      alt.appendChild(a);
    } else if (os === "linux") {
      label.textContent = "Download for Linux";
      btn.href = link("appimage");
      note.textContent =
        ["AppImage, runs on any distribution", withSize("appimage")].filter(Boolean).join(". ") +
        ".";
      alt.innerHTML = '<a href="#download">Prefer .deb or .rpm?</a>';
    } else {
      label.textContent = "See the download options";
      btn.href = "#download";
      note.textContent =
        "VideoVault is a computer app. Open this page on your Windows, Mac or Linux computer to install it.";
      alt.innerHTML = "";
    }
  }

  function renderList() {
    const yours = os === "mac" ? "mac-" + macArch : os;
    document
      .querySelectorAll(".dl")
      .forEach((row) => row.classList.toggle("is-yours", row.dataset.os === yours));
    document.querySelectorAll("[data-size]").forEach((el) => {
      const asset = assets[el.dataset.size];
      el.textContent = asset ? formatSize(asset.size) : "";
    });
  }

  renderGet();
  renderList();

  if (os === "mac" && navigator.userAgentData && navigator.userAgentData.getHighEntropyValues) {
    navigator.userAgentData
      .getHighEntropyValues(["architecture"])
      .then((v) => {
        if (v.architecture === "x86") macArch = "intel";
        else if (v.architecture === "arm") macArch = "arm";
        renderGet();
        renderList();
      })
      .catch(() => {});
  }

  /* ---------- Latest release from GitHub ---------- */
  fetch("https://api.github.com/repos/" + REPO + "/releases/latest", {
    headers: { Accept: "application/vnd.github+json" },
  })
    .then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
    .then((release) => {
      version = String(release.tag_name || "").replace(/^v/, "");
      (release.assets || []).forEach((a) => {
        for (const key in FILES) {
          if (a.name === FILES[key]) assets[key] = { size: a.size };
        }
      });
      renderGet();
      renderList();
      const line = document.getElementById("release-line");
      if (version && release.published_at) {
        const date = new Date(release.published_at).toLocaleDateString("en-GB", {
          day: "numeric",
          month: "long",
          year: "numeric",
        });
        line.textContent = "Version " + version + ", released " + date + ".";
      }
    })
    .catch(() => {
      /* version and sizes are optional; the links work without them */
    });

  /* ---------- Install tabs ---------- */
  const tabs = Array.from(document.querySelectorAll(".tab"));
  function selectTab(tab, focus) {
    tabs.forEach((t) => {
      const on = t === tab;
      t.setAttribute("aria-selected", String(on));
      t.tabIndex = on ? 0 : -1;
      document.getElementById(t.getAttribute("aria-controls")).hidden = !on;
    });
    if (focus) tab.focus();
  }
  tabs.forEach((tab, i) => {
    tab.addEventListener("click", () => selectTab(tab, false));
    tab.addEventListener("keydown", (e) => {
      let next = null;
      if (e.key === "ArrowRight") next = tabs[(i + 1) % tabs.length];
      if (e.key === "ArrowLeft") next = tabs[(i - 1 + tabs.length) % tabs.length];
      if (e.key === "Home") next = tabs[0];
      if (e.key === "End") next = tabs[tabs.length - 1];
      if (next) {
        e.preventDefault();
        selectTab(next, true);
      }
    });
  });
  const startTab = document.getElementById(
    "tab-" + (os === "mac" || os === "linux" ? os : "windows"),
  );
  selectTab(startTab, false);

  /* ---------- Copy buttons ---------- */
  document.querySelectorAll(".copy").forEach((btn) => {
    btn.addEventListener("click", () => {
      const text = btn.parentElement.querySelector("code").textContent;
      const done = () => {
        btn.textContent = "Copied";
        setTimeout(() => {
          btn.textContent = "Copy";
        }, 1600);
      };
      if (navigator.clipboard) navigator.clipboard.writeText(text).then(done, () => {});
    });
  });

  /* ---------- App preview ---------- */
  const demo = document.getElementById("demo");
  const urlEl = document.getElementById("demo-url");
  const go = document.getElementById("demo-go");
  const prog = document.getElementById("demo-prog");
  const fill = document.getElementById("demo-fill");
  const status = document.getElementById("demo-status");
  const radios = Array.from(demo.querySelectorAll('input[name="fmt"]'));
  let timer = null;

  const chosen = () => radios.find((r) => r.checked);
  const sizeText = (mb) => (mb >= 1024 ? (mb / 1024).toFixed(1) + " GB" : mb + " MB");

  function resetDemo() {
    clearInterval(timer);
    const r = chosen();
    go.textContent = "Download " + r.dataset.name + " (" + sizeText(+r.dataset.mb) + ")";
    prog.hidden = true;
    go.hidden = false;
  }
  radios.forEach((r) => r.addEventListener("change", resetDemo));

  go.addEventListener("click", () => {
    const r = chosen();
    const total = +r.dataset.mb;
    go.hidden = true;
    prog.hidden = false;
    const strong = status.querySelector("strong");
    const span = status.querySelector("span");
    const finish = () => {
      clearInterval(timer);
      fill.style.width = "100%";
      strong.textContent = "Saved to Downloads";
      span.textContent = "Lake Kivu sunrise." + (r.dataset.name === "MP3 audio" ? "mp3" : "mp4");
    };
    if (reduceMotion) {
      finish();
      return;
    }
    let pct = 0;
    strong.textContent = "Downloading " + r.dataset.name;
    timer = setInterval(() => {
      pct = Math.min(100, pct + 2 + Math.random() * 4);
      fill.style.width = pct + "%";
      span.textContent = Math.round(pct) + "% of " + sizeText(total);
      if (pct >= 100) finish();
    }, 60);
  });

  if (!reduceMotion) {
    const full = urlEl.textContent;
    demo.classList.add("waiting", "typing");
    urlEl.textContent = "";
    let i = 0;
    const type = () => {
      i += 1;
      urlEl.textContent = full.slice(0, i);
      if (i < full.length) setTimeout(type, 22);
      else
        setTimeout(() => {
          demo.classList.remove("typing", "waiting");
        }, 350);
    };
    setTimeout(type, 500);
  }
})();
