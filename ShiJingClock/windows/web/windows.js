(function () {
  "use strict";
  Object.defineProperty(window, "ShiJingWindows", { value: true });
  try {
    var sharedKey = "jingshi.settings.v1";
    var legacy = !localStorage.getItem(sharedKey) && window.Android.desktopLegacyPreferences
      ? window.Android.desktopLegacyPreferences() : "";
    if (legacy) {
      var old = JSON.parse(legacy);
      if (typeof old.alwaysOnTop === "boolean" && localStorage.getItem("shijing.windows.alwaysOnTop") === null) {
        localStorage.setItem("shijing.windows.alwaysOnTop", String(old.alwaysOnTop));
      }
      delete old.alwaysOnTop;
      localStorage.setItem(sharedKey, JSON.stringify(old));
    }
  } catch (error) { /* First run can continue with default preferences. */ }
  var cameraActive = false;
  var pdfActive = false;
  var pdfLocation = new URL("./pdfjs/", location.href);
  var stopCamera = null;

  window.resolveDesktopWeatherPlace = function (id, lat, lon) {
    var query = new URLSearchParams({ latitude: String(lat), longitude: String(lon), localityLanguage: "zh" });
    var controller = new AbortController();
    var timeout = setTimeout(function () { controller.abort(); }, 6500);
    fetch("https://api.bigdatacloud.net/data/reverse-geocode-client?" + query.toString(),
      { signal: controller.signal, credentials: "omit", redirect: "error" })
      .then(function (response) {
        if (!response.ok) throw new Error("Location lookup failed");
        return response.json();
      })
      .then(function (data) {
        function label(value) { return typeof value === "string" ? value.trim().slice(0, 80) : ""; }
        var locality = label(data.locality);
        var city = label(data.city);
        var region = label(data.principalSubdivision);
        window.onWeatherPlace(id, locality || city || region, locality && city ? city : region);
      })
      .catch(function () { window.onWeatherPlace(id, "", ""); })
      .finally(function () { clearTimeout(timeout); });
  };

  window.onDesktopBrightness = function (percent) {
    var app = document.getElementById("app");
    if (!app || !Number.isFinite(percent)) { return; }
    app.style.filter = percent >= 100 ? "" : "brightness(" + Math.max(0.1, percent / 100) + ")";
  };

  window.onDesktopVisibility = function (visible) {
    if (!visible && stopCamera) { stopCamera(); }
    var bridge = window.Android;
    var toggle = document.getElementById("pcMonitoringSwitch");
    if (toggle && bridge.setPcMonitoring) { bridge.setPcMonitoring(visible && toggle.checked); }
    if (!visible && bridge.keepAwake) { bridge.keepAwake(false); }
  };

  function action(label, method) {
    var button = element("button", label);
    button.type = "button";
    button.className = "text-btn";
    button.addEventListener("click", method);
    return button;
  }

  function addActions(section, buttons) {
    var row = element("div");
    row.className = "row-actions";
    buttons.forEach(function (button) { row.appendChild(button); });
    section.appendChild(row);
  }

  function configureSections() {
    document.documentElement.classList.add("windows-desktop");
    var locationButton = document.getElementById("locBtn");
    if (locationButton) {
      var locationNote = element("p", "点击「使用当前位置」后，坐标会发送至 BigDataCloud 查询地名。也可手动搜索城市。");
      locationNote.className = "hint";
      locationButton.parentElement.insertAdjacentElement("afterend", locationNote);
    }
    var bridge = window.Android;
    var version = document.querySelector(".version");
    if (bridge.runtimeVersion) { version.textContent = "时静 Windows v" + bridge.runtimeVersion(); }

    var display = document.querySelector('[data-page="display"]');
    var brightness = document.getElementById("brightRange");
    brightness.setAttribute("aria-label", "窗口亮度");
    brightness.parentElement.querySelector(".field-top span").textContent = "窗口亮度";
    var automatic = display.querySelector('[data-setting="autoBrightness"]');
    automatic.parentElement.querySelector("small").textContent = "支持环境光传感器的电脑可自动调节窗口亮度";
    var orientation = document.getElementById("orientationSeg").closest(".section");
    orientation.querySelector(".section-title").textContent = "窗口方向";
    orientation.querySelector(".hint").textContent = "横向或纵向调整时静窗口。自动跟随窗口大小。";
    if (bridge.desktopAlwaysOnTop && bridge.setAlwaysOnTop) {
      var topStorageKey = "shijing.windows.alwaysOnTop";
      var top = action("窗口置顶", function () {
        var enabled = top.getAttribute("aria-pressed") !== "true";
        bridge.setAlwaysOnTop(enabled);
        try { localStorage.setItem(topStorageKey, String(enabled)); } catch (error) { /* Keep the current window preference. */ }
        top.setAttribute("aria-pressed", String(enabled));
        top.textContent = enabled ? "取消窗口置顶" : "窗口置顶";
      });
      var pinned = bridge.desktopAlwaysOnTop();
      try { pinned = pinned || localStorage.getItem(topStorageKey) === "true"; } catch (error) { /* Use the native default. */ }
      if (pinned) { bridge.setAlwaysOnTop(true); }
      top.setAttribute("aria-pressed", String(pinned));
      if (pinned) { top.textContent = "取消窗口置顶"; }
      addActions(orientation, [top, action("全屏（F11）", function () { chrome.webview.postMessage("fullscreen"); })]);
    }

    var performance = document.querySelector('[data-page="performance"]');
    performance.querySelector(".switch-copy b").textContent = "本机性能检测";
    document.getElementById("pcSetup").hidden = true;
    document.getElementById("pcLinkForm").hidden = true;
    window.ShiJingDesktopPerformance.mount(performance, bridge);

    var widgetTransparency = document.getElementById("courseWidgetTransparency");
    if (bridge.showDesktopCourseWidget) {
      var widget = widgetTransparency.closest("details");
      widget.querySelector("summary").textContent = "课表桌面小窗";
      addActions(widget, [action("打开置顶小窗", function () { bridge.showDesktopCourseWidget(); })]);
    }
    var alarm = document.querySelector('#taskReminder option[value="system_alarm"]');
    alarm.textContent = "时静闹钟";
    document.querySelector('[data-page="about"] .about-list div:first-child p').textContent =
      "点击时钟空白处显示设置，按 F11 切换全屏。关闭窗口会将时静收至系统托盘。";
  }

  document.addEventListener("DOMContentLoaded", configureSections, { once: true });
  window.addEventListener("pagehide", function () { window.onDesktopVisibility(false); });

  function element(tag, text, style) {
    var node = document.createElement(tag);
    if (text) { node.textContent = text; }
    if (style) { Object.assign(node.style, style); }
    return node;
  }

  function resizeCanvas(canvas, width, height, limit) {
    var scale = Math.min(1, limit / Math.max(width, height));
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
  }

  function jpeg(canvas) {
    var data = canvas.toDataURL("image/jpeg", 0.83);
    if (data.length > 1250000) { data = canvas.toDataURL("image/jpeg", 0.64); }
    if (!data.startsWith("data:image/jpeg;base64,") || data.length > 1250000) {
      throw new Error("生成的图片过大，无法上传。");
    }
    return data;
  }

  window.onDesktopCamera = function () {
    if (cameraActive) { return; }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      window.onScheduleImage(null, "无法打开摄像头，请通过「选图」添加照片。");
      return;
    }
    cameraActive = true;
    var dialog = element("dialog", "", {
      width: "min(660px, 90vw)", boxSizing: "border-box", borderRadius: "16px",
      border: "1px solid #4a6375", padding: "20px", background: "#172534", color: "#edf5f9"
    });
    dialog.setAttribute("aria-label", "相机拍照");
    var title = element("h2", "相机拍照", { margin: "0 0 10px" });
    var video = element("video", "", {
      width: "100%", maxHeight: "56vh", background: "#071018", borderRadius: "9px"
    });
    video.muted = true;
    video.autoplay = true;
    video.playsInline = true;
    var status = element("p", "正在等待摄像头权限。", { margin: "8px 0 12px" });
    status.setAttribute("aria-live", "polite");
    var buttons = element("div", "", { display: "flex", gap: "10px", justifyContent: "flex-end" });
    var close = element("button", "取消");
    close.className = "text-btn";
    var shoot = element("button", "拍照");
    shoot.className = "primary-btn";
    shoot.disabled = true;
    buttons.append(close, shoot);
    dialog.append(title, video, status, buttons);
    document.body.append(dialog);
    var stream;
    var finished = false;

    function finish(data, error) {
      if (finished) { return; }
      finished = true;
      if (stream) { stream.getTracks().forEach(function (track) { track.stop(); }); }
      video.srcObject = null;
      dialog.close();
      dialog.remove();
      cameraActive = false;
      stopCamera = null;
      window.onScheduleImage(data, error);
    }

    stopCamera = function () { finish(null, null); };
    close.addEventListener("click", function () { finish(null, null); });
    dialog.addEventListener("cancel", function (event) {
      event.preventDefault();
      finish(null, null);
    });
    video.addEventListener("loadeddata", function () {
      if (!finished && video.videoWidth && video.videoHeight) {
        status.textContent = "将内容放在取景框内。";
        shoot.disabled = false;
      }
    });
    shoot.addEventListener("click", function () {
      try {
        var canvas = document.createElement("canvas");
        resizeCanvas(canvas, video.videoWidth, video.videoHeight, 1600);
        canvas.getContext("2d", { alpha: false }).drawImage(video, 0, 0, canvas.width, canvas.height);
        finish(jpeg(canvas), null);
      } catch (error) {
        finish(null, "拍照失败，请重试或使用「选图」。");
      }
    });
    try {
      dialog.showModal();
    } catch (error) {
      finish(null, "无法打开相机预览，请通过「选图」添加照片。");
      return;
    }
    navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" } }, audio: false })
      .then(function (media) {
        if (finished) { media.getTracks().forEach(function (track) { track.stop(); }); return; }
        stream = media;
        video.srcObject = stream;
      }).catch(function (error) {
        if (finished) { return; }
        status.textContent = error && error.name === "NotAllowedError"
          ? "摄像头访问被拒绝。请检查 Windows 相机隐私权限，或关闭窗口后使用「选图」。"
          : "未能打开摄像头。请检查设备连接，或关闭窗口后使用「选图」。";
      });
  };

  window.onDesktopPdfPicker = function () {
    if (pdfActive) { return; }
    pdfActive = true;
    var picker = element("input", "", { display: "none" });
    picker.type = "file";
    picker.accept = ".pdf,application/pdf";
    document.body.append(picker);
    picker.addEventListener("cancel", function () {
      picker.remove();
      pdfActive = false;
      window.onCoursePdf(null, null);
    }, { once: true });
    picker.addEventListener("change", async function () {
      var file = picker.files ? picker.files[0] : null;
      picker.remove();
      if (!file) {
        pdfActive = false;
        window.onCoursePdf(null, null);
        return;
      }
      if (file.size > 32 * 1024 * 1024) {
        pdfActive = false;
        window.onCoursePdf(null, "PDF 超过 32 MB，请先缩小文件再导入。");
        return;
      }
      var task;
      try {
        window.onCoursePdfProgress("正在读取 PDF 课表…");
        var pdfjs = await import(new URL("build/pdf.min.mjs", pdfLocation).href);
        pdfjs.GlobalWorkerOptions.workerSrc = new URL("build/pdf.worker.min.mjs", pdfLocation).href;
        task = pdfjs.getDocument({
          data: new Uint8Array(await file.arrayBuffer()),
          cMapUrl: new URL("cmaps/", pdfLocation).href,
          cMapPacked: true,
          standardFontDataUrl: new URL("standard_fonts/", pdfLocation).href,
          wasmUrl: new URL("wasm/", pdfLocation).href,
          isEvalSupported: false,
          enableXfa: false,
          maxImageSize: 16000000
        });
        var pdf = await task.promise;
        if (pdf.numPages > 6) { throw new Error("PDF 超过 6 页，请先保留课表所在页面。"); }
        var images = [];
        var canvas = document.createElement("canvas");
        for (var i = 1; i <= pdf.numPages; i++) {
          window.onCoursePdfProgress("正在准备 PDF 第 " + i + " / " + pdf.numPages + " 页…");
          var page = await pdf.getPage(i);
          var original = page.getViewport({ scale: 1 });
          var viewport = page.getViewport({ scale: Math.min(2, 1600 / Math.max(original.width, original.height)) });
          canvas.width = Math.ceil(viewport.width);
          canvas.height = Math.ceil(viewport.height);
          var context = canvas.getContext("2d", { alpha: false });
          await page.render({ canvas: canvas, canvasContext: context, viewport: viewport }).promise;
          images.push(jpeg(canvas));
          page.cleanup();
        }
        if (!images.length) { throw new Error("PDF 中没有可读取的页面。"); }
        window.Android.parseCoursePdf(JSON.stringify(images));
      } catch (error) {
        var message = error && error.name === "PasswordException" ? "无法读取加密 PDF，请解密后导入。"
          : error && /^PDF |^生成的图片/.test(error.message) ? error.message
          : "无法读取 PDF 课表，请检查文件或改用 CSV 导入。";
        window.onCoursePdf(null, message);
      } finally {
        if (task) { task.destroy().catch(function () {}); }
        pdfActive = false;
      }
    }, { once: true });
    try {
      if (typeof picker.showPicker === "function") { picker.showPicker(); }
      else { picker.click(); }
    } catch (error) {
      picker.remove();
      pdfActive = false;
      window.onCoursePdf(null, "无法打开文件选择器。");
    }
  };
}());
