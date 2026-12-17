(function () {
  "use strict";

  var preferences = window.ShiJingSettings;
  var DEFAULTS = preferences.defaults;
  var PRESETS = preferences.presets;

  var SWATCHES = [
    "#F6F1E4", "#FFFFFF", "#FFD79A", "#A9F5D7",
    "#A9D8FF", "#FFB3C7", "#CBB8FF", "#D6FF7A"
  ];

  var store = preferences.open(toast);
  var settings = store.settings;
  var persistNow = store.save;
  var persistSoon = store.scheduleSave;
  var imageData = preferences.loadImage();
  var dial, weather;
  var panelOpen = false;
  var activeTab = "look";
  var chromeVisible = true;
  var chromeTimer = null;
  var toastTimer = null;
  var clockTimer = null;
  var foreground = true;
  var active = false;
  var lastDateKey = "";
  var lastHour = -1;
  var lastMinute = -1;
  var lastFlipKey = "";
  var flipCards = [];
  var editingTaskId = null;
  var aiRequest = 0;
  var reviewedDraftButton = null;
  var confirmAction = null;
  var deleteArmTimer = null;
  var $ = function (selector) {
    return document.querySelector(selector);
  };

  var els = {};
  var refreshDesktopClock = function () {};

  function pad2(n) {
    return n < 10 ? "0" + n : String(n);
  }

  function clamp(n, min, max) {
    return Math.min(max, Math.max(min, n));
  }

  function cacheElements() {
    [
      "bgLayer", "bgTint", "clockStage", "weekday", "dateText", "lunarRow",
      "lunarText", "festivalChip", "yearGz", "weatherBlock", "weatherIcon",
      "weatherTemp", "weatherDesc", "weatherCity", "weatherRange", "timeText",
      "secondsWrap", "secondsText", "secondArc", "ampm", "greeting", "todoPanel", "todoCount",
      "todoList", "todoEmpty", "todoAddBtn", "footerHint", "settingsBtn", "scrim",
      "panel", "closeBtn", "panelBody", "bgGrid", "bgFile", "overlayRange",
      "overlayVal", "removeBgBtn", "colorSwatches", "hueRange", "hueVal",
      "satRange", "satVal", "lightRange", "lightVal", "hexInput", "colorPreview",
      "scaleRange", "scaleVal", "formatSeg", "cityName", "citySub", "locBtn",
      "citySearch", "citySearchBtn", "cityResults", "brightRange", "brightVal",
      "flipClock", "fontSeg", "styleSeg", "orientationSeg", "shijiClock", "shijiSvg",
      "shijiSecondSwatches", "shijiMinuteSwatches", "shijiAccentSwatches",
      "shijiStyleSeg", "shijiSizeRange", "shijiSizeVal",
      "addTaskBtn", "scheduleList", "scheduleSub", "scheduleEmpty", "clearDoneBtn",
      "resetLookBtn", "exitBtn", "modalBackdrop", "taskModal", "taskModalTitle",
      "taskClose", "taskTitle", "taskDate", "taskTime", "taskDelete", "taskCancel",
      "taskReminder", "taskStatus", "aiSentence", "aiParse", "aiStatus",
      "todoAiBtn", "aiOpen", "aiChat", "aiChatClose", "aiChatStatus", "aiChatConfig",
      "aiMessages", "aiPhoto", "aiGallery", "aiStudyPlan", "aiAttachment", "aiPreview", "aiRemoveImage", "aiShare",
      "aiConfigPanel", "aiConfigForm", "aiConfigState", "aiEndpoint", "aiModel", "aiKey", "aiConfigClear", "aiConfigSave",
      "taskSave", "confirmModal", "confirmTitle", "confirmText", "confirmCancel",
      "confirmOk", "toast"
    ].forEach(function (id) {
      els[id] = document.getElementById(id);
    });
  }

  function init() {
    cacheElements();
    dial = window.createShiJingDial(els, store, toast);
    weather = window.createShiJingWeather(els, store, toast);
    renderPresets();
    renderSwatches();
    bindEvents();
    bindScheduleAi();
    window.ShiJingCourses.init(showConfirm);
    window.ShiJingPerformance.init(function () { openPanel("performance"); }, toast);
    window.ShiJingPomodoro.init(function () { openPanel("pomodoro"); }, toast);
    document.getElementById("courseShortcut").addEventListener("click", function () { openPanel("courses"); });
    if (window.mountDesktopClock) {
      refreshDesktopClock = window.mountDesktopClock(settings, function (target) {
        if (document.body.classList.contains("modal-open") || document.querySelector("dialog[open]")) {
          toast("请先完成当前操作");
          return;
        }
        if (target === "ai") { els.aiOpen.click(); }
        else if (target === "add") {
          openTaskModal(null);
          els.taskModalTitle.textContent = "新建待办";
          els.taskDate.value = els.taskTime.value = "";
        } else if (["display", "schedule", "courses", "performance", "pomodoro"].indexOf(target) >= 0) {
          openPanel(target);
        }
      });
    }
    applyAll();
    renderSchedule();
    syncActivity();
    showChrome(4600);
    syncColorControls(settings.timeColor);
  }

  /* ---------- apply settings ---------- */

  function applyAll() {
    applyBackground();
    setTimeColor(settings.timeColor, false);
    document.documentElement.style.setProperty("--overlay", String(settings.overlay / 100));
    document.documentElement.style.setProperty("--clock-scale", String(settings.clockScale / 100));
    els.overlayRange.value = String(settings.overlay);
    els.overlayVal.textContent = settings.overlay + "%";
    els.scaleRange.value = String(settings.clockScale);
    els.scaleVal.textContent = settings.clockScale + "%";
    els.brightRange.value = String(settings.brightness);
    els.brightVal.textContent = settings.autoBrightness ? "自动" : settings.brightness + "%";
    els.ampm.classList.toggle("hidden", settings.use24h);
    syncSeconds();
    els.lunarRow.classList.toggle("hidden", !settings.showLunar);
    weather.sync();
    els.todoPanel.classList.toggle("off", !settings.showTodos);
    els.clockStage.classList.toggle("no-todos", !settings.showTodos);
    syncSwitches();
    window.ShiJingPerformance.setEnabled(settings.pcMonitoring);
    syncFormat();
    applyClockStyle();
    applyTimeFont();
    dial.apply();
    applyMinimalMode();
    applyOrientation();
    applyBrightness();
    updateBurnIn();
  }

  function syncSeconds() {
    refreshDesktopClock();
    els.secondsWrap.classList.toggle("hidden", !settings.showSeconds);
    els.secondsWrap.parentElement.parentElement.classList.toggle("no-seconds", !settings.showSeconds);
    if (active) {
      clearTimeout(clockTimer);
      tick(true);
      scheduleTick();
    }
    dial.syncOptions();
  }

  function syncSwitches() {
    document.querySelectorAll("[data-setting]").forEach(function (input) {
      var key = input.getAttribute("data-setting");
      if (key in settings) {
        input.checked = !!settings[key];
      }
    });
  }

  function syncFormat() {
    refreshDesktopClock();
    els.formatSeg.querySelectorAll("button").forEach(function (btn) {
      btn.classList.toggle("active", (btn.getAttribute("data-format") === "24") === settings.use24h);
    });
  }

  function applyClockStyle() {
    var style = settings.clockStyle;
    document.body.classList.toggle("clock-flip", style === "flip");
    document.body.classList.toggle("clock-outline", style === "outline");
    els.flipClock.classList.toggle("hidden", style !== "flip");
    if (style === "flip") {
      buildFlipClock();
    }
    syncStyleSeg();
  }

  function syncStyleSeg() {
    els.styleSeg.querySelectorAll("button").forEach(function (button) {
      button.classList.toggle("active", button.getAttribute("data-style") === settings.clockStyle);
    });
  }

  function applyTimeFont() {
    var fonts = {
      outfit: { family: '"Outfit", "Roboto", "Noto Sans SC", sans-serif', weight: "250", scale: "1" },
      mono: { family: '"Roboto Mono", "Droid Sans Mono", "Courier New", monospace', weight: "400", scale: "0.8" },
      serif: { family: '"Noto Serif", "Noto Serif CJK SC", "Songti SC", Georgia, serif', weight: "300", scale: "1" }
    };
    var font = fonts[settings.timeFont] || fonts.outfit;
    document.documentElement.style.setProperty("--clock-font", font.family);
    document.documentElement.style.setProperty("--clock-weight", font.weight);
    document.documentElement.style.setProperty("--font-scale", font.scale);
    els.fontSeg.querySelectorAll("button").forEach(function (button) {
      button.classList.toggle("active", button.getAttribute("data-font") === settings.timeFont);
    });
  }

  function applyMinimalMode() {
    document.body.classList.toggle("minimal-mode", !!settings.minimalMode);
  }

  function syncOrientation() {
    els.orientationSeg.querySelectorAll("button").forEach(function (button) {
      button.classList.toggle("active", button.getAttribute("data-orient") === settings.orientation);
    });
  }

  function applyOrientation() {
    syncOrientation();
    if (window.Android && window.Android.setScreenOrientation) {
      try {
        window.Android.setScreenOrientation(settings.orientation);
      } catch (e) { /* noop */ }
    }
  }

  function buildFlipClock() {
    if (flipCards.length) {
      return;
    }
    els.flipClock.innerHTML = "";
    flipCards = [];
    for (var i = 0; i < 4; i++) {
      var card = document.createElement("div");
      card.className = "flip-card";
      var faces = ["top", "bottom", "fall", "unfold", "hold"].map(function (face) {
        var leaf = document.createElement("div");
        leaf.className = "flip-face flip-" + face;
        var digit = document.createElement("span");
        digit.className = "flip-digit";
        digit.textContent = "0";
        leaf.appendChild(digit);
        card.appendChild(leaf);
        return digit;
      });
      els.flipClock.appendChild(card);
      flipCards.push({card: card, faces: faces, value: "0"});
      if (i === 1) {
        var colon = document.createElement("span");
        colon.className = "flip-colon";
        colon.textContent = ":";
        els.flipClock.appendChild(colon);
      }
    }
  }

  function updateFlipTime(hour, minute, animate) {
    buildFlipClock();
    var text = pad2(hour) + pad2(minute);
    var reduced = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    flipCards.forEach(function (entry, index) {
      var next = text.charAt(index);
      if (entry.value === next) { return; }
      var previous = entry.value;
      entry.value = next;
      entry.card.classList.remove("flipping");
      entry.faces[0].textContent = next;
      entry.faces[1].textContent = next;
      entry.faces[2].textContent = previous;
      entry.faces[3].textContent = next;
      entry.faces[4].textContent = previous;
      if (animate && !reduced) {
        void entry.card.offsetWidth;
        entry.card.classList.add("flipping");
      }
    });
  }

  function applyBackground() {
    var bg = settings.background || {};
    els.bgLayer.dataset.preset = bg.type === "image" && imageData ? "custom" : bg.preset || "night";
    if (bg.type === "image" && imageData) {
      els.bgLayer.style.backgroundImage = 'url("' + imageData + '")';
      els.bgLayer.classList.add("has-image");
    } else {
      var preset = PRESETS[bg.preset] || PRESETS.night;
      els.bgLayer.style.backgroundImage = preset.css;
      els.bgLayer.classList.remove("has-image");
    }
    els.removeBgBtn.disabled = !(bg.type === "image" && imageData);
  }

  function applyBrightness() {
    els.brightRange.disabled = settings.autoBrightness;
    els.brightVal.textContent = settings.autoBrightness ? "自动" : settings.brightness + "%";
    if (window.Android && window.Android.setBrightness) {
      try {
        window.Android.setBrightness(settings.brightness, settings.autoBrightness);
      } catch (e) { /* noop */ }
    } else {
      document.getElementById("app").style.filter = settings.brightness < 100
        ? "brightness(" + (0.55 + settings.brightness / 220) + ")"
        : "";
    }
  }

  function setTimeColor(hex, syncControls) {
    settings.timeColor = hex;
    document.documentElement.style.setProperty("--time-color", hex);
    els.colorPreview.style.background = hex;
    els.hexInput.value = hex.toUpperCase();
    if (syncControls !== false) {
      syncColorControls(hex);
      persistSoon();
    }
    renderSwatches();
  }

  function renderPresets() {
    els.bgGrid.innerHTML = "";
    Object.keys(PRESETS).forEach(function (key) {
      var preset = PRESETS[key];
      var button = document.createElement("button");
      button.type = "button";
      button.className = "bg-tile";
      button.style.backgroundImage = preset.css;
      button.setAttribute("data-preset", key);
      button.setAttribute("aria-label", preset.name + "背景");
      if (settings.background.type === "preset" && settings.background.preset === key) {
        button.classList.add("active");
      }
      var label = document.createElement("span");
      label.textContent = preset.name;
      button.appendChild(label);
      button.addEventListener("click", function () {
        settings.background = { type: "preset", preset: key };
        applyBackground();
        renderPresets();
        persistNow();
      });
      els.bgGrid.appendChild(button);
    });
  }

  function renderSwatches() {
    els.colorSwatches.innerHTML = "";
    SWATCHES.forEach(function (color) {
      var button = document.createElement("button");
      button.type = "button";
      button.className = "swatch";
      button.style.background = color;
      button.title = color;
      button.setAttribute("aria-label", "时间颜色 " + color);
      if (color.toLowerCase() === settings.timeColor.toLowerCase()) {
        button.classList.add("active");
      }
      button.addEventListener("click", function () {
        setTimeColor(color, true);
        persistNow();
      });
      els.colorSwatches.appendChild(button);
    });
  }

  /* ---------- color controls ---------- */

  function hexToRgb(hex) {
    var h = String(hex).replace("#", "");
    if (h.length === 3) {
      h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    }
    if (!/^[0-9a-fA-F]{6}$/.test(h)) {
      return null;
    }
    return {
      r: parseInt(h.slice(0, 2), 16),
      g: parseInt(h.slice(2, 4), 16),
      b: parseInt(h.slice(4, 6), 16)
    };
  }

  function rgbToHsl(r, g, b) {
    r /= 255;
    g /= 255;
    b /= 255;
    var max = Math.max(r, g, b);
    var min = Math.min(r, g, b);
    var h = 0;
    var s = 0;
    var l = (max + min) / 2;
    if (max !== min) {
      var d = max - min;
      s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
      if (max === r) {
        h = (g - b) / d + (g < b ? 6 : 0);
      } else if (max === g) {
        h = (b - r) / d + 2;
      } else {
        h = (r - g) / d + 4;
      }
      h *= 60;
    }
    return { h: Math.round(h), s: Math.round(s * 100), l: Math.round(l * 100) };
  }

  function hslToHex(h, s, l) {
    h = ((Number(h) % 360) + 360) % 360;
    s = clamp(Number(s), 0, 100) / 100;
    l = clamp(Number(l), 0, 100) / 100;
    var c = (1 - Math.abs(2 * l - 1)) * s;
    var x = c * (1 - Math.abs((h / 60) % 2 - 1));
    var m = l - c / 2;
    var r = 0;
    var g = 0;
    var b = 0;
    if (h < 60) {
      r = c; g = x; b = 0;
    } else if (h < 120) {
      r = x; g = c; b = 0;
    } else if (h < 180) {
      r = 0; g = c; b = x;
    } else if (h < 240) {
      r = 0; g = x; b = c;
    } else if (h < 300) {
      r = x; g = 0; b = c;
    } else {
      r = c; g = 0; b = x;
    }
    function channel(v) {
      var hex = Math.round((v + m) * 255).toString(16);
      return hex.length < 2 ? "0" + hex : hex;
    }
    return "#" + channel(r) + channel(g) + channel(b);
  }

  function syncColorControls(hex) {
    var rgb = hexToRgb(hex);
    if (!rgb) {
      return;
    }
    var hsl = rgbToHsl(rgb.r, rgb.g, rgb.b);
    els.hueRange.value = String(hsl.h);
    els.satRange.value = String(Math.min(70, hsl.s));
    els.lightRange.value = String(Math.max(45, hsl.l));
    els.hueVal.textContent = hsl.h + "°";
    els.satVal.textContent = Math.min(70, hsl.s) + "%";
    els.lightVal.textContent = Math.max(45, hsl.l) + "%";
    els.colorPreview.style.background = hex;
    els.hexInput.value = hex.toUpperCase();
    updateColorTracks(hsl.h, Math.min(70, hsl.s), Math.max(45, hsl.l));
  }

  function updateColorTracks(h, s, l) {
    els.satRange.style.setProperty(
      "--sat-gradient",
      "linear-gradient(90deg, hsl(" + h + ",0%," + l + "%), hsl(" + h + ",100%," + l + "%))"
    );
    els.lightRange.style.setProperty(
      "--light-gradient",
      "linear-gradient(90deg, #000, hsl(" + h + "," + s + "%,50%), #fff)"
    );
  }

  function updateColorFromSliders() {
    var h = Number(els.hueRange.value);
    var s = Number(els.satRange.value);
    var l = Number(els.lightRange.value);
    var hex = hslToHex(h, s, l);
    els.hueVal.textContent = h + "°";
    els.satVal.textContent = s + "%";
    els.lightVal.textContent = l + "%";
    updateColorTracks(h, s, l);
    setTimeColor(hex, false);
    els.hexInput.value = hex.toUpperCase();
    persistSoon();
  }

  /* ---------- clock ---------- */

  function syncActivity() {
    var next = foreground && !document.hidden;
    if (next === active) { return; }
    active = next;
    dial.setActive(active);
    weather.setActive(active);
    if (!active) {
      clearTimeout(clockTimer);
      clockTimer = null;
      persistNow();
      return;
    }
    tick(true);
    scheduleTick();
    if (window.Android && window.Android.keepAwake) {
      try { window.Android.keepAwake(settings.keepAwake); } catch (e) { /* noop */ }
    }
  }

  function scheduleTick() {
    if (!active) { return; }
    var step = settings.showSeconds ? 1000 : 60000;
    var delay = step - Date.now() % step + 24;
    clockTimer = setTimeout(function () {
      tick(false);
      scheduleTick();
    }, delay);
  }

  function tick(force) {
    var now = new Date();
    var h = now.getHours();
    var m = now.getMinutes();
    var s = now.getSeconds();
    var displayHour = h;

    if (!settings.use24h) {
      displayHour = h % 12 || 12;
    }

    var newTime = pad2(displayHour) + ":" + pad2(m);
    if (settings.clockStyle === "flip") {
      var flipKey = pad2(displayHour) + pad2(m);
      var animateFlip = !force && lastFlipKey !== "" && lastFlipKey !== flipKey;
      if (force || lastFlipKey !== flipKey) { updateFlipTime(displayHour, m, animateFlip); }
      lastFlipKey = flipKey;
    } else if (els.timeText.textContent !== newTime) {
      els.timeText.textContent = newTime;
    }
    var newSec = pad2(s);
    if (settings.showSeconds && els.secondsText.textContent !== newSec) {
      els.secondArc.classList.toggle("reset", force || s === 0);
      els.secondArc.setAttribute("stroke-dashoffset", (289.03 * (1 - s / 60)).toFixed(2));
      els.secondsText.textContent = newSec;
    }

    var ampmText = h < 12 ? "上午" : "下午";
    if (els.ampm.textContent !== ampmText) {
      els.ampm.textContent = ampmText;
    }
    els.ampm.classList.toggle("hidden", settings.use24h);

    var dateKey = now.getFullYear() + "-" + now.getMonth() + "-" + now.getDate();
    if (force || dateKey !== lastDateKey) {
      lastDateKey = dateKey;
      renderDate(now);
    }

    if (force || h !== lastHour) {
      lastHour = h;
      els.greeting.textContent = greetingFor(h);
    }

    var minuteKey = h * 60 + m;
    if (force || minuteKey !== lastMinute) {
      if (minuteKey !== lastMinute && active) {
        if (settings.burnIn) { applyDrift(); }
        weather.refresh(false);
      }
      lastMinute = minuteKey;
      renderTodos();
    }
  }

  function renderDate(now) {
    var weekdays = ["星期日", "星期一", "星期二", "星期三", "星期四", "星期五", "星期六"];
    els.weekday.textContent = weekdays[now.getDay()];
    els.dateText.textContent = (now.getMonth() + 1) + "月" + now.getDate() + "日";

    if (!settings.showLunar) {
      return;
    }
    var lunar = window.ShiJingCalendar.lunarInfo(now);
    if (!lunar) {
      els.lunarRow.classList.add("hidden");
      return;
    }
    els.lunarRow.classList.remove("hidden");
    els.lunarText.textContent = "农历" + lunar.monthName + lunar.dayName;
    els.yearGz.textContent = lunar.yearName ? lunar.yearName + lunar.zodiac + "年" : "";
    if (lunar.festival) {
      els.festivalChip.textContent = lunar.festival;
      els.festivalChip.classList.remove("hidden");
    } else {
      els.festivalChip.classList.add("hidden");
    }
  }

  function greetingFor(hour) {
    if (hour >= 5 && hour < 8) {
      return "清晨好，新的一天";
    }
    if (hour >= 8 && hour < 11) {
      return "上午好，愿此刻从容";
    }
    if (hour >= 11 && hour < 13) {
      return "午间好，记得小憩";
    }
    if (hour >= 13 && hour < 17) {
      return "下午好，专注当下";
    }
    if (hour >= 17 && hour < 19) {
      return "傍晚好，慢下来";
    }
    if (hour >= 19 && hour < 23) {
      return "晚上好，享受夜色";
    }
    return "夜深了，早些休息";
  }

  /* ---------- todos ---------- */

  function startOfDay(date) {
    var d = new Date(date);
    d.setHours(0, 0, 0, 0);
    return d;
  }

  function todoLabel(due) {
    if (!due) { return "待办"; }
    var now = new Date();
    var today = startOfDay(now).getTime();
    var tomorrow = today + 86400000;
    var dueDate = new Date(due);
    var dueDay = startOfDay(dueDate).getTime();
    var time = pad2(dueDate.getHours()) + ":" + pad2(dueDate.getMinutes());

    if (dueDay === today) {
      return time;
    }
    if (dueDay === tomorrow) {
      return "明天";
    }
    if (dueDay > tomorrow && dueDay < today + 7 * 86400000) {
      return "周" + "日一二三四五六".charAt(dueDate.getDay());
    }
    return (dueDate.getMonth() + 1) + "/" + dueDate.getDate();
  }

  function scheduleDueLabel(due, done, allDay) {
    if (!due) { return "无截止时间"; }
    var now = new Date();
    var today = startOfDay(now).getTime();
    var dueDate = new Date(due);
    var dueDay = startOfDay(dueDate).getTime();
    var time = allDay ? "" : " " + pad2(dueDate.getHours()) + ":" + pad2(dueDate.getMinutes());
    var prefix = "";

    if (!done && due < now.getTime()) {
      prefix = "已逾期 · ";
    }

    if (dueDay === today) {
      return prefix + "今天" + time;
    }
    if (dueDay === today + 86400000) {
      return prefix + "明天" + time;
    }
    return prefix + (dueDate.getMonth() + 1) + "月" + dueDate.getDate() + "日" + time;
  }

  function sortedTodos() {
    return settings.todos.slice().sort(function (a, b) {
      if (a.done !== b.done) {
        return a.done ? 1 : -1;
      }
      return (a.due || Infinity) - (b.due || Infinity);
    });
  }

  function renderTodos() {
    if (!els.todoList) {
      return;
    }
    els.todoPanel.classList.toggle("off", !settings.showTodos);
    els.clockStage.classList.toggle("no-todos", !settings.showTodos);
    if (!settings.showTodos) {
      return;
    }

    var visible = settings.todos.filter(function (item) {
      return !item.done;
    }).sort(function (a, b) {
      return (a.due || Infinity) - (b.due || Infinity);
    }).slice(0, 4);

    els.todoList.innerHTML = "";
    els.todoCount.textContent = String(visible.length);

    if (visible.length === 0) {
      els.todoEmpty.classList.remove("hidden");
      var hasAny = settings.todos.length > 0;
      els.todoEmpty.querySelector("span").textContent = hasAny ? "安排都完成了" : "今天没有安排";
      els.todoEmpty.querySelector("small").textContent = hasAny ? "享受此刻的从容" : "轻触 + 添加一条";
      return;
    }
    els.todoEmpty.classList.add("hidden");

    visible.forEach(function (item) {
      var overdue = item.due && item.due < Date.now();
      var row = document.createElement("div");
      row.className = "todo-item" + (overdue ? " overdue" : "");

      var check = document.createElement("button");
      check.type = "button";
      check.className = "todo-check";
      check.setAttribute("data-done", item.id);
      check.setAttribute("aria-label", "完成 " + item.title);
      check.innerHTML = '<svg viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M2.4 6.2l2.3 2.3 4.9-5"></path></svg>';

      var body = document.createElement("button");
      body.type = "button";
      body.className = "todo-body";
      body.setAttribute("data-edit", item.id);
      body.setAttribute("aria-label", "编辑 " + item.title);

      var time = document.createElement("span");
      time.className = "todo-time";
      time.textContent = todoLabel(item.due);

      var text = document.createElement("span");
      text.className = "todo-text";
      text.textContent = item.title;

      body.appendChild(time);
      body.appendChild(text);
      row.appendChild(check);
      row.appendChild(body);
      els.todoList.appendChild(row);
    });
  }

  function renderSchedule() {
    refreshDesktopClock();
    var list = els.scheduleList;
    list.innerHTML = "";
    var items = sortedTodos();
    var openCount = items.filter(function (item) { return !item.done; }).length;

    els.scheduleSub.textContent = "共 " + items.length + " 条 · 未完成 " + openCount + " 条";
    els.scheduleEmpty.classList.toggle("hidden", items.length !== 0);
    els.clearDoneBtn.disabled = !items.some(function (item) { return item.done; });

    items.forEach(function (item) {
      var row = document.createElement("div");
      row.className = "schedule-item" + (item.done ? " done" : "");

      var check = document.createElement("button");
      check.type = "button";
      check.className = "schedule-check" + (item.done ? " done" : "");
      check.setAttribute("data-toggle", item.id);
      check.setAttribute("aria-label", item.done ? "标记未完成" : "标记完成");
      check.innerHTML = '<svg viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M2.4 6.2l2.3 2.3 4.9-5"></path></svg>';

      var main = document.createElement("button");
      main.type = "button";
      main.className = "schedule-main";
      main.setAttribute("data-edit", item.id);
      var title = document.createElement("div");
      title.className = "schedule-title";
      title.textContent = item.title;
      var due = document.createElement("div");
      due.className = "schedule-due" + (!item.done && item.due && item.due < Date.now() ? " overdue" : "");
      due.textContent = scheduleDueLabel(item.due, item.done, item.allDay) +
        (item.reminder === "system_alarm" ? (usesExternalClock(item.reminder) ? " · 系统时钟" : " · 时静闹钟") :
          item.reminder === "alarm" ? " · 指定日期响铃" : item.reminder === "notification" ? " · 通知" : "");
      main.appendChild(title);
      main.appendChild(due);

      var del = document.createElement("button");
      del.type = "button";
      del.className = "schedule-del";
      del.setAttribute("data-del", item.id);
      del.setAttribute("aria-label", "删除 " + item.title);
      del.textContent = "×";

      row.appendChild(check);
      row.appendChild(main);
      row.appendChild(del);
      list.appendChild(row);
    });
  }

  function completeTodo(id) {
    var todo = settings.todos.find(function (item) { return item.id === id; });
    if (!todo) {
      return;
    }
    cancelTaskReminder(todo.id);
    todo.done = true;
    persistNow();
    renderTodos();
    renderSchedule();
    toast("已完成 · " + todo.title);
  }

  function toggleTodo(id) {
    var todo = settings.todos.find(function (item) { return item.id === id; });
    if (!todo) {
      return;
    }
    if (!todo.done) {
      cancelTaskReminder(id);
    } else if (todo.reminder && todo.reminder !== "none" && !usesExternalClock(todo.reminder) && todo.due > Date.now()) {
      if (!updateTaskReminder(todo, toast)) { return; }
    }
    todo.done = !todo.done;
    persistNow();
    renderTodos();
    renderSchedule();
  }

  function removeTodo(id) {
    var todo = settings.todos.find(function (item) { return item.id === id; });
    if (!todo) {
      return;
    }
    showConfirm("删除日程", "确定删除「" + todo.title + "」吗？此操作不可撤销。", function () {
      cancelTaskReminder(id);
      settings.todos = settings.todos.filter(function (item) { return item.id !== id; });
      persistNow();
      renderTodos();
      renderSchedule();
      closeTaskModal();
      toast("已删除");
    });
  }

  function openTaskModal(id, draft) {
    editingTaskId = id || null;
    var todo = id ? settings.todos.find(function (item) { return item.id === id; }) : null;
    var now = new Date();
    els.taskStatus.textContent = "";
    els.taskReminder.value = normalizeReminder(todo && todo.reminder);
    syncClockHint();

    if (todo) {
      els.taskModalTitle.textContent = "编辑日程";
      els.taskTitle.value = todo.title;
      els.taskDate.value = "";
      els.taskTime.value = "";
      if (todo.due) {
        var date = new Date(todo.due);
        setDateInput(els.taskDate, date);
        if (!todo.allDay) {
          els.taskTime.value = pad2(date.getHours()) + ":" + pad2(date.getMinutes());
        }
      }
      els.taskDelete.classList.remove("hidden");
      els.taskDelete.textContent = "删除";
    } else {
      els.taskModalTitle.textContent = "新建日程";
      els.taskTitle.value = "";
      var defaultDate = new Date(now);
      var hour = now.getHours() + 1;
      if (hour >= 23) {
        defaultDate.setDate(defaultDate.getDate() + 1);
        hour = 9;
      }
      defaultDate.setHours(hour, 0, 0, 0);
      setDateInput(els.taskDate, defaultDate);
      els.taskTime.value = pad2(hour) + ":00";
      els.taskDelete.classList.add("hidden");
    }
    if (draft) {
      els.taskModalTitle.textContent = "确认 AI 日程草稿";
      els.taskTitle.value = draft.title;
      els.taskDate.value = /^\d{4}-\d{2}-\d{2}$/.test(draft.date) ? draft.date : "";
      els.taskTime.value = /^([01]\d|2[0-3]):[0-5]\d$/.test(draft.time) ? draft.time : "";
      els.taskReminder.value = normalizeReminder(draft.reminder);
      els.taskStatus.textContent = "请核对日期、时间和提醒方式后保存。";
      syncClockHint();
    }
    els.taskDelete.classList.remove("confirming");
    els.taskDelete.textContent = "删除";

    document.body.classList.add("modal-open");
    els.taskModal.classList.add("show");
    els.modalBackdrop.classList.add("show");
    setTimeout(function () {
      try { els.taskTitle.focus(); } catch (e) { /* noop */ }
    }, 120);
  }

  function setDateInput(input, date) {
    input.value = date.getFullYear() + "-" + pad2(date.getMonth() + 1) + "-" + pad2(date.getDate());
  }

  function closeTaskModal() {
    var returnToChat = reviewedDraftButton !== null;
    reviewedDraftButton = null;
    document.body.classList.remove("modal-open");
    els.taskModal.classList.remove("show");
    els.modalBackdrop.classList.remove("show");
    editingTaskId = null;
    els.taskDelete.classList.remove("confirming");
    els.taskDelete.textContent = "删除";
    if (returnToChat) { els.aiOpen.click(); }
  }

  function saveTask() {
    var title = els.taskTitle.value.trim();
    if (!title) {
      els.taskTitle.focus();
      els.taskTitle.style.borderColor = "rgba(255,120,120,.7)";
      setTimeout(function () {
        els.taskTitle.style.borderColor = "";
      }, 900);
      toast("请填写日程内容");
      return;
    }
    var date = els.taskDate.value;
    var time = els.taskTime.value;
    var due = date ? new Date(date + "T" + (time || "23:59") + ":00").getTime() : 0;
    var reminder = normalizeReminder(els.taskReminder.value);
    var setStatus = function (text) { els.taskStatus.textContent = text; };
    if (!isFinite(due) || (time && !date)) {
      setStatus("请核对日期和时间。");
      return;
    }
    var previous = settings.todos.find(function (item) { return item.id === editingTaskId; });
    var task = {
      id: previous ? previous.id : "t" + Date.now().toString(36) + Math.random().toString(36).slice(2, 8),
      title: title, due: due, allDay: !!date && !time, reminder: reminder,
      done: !!(previous && previous.done)
    };
    var changed = !previous || previous.due !== due || previous.title !== title
      || normalizeReminder(previous.reminder) !== reminder;
    var openClock = usesExternalClock(reminder) && !task.done;
    if ((changed || openClock) && !task.done) {
      if (reminder !== "none" && (!date || !time || due <= Date.now())) {
        setStatus("请选择未来的日期和时间，或关闭提醒。");
        return;
      }
      if (openClock) {
        if (!window.Android || !window.Android.canUseSystemClock(due)) {
          setStatus("系统时钟只能设置该时刻的下一次响铃，更晚的日程请选择「指定日期响铃」。");
          return;
        }
        cancelTaskReminder(task.id);
      } else if (!updateTaskReminder(task, setStatus)) { return; }
    }

    if (previous) {
      Object.assign(previous, task);
    } else {
      settings.todos.push(task);
    }
    if (reviewedDraftButton) {
      reviewedDraftButton.disabled = true;
      reviewedDraftButton.textContent = "已保存 · " + title;
    }
    toast(previous ? "日程已更新" : "已添加日程");
    persistNow();
    renderTodos();
    renderSchedule();
    closeTaskModal();
    if (openClock) {
      window.Android.openSystemClock(title, due);
    }
  }

  function syncClockHint() {
    var mode = els.taskReminder.value;
    if (usesExternalClock(mode)) {
      els.taskStatus.textContent = "保存后打开系统时钟。请在时钟里确认、修改或取消闹钟。";
    } else if (window.ShiJingWindows === true && (mode === "alarm" || mode === "system_alarm")) {
      els.taskStatus.textContent = "到时由时静响铃，请保持时静在系统托盘运行。";
    }
  }

  function usesExternalClock(mode) {
    return mode === "system_alarm" && window.ShiJingWindows !== true;
  }

  function normalizeReminder(mode) {
    return ["notification", "alarm", "system_alarm"].indexOf(mode) < 0 ? "none" : mode;
  }

  function cancelTaskReminder(id) {
    if (window.Android && window.Android.updateReminder) {
      window.Android.updateReminder(id, "", 0, "none");
    }
  }

  function updateTaskReminder(task, report) {
    var native = window.Android;
    if (task.reminder === "none") {
      cancelTaskReminder(task.id);
      return true;
    }
    if (!native || !native.updateReminder) {
      report("请在安卓应用中设置提醒。");
      return false;
    }
    var result = native.updateReminder(task.id, task.title, task.due, task.reminder);
    if (!result) { return true; }
    var access = {
      notifications: "请允许时静发送通知，然后再次保存。",
      exact: "请允许时静设置闹钟和提醒，然后再次保存。",
      channel: "请在系统设置中启用相应的提醒通知和声音，然后再次保存。"
    };
    report(access[result] || "未能设置提醒，请检查日期和时间后重试。");
    if (access[result]) {
      native.requestReminderAccess(result, task.reminder);
    }
    return false;
  }

  var AI_SETTINGS = {
    use24h:["时间格式", {true:"24 小时制", false:"12 小时制"}],
    showSeconds:["秒数"], showLunar:["农历"], showWeather:["天气"], showTodos:["日程"],
    minimalMode:["极简模式"], autoBrightness:["亮度自适应"], keepAwake:["屏幕常亮"],
    clockStyle:["数字钟样式", {classic:"经典", flip:"翻页", outline:"描边"}],
    orientation:["屏幕方向", {landscape:"横屏", portrait:"竖屏", auto:"跟随系统"}],
    shijiEnabled:["时迹"],
    shijiVariant:["时迹样式", {rings:"同心双环", orbit:"环绕双盘"}],
    brightness:["屏幕亮度",10,100], clockScale:["时钟大小",80,120]
  };

  function approvedAiSettings(raw) {
    var changes = {};
    Object.keys(AI_SETTINGS).forEach(function (key) {
      if (!Object.prototype.hasOwnProperty.call(raw, key)) { return; }
      var value = raw[key], rule = AI_SETTINGS[key];
      var valid = rule.length === 1 ? typeof value === "boolean" : rule.length === 3 ?
        Number.isInteger(value) && value >= rule[1] && value <= rule[2] :
        typeof value === typeof DEFAULTS[key] && Object.prototype.hasOwnProperty.call(rule[1], value);
      if (valid) { changes[key] = value; }
    });
    if (Object.prototype.hasOwnProperty.call(changes, "brightness") &&
        !Object.prototype.hasOwnProperty.call(changes, "autoBrightness") && settings.autoBrightness) {
      changes.autoBrightness = false;
    }
    return changes;
  }

  function describeAiSettings(changes) {
    return Object.keys(changes).map(function (key) {
      var rule = AI_SETTINGS[key], value = changes[key];
      return rule[0] + " → " + (rule.length === 1 ? (value ? "开启" : "关闭") :
        rule.length === 3 ? value + "%" : rule[1][value]);
    }).join("、");
  }

  function bindScheduleAi() {
    var native = window.Android;
    if (!native || !native.aiConfig) {
      els.aiStatus.textContent = "时静 AI 可在安卓应用中使用。";
      [els.aiOpen, els.todoAiBtn, els.aiParse, els.aiStudyPlan, els.aiConfigSave, els.aiConfigClear].forEach(function (button) {
        button.disabled = true;
      });
      return;
    }
    function readConfig() {
      try {
        return JSON.parse(native.aiConfig()) || {};
      } catch (error) {
        return {};
      }
    }
    function loadConfig() {
      var config = readConfig();
      els.aiEndpoint.value = config.endpoint || "";
      els.aiModel.value = config.model || "";
      els.aiKey.value = "";
      els.aiKey.placeholder = config.hasKey ? "已保存，留空保留原密钥" : "输入服务提供的密钥";
      els.aiConfigState.textContent = config.hasKey ? "已配置" : "未配置";
      refreshDesktopClock();
      return config;
    }
    loadConfig();
    var history = [];
    function saveConfig(clear) {
      var before = readConfig();
      var error;
      try {
        error = native.saveAiConfig(clear ? "" : els.aiEndpoint.value.trim(),
          clear ? "" : els.aiModel.value.trim(), clear ? "" : els.aiKey.value.trim(), clear);
      } catch (failure) {
        error = "无法保存 AI API 配置，请重开应用后重试。";
      }
      if (error === "") {
        var saved = loadConfig();
        if (!clear && !saved.hasKey) {
          error = "未能读取已保存的配置，请重新输入 API Key。";
        }
        if (clear || saved.endpoint !== before.endpoint || saved.model !== before.model) {
          history = [];
        }
      }
      var success = error === "";
      els.aiStatus.setAttribute("data-state", success ? "success" : "error");
      els.aiStatus.textContent = success ? (clear ? "已清除 AI API 配置。" : "AI API 配置保存成功。")
        : error || "配置保存失败，请重试。";
      if (success) {
        els.aiChatStatus.textContent = "";
        toast(els.aiStatus.textContent);
      }
    }
    els.aiConfigForm.addEventListener("submit", function (event) {
      event.preventDefault();
      saveConfig(false);
    });
    els.aiConfigClear.addEventListener("click", function () { saveConfig(true); });
    var image = "";
    var readingImage = false;
    function openChat() {
      els.aiChat.hidden = false;
      els.aiChat.classList.add("show");
      els.modalBackdrop.classList.add("show");
      document.body.classList.add("modal-open");
      scrollMessages();
    }
    function scrollMessages() {
      els.aiMessages.scrollTop = els.aiMessages.scrollHeight;
    }
    function message(text, role) {
      var entry = document.createElement("div");
      entry.className = "ai-message " + role;
      var label = document.createElement("strong");
      label.className = "ai-message-label";
      label.textContent = role === "user" ? "问题" : "回答";
      var content = document.createElement("p");
      content.textContent = text;
      entry.appendChild(label);
      entry.appendChild(content);
      els.aiMessages.appendChild(entry);
      return entry;
    }
    function setImage(data) {
      image = data || "";
      els.aiAttachment.hidden = !image;
      if (image) {
        els.aiPreview.src = image;
      } else {
        els.aiPreview.removeAttribute("src");
      }
    }
    els.aiOpen.addEventListener("click", openChat);
    els.todoAiBtn.addEventListener("click", openChat);
    els.aiChatClose.addEventListener("click", closeScheduleChat);
    els.aiChatConfig.addEventListener("click", function () {
      closeScheduleChat();
      openPanel("schedule");
      els.aiConfigPanel.open = true;
      els.aiEndpoint.focus();
    });
    function chooseImage(camera) {
      if (readingImage || els.aiParse.disabled) { return; }
      readingImage = true;
      native.chooseScheduleImage(camera);
    }
    els.aiPhoto.addEventListener("click", function () { chooseImage(true); });
    els.aiGallery.addEventListener("click", function () { chooseImage(false); });
    els.aiStudyPlan.addEventListener("click", function () {
      if (!els.aiSentence.value.trim()) {
        els.aiSentence.value = "请根据我共享的日程，为未来 7 天安排学习计划。避开已知事项，预留复习和休息时间。";
      }
      els.aiChatStatus.textContent = "可补充科目、目标和每天可用时间。按日程规划时，请勾选分享日程后再提问。";
      els.aiSentence.focus();
    });
    els.aiRemoveImage.addEventListener("click", function () { setImage(""); });
    window.onScheduleImage = function (data, error) {
      readingImage = false;
      if (data) { setImage(data); }
      els.aiChatStatus.textContent = error || (data ? "图片已附上，提问后开始识别。" : "");
    };
    var request;
    els.aiParse.addEventListener("click", function () {
      if (readingImage || els.aiParse.disabled) { return; }
      var input = els.aiSentence.value.trim();
      if (!input && !image) { els.aiSentence.focus(); return; }
      if (!readConfig().hasKey) {
        els.aiChatStatus.textContent = "请先在 API 设置中填写接口地址、模型名和 API Key。";
        return;
      }
      var now = new Date();
      var localTime = now.getFullYear() + "-" + pad2(now.getMonth() + 1) + "-" +
        pad2(now.getDate()) + " " + pad2(now.getHours()) + ":" + pad2(now.getMinutes()) +
        " GMT" + (now.getTimezoneOffset() <= 0 ? "+" : "-") +
        pad2(Math.floor(Math.abs(now.getTimezoneOffset()) / 60)) + ":" +
        pad2(Math.abs(now.getTimezoneOffset()) % 60);
      var context = history.slice(-8);
      var displaySettings = {};
      Object.keys(AI_SETTINGS).forEach(function (key) { displaySettings[key] = settings[key]; });
      context.push({role:"user", content:"当前时静显示设置：" + JSON.stringify(displaySettings)});
      if (els.aiShare.checked) {
        var pending = sortedTodos().filter(function (item) { return !item.done; });
        var current = pending.filter(function (item) { return !item.due || item.due >= now.getTime(); });
        var overdue = pending.filter(function (item) { return item.due && item.due < now.getTime(); });
        var tasks = current.concat(overdue).slice(0, 12)
          .map(function (item) { return scheduleDueLabel(item.due, false, item.allDay) + " " + item.title; });
        context.push({role: "user", content: "本次共享的未完成日程资料：" + (tasks.join("\n") || "无")});
      }
      var text = input || "请判断这张图片的内容。如果是题目，读题并分步骤讲解；如果是课表或日程，把图上能确认的安排整理成待核对的日程草稿。看不清的地方请告诉我。";
      var visibleText = (image ? "【附图】 " : "") + text;
      request = { input: input, image: image, visibleText: visibleText, bubble: message(visibleText, "user") };
      els.aiSentence.value = "";
      scrollMessages();
      els.aiParse.disabled = true;
      els.aiChatStatus.textContent = "正在处理…";
      var id = ++aiRequest;
      try {
        native.parseSchedule(id, text, localTime, JSON.stringify(context), image);
      } catch (failure) {
        window.onScheduleAi(id, null, "问题提交失败，请重开应用后重试。");
      }
    });
    els.aiSentence.addEventListener("keydown", function (event) {
      if (event.key === "Enter" && !event.shiftKey && !event.isComposing && event.keyCode !== 229) {
        event.preventDefault();
        els.aiParse.click();
      }
    });
    window.onScheduleAi = function (id, result, error) {
      if (id !== aiRequest || !request) { return; }
      els.aiParse.disabled = false;
      els.aiChatStatus.textContent = error || "";
      if (!result) {
        request.bubble.classList.add("failed");
        request.bubble.firstChild.textContent = "问题未提交";
        if (!els.aiSentence.value.trim()) { els.aiSentence.value = request.input; }
        request = null;
        return;
      }
      var userText = request.visibleText;
      var drafts = result.drafts || [];
      var reply = result.reply || (drafts.length ? "请核对以下日程草稿。" : "AI 没有返回可显示的回答。");
      message(reply, "assistant");
      var summary = drafts.map(function (draft) {
        return [draft.title, draft.date, draft.time, draft.reminder].filter(Boolean).join(" ");
      }).join("\n");
      history.push({role: "user", content: userText});
      history.push({role: "assistant", content: (reply + (summary ? "\n草稿：" + summary : "")).slice(0, 1500)});
      history = history.slice(-8);
      drafts.forEach(function (draft) {
        var button = document.createElement("button");
        button.type = "button";
        button.className = "text-btn";
        button.textContent = "核对 · " + [draft.title, draft.date, draft.time].filter(Boolean).join(" ");
        button.addEventListener("click", function () {
          closeScheduleChat();
          reviewedDraftButton = button;
          openTaskModal(null, draft);
        });
        els.aiMessages.appendChild(button);
      });
      var changes = approvedAiSettings(result.settings && typeof result.settings === "object" ? result.settings : {});
      if (Object.keys(changes).length) {
        var applySettings = document.createElement("button");
        applySettings.type = "button";
        applySettings.className = "text-btn";
        applySettings.textContent = "核对设置调整";
        applySettings.addEventListener("click", function () {
          showConfirm("应用时静设置", describeAiSettings(changes), function () {
            Object.assign(settings, changes);
            applyAll();
            if (window.Android && window.Android.keepAwake) { window.Android.keepAwake(settings.keepAwake); }
            persistNow();
            applySettings.textContent = "已应用设置";
            applySettings.disabled = true;
            toast("设置已应用");
          });
        });
        els.aiMessages.appendChild(applySettings);
      }
      if (image === request.image) { setImage(""); }
      els.aiShare.checked = false;
      request = null;
      scrollMessages();
    };
  }

  function closeScheduleChat() {
    els.aiChat.classList.remove("show");
    els.aiChat.hidden = true;
    els.modalBackdrop.classList.remove("show");
    document.body.classList.remove("modal-open");
  }

  function showConfirm(title, text, onOk) {
    els.confirmTitle.textContent = title;
    els.confirmText.textContent = text;
    confirmAction = onOk;
    document.body.classList.add("modal-open");
    els.confirmModal.classList.add("show");
    els.modalBackdrop.classList.add("show");
  }

  function closeConfirm() {
    els.confirmModal.classList.remove("show");
    confirmAction = null;
    if (!els.taskModal.classList.contains("show") && els.aiChat.hidden) {
      document.body.classList.remove("modal-open");
      els.modalBackdrop.classList.remove("show");
    }
  }

  /* ---------- panel ---------- */

  function openPanel(tab) {
    panelOpen = true;
    document.body.classList.add("panel-open");
    els.panel.setAttribute("aria-hidden", "false");
    if (tab) {
      setTab(tab);
    }
    hideChrome();
    setTimeout(function () {
      try {
        if (panelOpen && !els.panel.contains(document.activeElement)) els.closeBtn.focus({ preventScroll: true });
      } catch (e) {
        try { els.closeBtn.focus(); } catch (ignored) { /* noop */ }
      }
    }, 420);
  }

  function closePanel() {
    panelOpen = false;
    window.ShiJingPerformance.setSettingsOpen(false);
    document.body.classList.remove("panel-open");
    els.panel.setAttribute("aria-hidden", "true");
    try {
      els.settingsBtn.focus({ preventScroll: true });
    } catch (e) {
      try { els.settingsBtn.focus(); } catch (ignored) { /* noop */ }
    }
    try { window.scrollTo(0, 0); } catch (e) { /* noop */ }
    showChrome(4500);
  }

  function setTab(name) {
    activeTab = name;
    window.ShiJingPerformance.setSettingsOpen(panelOpen && name === "performance");
    document.querySelectorAll(".tab").forEach(function (tab) {
      tab.classList.toggle("active", tab.getAttribute("data-tab") === name);
    });
    document.querySelectorAll(".tab-page").forEach(function (page) {
      page.classList.toggle("active", page.getAttribute("data-page") === name);
    });
    els.panelBody.scrollTop = 0;
    window.ShiJingUI.sync(true);
    if (name === "schedule") {
      renderSchedule();
    } else if (name === "courses") {
      window.ShiJingCourses.refresh();
    }
  }

  function showChrome(duration) {
    chromeVisible = true;
    els.clockStage.classList.remove("chrome-hidden");
    if (chromeTimer) {
      clearTimeout(chromeTimer);
    }
    chromeTimer = setTimeout(hideChrome, typeof duration === "number" ? duration : 6000);
  }

  function hideChrome() {
    chromeVisible = false;
    els.clockStage.classList.add("chrome-hidden");
    if (chromeTimer) {
      clearTimeout(chromeTimer);
      chromeTimer = null;
    }
  }

  function toast(message) {
    els.toast.textContent = message;
    els.toast.classList.add("show");
    if (toastTimer) {
      clearTimeout(toastTimer);
    }
    toastTimer = setTimeout(function () {
      els.toast.classList.remove("show");
    }, 2300);
  }

  /* ---------- burn-in ---------- */

  function updateBurnIn() {
    if (!settings.burnIn) {
      document.documentElement.style.setProperty("--shift-x", "0px");
      document.documentElement.style.setProperty("--shift-y", "0px");
      return;
    }
    applyDrift();
  }

  function applyDrift() {
    var n = Math.floor(Date.now() / 60000);
    var x = ((n * 7) % 5) - 2;
    var y = ((n * 3) % 5) - 2;
    document.documentElement.style.setProperty("--shift-x", x + "px");
    document.documentElement.style.setProperty("--shift-y", y + "px");
  }

  /* ---------- image ---------- */

  function handleBackgroundFile(file) {
    if (!file) {
      return;
    }
    if (!/^image\//.test(file.type)) {
      toast("请选择图片文件");
      return;
    }
    toast("正在处理图片…");
    var reader = new FileReader();
    reader.onload = function () {
      var img = new Image();
      img.onload = function () {
        try {
          var maxW = 1600;
          var maxH = 1000;
          var scale = Math.min(1, maxW / img.width, maxH / img.height);
          var canvas = document.createElement("canvas");
          canvas.width = Math.max(1, Math.round(img.width * scale));
          canvas.height = Math.max(1, Math.round(img.height * scale));
          var context = canvas.getContext("2d");
          context.fillStyle = "#080b13";
          context.fillRect(0, 0, canvas.width, canvas.height);
          context.drawImage(img, 0, 0, canvas.width, canvas.height);
          var data = canvas.toDataURL("image/jpeg", 0.82);
          if (data.length > 3400000) {
            data = canvas.toDataURL("image/jpeg", 0.66);
          }
          if (data.length > 4200000) {
            toast("图片过大，请选择小一些的图片");
            return;
          }
          try {
            preferences.saveImage(data);
          } catch (e) {
            toast("本地空间不足，无法保存这张图片");
            return;
          }
          imageData = data;
          settings.background = { type: "image", preset: settings.background.preset || "night" };
          applyBackground();
          renderPresets();
          persistNow();
          toast("背景已更换");
        } catch (e) {
          toast("图片处理失败，请换一张试试");
        }
      };
      img.onerror = function () {
        toast("无法读取这张图片");
      };
      img.src = reader.result;
    };
    reader.onerror = function () {
      toast("无法读取文件");
    };
    reader.readAsDataURL(file);
  }

  /* ---------- events ---------- */

  function bindEvents() {
    document.querySelectorAll("[data-quick]").forEach(function (button) {
      button.addEventListener("click", function () { openPanel(button.dataset.quick); });
    });
    els.settingsBtn.addEventListener("click", function () {
      openPanel("look");
    });
    els.closeBtn.addEventListener("click", closePanel);
    els.scrim.addEventListener("click", closePanel);

    document.querySelectorAll(".tab").forEach(function (tab) {
      tab.addEventListener("click", function () {
        setTab(tab.getAttribute("data-tab"));
      });
    });

    document.querySelectorAll("[data-setting]").forEach(function (input) {
      input.addEventListener("change", function () {
        var key = input.getAttribute("data-setting");
        settings[key] = input.checked;
        persistSoon();

        if (key === "showSeconds") {
          syncSeconds();
        } else if (key === "showLunar") {
          els.lunarRow.classList.toggle("hidden", !settings.showLunar);
          renderDate(new Date());
        } else if (key === "showWeather") {
          weather.sync();
        } else if (key === "showTodos") {
          renderTodos();
        } else if (key === "autoBrightness") {
          applyBrightness();
        } else if (key === "pcMonitoring") {
          window.ShiJingPerformance.setEnabled(settings.pcMonitoring);
          persistNow();
        } else if (key === "keepAwake") {
          if (window.Android && window.Android.keepAwake) {
            try { window.Android.keepAwake(settings.keepAwake); } catch (e) { /* noop */ }
          }
          if (!settings.keepAwake) {
            toast("已关闭常亮，系统可能在无操作后息屏");
          }
        } else if (key === "burnIn") {
          updateBurnIn();
        } else if (key === "minimalMode") {
          applyMinimalMode();
          if (settings.minimalMode) {
            toast("极简模式：轻触屏幕显示设置按钮");
            showChrome(4200);
          }
        } else if (key === "shijiEnabled") {
          dial.apply();
          if (settings.shijiEnabled) {
            toast("时迹表盘已开启");
          }
        } else if (key.indexOf("shiji") === 0) {
          dial.syncOptions();
        }
      });
    });

    els.overlayRange.addEventListener("input", function () {
      settings.overlay = Number(els.overlayRange.value);
      els.overlayVal.textContent = settings.overlay + "%";
      document.documentElement.style.setProperty("--overlay", String(settings.overlay / 100));
      persistSoon();
    });

    els.scaleRange.addEventListener("input", function () {
      settings.clockScale = Number(els.scaleRange.value);
      els.scaleVal.textContent = settings.clockScale + "%";
      document.documentElement.style.setProperty("--clock-scale", String(settings.clockScale / 100));
      persistSoon();
    });

    els.brightRange.addEventListener("input", function () {
      settings.brightness = Number(els.brightRange.value);
      els.brightVal.textContent = settings.autoBrightness ? "自动" : settings.brightness + "%";
      applyBrightness();
      persistSoon();
    });

    els.shijiSizeRange.addEventListener("input", function () {
      settings.shijiSize = Number(els.shijiSizeRange.value);
      els.shijiSizeVal.textContent = settings.shijiSize + "%";
      document.documentElement.style.setProperty("--shiji-scale", String(settings.shijiSize / 100));
      dial.invalidateLayout();
      persistSoon();
    });

    els.formatSeg.querySelectorAll("button").forEach(function (button) {
      button.addEventListener("click", function () {
        settings.use24h = button.getAttribute("data-format") === "24";
        syncFormat();
        tick(true);
        persistNow();
      });
    });

    els.fontSeg.querySelectorAll("button").forEach(function (button) {
      button.addEventListener("click", function () {
        settings.timeFont = button.getAttribute("data-font");
        applyTimeFont();
        tick(true);
        persistNow();
      });
    });

    els.styleSeg.querySelectorAll("button").forEach(function (button) {
      button.addEventListener("click", function () {
        settings.clockStyle = button.getAttribute("data-style");
        applyClockStyle();
        tick(true);
        persistNow();
      });
    });

    els.shijiStyleSeg.querySelectorAll("button").forEach(function (button) {
      button.addEventListener("click", function () {
        dial.selectVariant(button.getAttribute("data-shiji-variant"));
      });
    });

    els.orientationSeg.querySelectorAll("button").forEach(function (button) {
      button.addEventListener("click", function () {
        settings.orientation = button.getAttribute("data-orient");
        syncOrientation();
        applyOrientation();
        persistNow();
        var labels = { landscape: "横屏", portrait: "竖屏", auto: "自动旋转" };
        toast("屏幕方向：" + labels[settings.orientation]);
      });
    });

    [els.hueRange, els.satRange, els.lightRange].forEach(function (range) {
      range.addEventListener("input", updateColorFromSliders);
    });

    els.hexInput.addEventListener("change", function () {
      var value = els.hexInput.value.trim();
      if (value.charAt(0) !== "#") {
        value = "#" + value;
      }
      if (/^#[0-9a-fA-F]{6}$/.test(value)) {
        setTimeColor(value.toUpperCase(), true);
        persistNow();
      } else {
        toast("请输入 6 位十六进制颜色");
        els.hexInput.value = settings.timeColor.toUpperCase();
      }
    });

    els.bgFile.addEventListener("change", function () {
      var file = els.bgFile.files && els.bgFile.files[0];
      handleBackgroundFile(file);
      els.bgFile.value = "";
    });

    els.removeBgBtn.addEventListener("click", function () {
      preferences.clearImage();
      imageData = "";
      settings.background = { type: "preset", preset: "night" };
      applyBackground();
      renderPresets();
      persistNow();
      toast("已恢复默认背景");
    });

    els.todoAddBtn.addEventListener("click", function () {
      openTaskModal(null);
    });
    els.addTaskBtn.addEventListener("click", function () {
      openTaskModal(null);
    });

    els.todoList.addEventListener("click", function (event) {
      var done = event.target.closest("[data-done]");
      if (done) {
        completeTodo(done.getAttribute("data-done"));
        return;
      }
      var edit = event.target.closest("[data-edit]");
      if (edit) {
        openTaskModal(edit.getAttribute("data-edit"));
      }
    });

    els.scheduleList.addEventListener("click", function (event) {
      var toggle = event.target.closest("[data-toggle]");
      if (toggle) {
        toggleTodo(toggle.getAttribute("data-toggle"));
        return;
      }
      var edit = event.target.closest("[data-edit]");
      if (edit) {
        openTaskModal(edit.getAttribute("data-edit"));
        return;
      }
      var del = event.target.closest("[data-del]");
      if (del) {
        removeTodo(del.getAttribute("data-del"));
      }
    });

    els.taskReminder.addEventListener("change", function () {
      els.taskStatus.textContent = "";
      syncClockHint();
    });
    els.taskSave.addEventListener("click", saveTask);
    els.taskCancel.addEventListener("click", closeTaskModal);
    els.taskClose.addEventListener("click", closeTaskModal);
    els.modalBackdrop.addEventListener("click", function () {
      if (els.confirmModal.classList.contains("show")) {
        closeConfirm();
      } else if (els.taskModal.classList.contains("show")) {
        closeTaskModal();
      } else if (!els.aiChat.hidden) {
        closeScheduleChat();
      } else if (panelOpen) {
        closePanel();
      }
    });

    els.taskDelete.addEventListener("click", function () {
      if (!editingTaskId) {
        return;
      }
      if (!els.taskDelete.classList.contains("confirming")) {
        els.taskDelete.classList.add("confirming");
        els.taskDelete.textContent = "再点一次删除";
        clearTimeout(deleteArmTimer);
        deleteArmTimer = setTimeout(function () {
          els.taskDelete.classList.remove("confirming");
          els.taskDelete.textContent = "删除";
        }, 2600);
        return;
      }
      var id = editingTaskId;
      cancelTaskReminder(id);
      settings.todos = settings.todos.filter(function (item) { return item.id !== id; });
      persistNow();
      renderTodos();
      renderSchedule();
      closeTaskModal();
      toast("已删除日程");
    });

    els.taskTitle.addEventListener("keydown", function (event) {
      if (event.key === "Enter") {
        event.preventDefault();
        saveTask();
      }
    });

    els.confirmOk.addEventListener("click", function () {
      var action = confirmAction;
      closeConfirm();
      if (action) {
        action();
      }
    });
    els.confirmCancel.addEventListener("click", closeConfirm);

    els.clearDoneBtn.addEventListener("click", function () {
      var doneCount = settings.todos.filter(function (item) { return item.done; }).length;
      if (!doneCount) {
        return;
      }
      showConfirm("清除已完成", "确定清除 " + doneCount + " 条已完成日程吗？", function () {
        settings.todos = settings.todos.filter(function (item) { return !item.done; });
        persistNow();
        renderTodos();
        renderSchedule();
        toast("已清除");
      });
    });

    els.resetLookBtn.addEventListener("click", function () {
      showConfirm("恢复默认外观", "将重置背景、时间颜色、遮罩和排版设置，日程不会受影响。", function () {
        settings.background = { type: "preset", preset: "night" };
        settings.timeColor = DEFAULTS.timeColor;
        settings.overlay = DEFAULTS.overlay;
        settings.clockScale = DEFAULTS.clockScale;
        settings.use24h = DEFAULTS.use24h;
        settings.showSeconds = DEFAULTS.showSeconds;
        settings.clockStyle = DEFAULTS.clockStyle;
        settings.timeFont = DEFAULTS.timeFont;
        imageData = "";
        preferences.clearImage();
        applyAll();
        renderPresets();
        renderSwatches();
        syncColorControls(settings.timeColor);
        persistNow();
        toast("外观已恢复默认");
      });
    });

    els.exitBtn.addEventListener("click", function () {
      showConfirm("退出应用", "确定要退出时静吗？", function () {
        if (window.Android && window.Android.exitApp) {
          window.Android.exitApp();
        } else {
          toast("在安卓应用中可退出");
        }
      });
    });

    var pressTimer = null;
    var pressTarget = null;
    els.clockStage.addEventListener("pointerdown", function (event) {
      if (event.target.closest("button")) {
        return;
      }
      pressTarget = event.target;
      clearTimeout(pressTimer);
      pressTimer = setTimeout(function () {
        pressTimer = null;
        if (pressTarget) {
          openPanel(activeTab);
        }
      }, 680);
    });
    ["pointerup", "pointercancel", "pointerleave"].forEach(function (type) {
      els.clockStage.addEventListener(type, function () {
        if (pressTimer) {
          clearTimeout(pressTimer);
          pressTimer = null;
        }
      });
    });

    els.clockStage.addEventListener("click", function (event) {
      if (panelOpen || event.target.closest("button")) {
        return;
      }
      showChrome(6000);
    });

    document.addEventListener("keydown", function (event) {
      if (event.key === "Escape") {
        if (els.confirmModal.classList.contains("show")) {
          closeConfirm();
        } else if (els.taskModal.classList.contains("show")) {
          closeTaskModal();
        } else if (!els.aiChat.hidden) {
          closeScheduleChat();
        } else if (panelOpen) {
          closePanel();
        }
      }
    });

    // Mouse movement restores shortcuts after auto-hide. Touch keeps the tap gesture.
    els.clockStage.addEventListener("pointermove", function (event) {
      if (!panelOpen && !chromeVisible && event.pointerType === "mouse") { showChrome(4600); }
    });
    document.addEventListener("visibilitychange", syncActivity);
    window.addEventListener("pagehide", persistNow);
    window.addEventListener("online", function () {
      weather.refresh(true);
    });
    window.addEventListener("resize", function () {
      tick(true);
    });
  }

  window.openCoursePanel = function () { openPanel("courses"); };
  window.openPerformancePanel = function () { openPanel("performance"); };

  window.handleAndroidBack = function () {
    if (els.confirmModal.classList.contains("show")) {
      closeConfirm();
      return true;
    }
    if (els.taskModal.classList.contains("show")) {
      closeTaskModal();
      return true;
    }
    if (!els.aiChat.hidden) {
      closeScheduleChat();
      return true;
    }
    if (panelOpen) {
      if (activeTab === "courses" && window.ShiJingCourses.closeEditor()) { return true; }
      closePanel();
      return true;
    }
    if (chromeVisible) { hideChrome(); }
    return false;
  };

  window.onAppResume = function () {
    window.ShiJingCourses.resume();
    window.ShiJingPomodoro.resume();
    foreground = true;
    syncActivity();
    applyBrightness();
  };

  window.onAppPause = function () {
    foreground = false;
    syncActivity();
  };

  init();
})();

