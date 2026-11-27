(function () {
  "use strict";

  var STORE_KEY = "jingshi.settings.v1";
  var IMAGE_KEY = "jingshi.background.image.v1";
  var WEATHER_KEY = "jingshi.weather.v1";

  var PRESETS = {
    night: {
      name: "夜幕",
      css: "radial-gradient(125% 150% at 16% 0%, #2c487b 0%, #101c34 47%, #05070c 100%)"
    },
    aurora: {
      name: "极光",
      css: "radial-gradient(120% 150% at 20% 6%, #0f4744 0%, #0a2732 40%, #04090f 100%)"
    },
    dusk: {
      name: "暮色",
      css: "radial-gradient(125% 150% at 14% 0%, #63304f 0%, #2a1432 45%, #08060e 100%)"
    },
    ember: {
      name: "余烬",
      css: "radial-gradient(125% 150% at 20% 0%, #67331f 0%, #2a1511 45%, #080506 100%)"
    },
    forest: {
      name: "深林",
      css: "radial-gradient(125% 150% at 16% 0%, #1c4530 0%, #0b211b 45%, #04080a 100%)"
    },
    ink: {
      name: "墨石",
      css: "radial-gradient(125% 150% at 25% 0%, #353943 0%, #14171d 46%, #060708 100%)"
    }
  };

  var SWATCHES = [
    "#F6F1E4", "#FFFFFF", "#FFD79A", "#A9F5D7",
    "#A9D8FF", "#FFB3C7", "#CBB8FF", "#D6FF7A"
  ];

  var SHIJI_COLORS = [
    "#f4f1e9", "#52d6a0", "#e7b86d",
    "#9bd7ff", "#ff9eb5", "#c4a7ff", "#ff5a5f"
  ];

  var DEFAULTS = {
    background: { type: "preset", preset: "night" },
    timeColor: "#F6F1E4",
    overlay: 38,
    clockScale: 100,
    use24h: true,
    showSeconds: true,
    showLunar: true,
    showWeather: true,
    showTodos: true,
    minimalMode: false,
    orientation: "landscape",
    clockStyle: "classic",
    timeFont: "outfit",
    shijiEnabled: false,
    shijiSecondColor: "#52d6a0",
    shijiMinuteColor: "#f4f1e9",
    shijiAccentColor: "#ff5a5f",
    shijiShowDigital: true,
    shijiShowNumbers: true,
    shijiShowSecondHand: true,
    shijiVariant: "rings",
    shijiSize: 100,
    keepAwake: true,
    burnIn: true,
    brightness: 100,
    autoBrightness: false,
    pcMonitoring: false,
    city: {
      name: "北京",
      lat: 39.9042,
      lon: 116.4074,
      admin1: "北京市",
      source: "default"
    },
    todos: []
  };

  var settings = loadSettings();
  var imageData = loadImageData();
  var weather = null;
  var panelOpen = false;
  var activeTab = "look";
  var chromeVisible = true;
  var chromeTimer = null;
  var toastTimer = null;
  var clockTimer = null;
  var burnTimer = null;
  var saveTimer = null;
  var lastDateKey = "";
  var lastHour = -1;
  var lastMinute = -1;
  var lastFlipKey = "";
  var flipCards = [];
  var shijiTimer = null;
  var shijiParts = null;
  var shijiTransition = null;
  var editingTaskId = null;
  var aiRequest = 0;
  var reviewedDraftButton = null;
  var confirmAction = null;
  var deleteArmTimer = null;
  var weatherRequestId = 0;
  var placeRequestId = 0;
  var locatingPlace = null;
  var lastWeatherFetch = 0;

  var $ = function (selector) {
    return document.querySelector(selector);
  };

  var els = {};

  function pad2(n) {
    return n < 10 ? "0" + n : String(n);
  }

  function clamp(n, min, max) {
    return Math.min(max, Math.max(min, n));
  }

  function loadSettings() {
    var raw = {};
    try {
      raw = JSON.parse(localStorage.getItem(STORE_KEY) || "{}") || {};
    } catch (e) {
      raw = {};
    }
    var merged = {};
    Object.keys(DEFAULTS).forEach(function (key) {
      merged[key] = raw[key] === undefined ? DEFAULTS[key] : raw[key];
    });
    merged.background = Object.assign({}, DEFAULTS.background, raw.background || {});
    merged.city = Object.assign({}, DEFAULTS.city, raw.city || {});
    merged.todos = Array.isArray(raw.todos) ? raw.todos.filter(isValidTodo) : [];

    if (!PRESETS[merged.background.preset]) {
      merged.background.preset = "night";
    }
    if (!/^#[0-9a-fA-F]{6}$/.test(String(merged.timeColor))) {
      merged.timeColor = DEFAULTS.timeColor;
    }
    merged.overlay = clamp(Number(merged.overlay) || 0, 0, 85);
    merged.clockScale = clamp(Number(merged.clockScale) || 100, 80, 120);
    merged.brightness = clamp(Number(merged.brightness) || 100, 10, 100);
    merged.autoBrightness = !!merged.autoBrightness;
    merged.pcMonitoring = merged.pcMonitoring === true;
    merged.use24h = !!merged.use24h;
    merged.showSeconds = !!merged.showSeconds;
    merged.showLunar = !!merged.showLunar;
    merged.showWeather = !!merged.showWeather;
    merged.showTodos = !!merged.showTodos;
    merged.minimalMode = !!merged.minimalMode;
    merged.keepAwake = !!merged.keepAwake;
    merged.burnIn = !!merged.burnIn;
    if (["landscape", "portrait", "auto"].indexOf(merged.orientation) < 0) {
      merged.orientation = "landscape";
    }
    if (["classic", "flip", "outline"].indexOf(merged.clockStyle) < 0) {
      merged.clockStyle = "classic";
    }
    if (["outfit", "mono", "serif"].indexOf(merged.timeFont) < 0) {
      merged.timeFont = "outfit";
    }
    merged.shijiEnabled = !!merged.shijiEnabled;
    merged.shijiShowDigital = !!merged.shijiShowDigital;
    merged.shijiShowNumbers = !!merged.shijiShowNumbers;
    merged.shijiShowSecondHand = !!merged.shijiShowSecondHand;
    if (["rings", "orbit"].indexOf(merged.shijiVariant) < 0) {
      merged.shijiVariant = "rings";
    }
    merged.shijiSize = clamp(Number(merged.shijiSize) || 100, 75, 115);
    ["shijiSecondColor", "shijiMinuteColor", "shijiAccentColor"].forEach(function (key) {
      if (!/^#[0-9a-fA-F]{6}$/.test(String(merged[key]))) {
        merged[key] = DEFAULTS[key];
      }
    });
    return merged;
  }

  function isValidTodo(item) {
    return item && typeof item === "object" &&
      typeof item.id === "string" &&
      typeof item.title === "string" &&
      typeof item.due === "number" &&
      isFinite(item.due);
  }

  function loadImageData() {
    try {
      return localStorage.getItem(IMAGE_KEY) || "";
    } catch (e) {
      return "";
    }
  }

  function persistNow() {
    clearTimeout(saveTimer);
    saveTimer = null;
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(settings));
    } catch (e) {
      toast("保存失败：本地存储空间不足");
    }
  }

  function persistSoon() {
    if (saveTimer) {
      clearTimeout(saveTimer);
    }
    saveTimer = setTimeout(function () {
      saveTimer = null;
      try {
        localStorage.setItem(STORE_KEY, JSON.stringify(settings));
      } catch (e) {
        toast("保存失败：本地存储空间不足");
      }
    }, 120);
  }

  function cacheElements() {
    [
      "bgLayer", "bgTint", "clockStage", "weekday", "dateText", "lunarRow",
      "lunarText", "festivalChip", "yearGz", "weatherBlock", "weatherIcon",
      "weatherTemp", "weatherDesc", "weatherCity", "weatherRange", "timeText",
      "secondsWrap", "secondsText", "ampm", "greeting", "todoPanel", "todoCount",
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
    renderPresets();
    renderSwatches();
    bindEvents();
    bindScheduleAi();
    window.ShiJingCourses.init(showConfirm);
    window.ShiJingPerformance.init(function () { openPanel("performance"); }, toast);
    window.ShiJingPomodoro.init(function () { openPanel("pomodoro"); }, toast);
    document.getElementById("courseShortcut").addEventListener("click", function () { openPanel("courses"); });
    applyAll();
    if (settings.city.source === "geo" && settings.city.name === "当前位置") {
      resolveWeatherPlace(settings.city);
    }
    startClock();
    renderTodos();
    renderSchedule();
    renderCity();
    loadWeatherCache();
    fetchWeather(false);
    updateBurnIn();
    showChrome(4600);
    syncColorControls(settings.timeColor);
    if (window.Android && window.Android.keepAwake) {
      try {
        window.Android.keepAwake(settings.keepAwake);
      } catch (e) { /* noop */ }
    }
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
    els.weatherBlock.classList.toggle("off", !settings.showWeather);
    els.todoPanel.classList.toggle("off", !settings.showTodos);
    els.clockStage.classList.toggle("no-todos", !settings.showTodos);
    syncSwitches();
    window.ShiJingPerformance.setEnabled(settings.pcMonitoring);
    syncFormat();
    applyClockStyle();
    applyTimeFont();
    applyShiji();
    applyMinimalMode();
    applyOrientation();
    renderTodos();
    renderCity();
    applyBrightness();
    updateBurnIn();
    tick(true);
  }

  function syncSeconds() {
    els.secondsWrap.classList.toggle("hidden", !settings.showSeconds);
    applyShijiOptions();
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

  function applyShiji() {
    document.body.classList.toggle("shiji-on", !!settings.shijiEnabled);
    document.body.classList.toggle("shiji-orbit", settings.shijiVariant === "orbit");
    document.documentElement.style.setProperty("--shiji-second-color", settings.shijiSecondColor);
    document.documentElement.style.setProperty("--shiji-minute-color", settings.shijiMinuteColor);
    document.documentElement.style.setProperty("--shiji-accent-color", settings.shijiAccentColor);
    document.documentElement.style.setProperty("--shiji-scale", String(settings.shijiSize / 100));
    if (els.shijiSizeRange) {
      els.shijiSizeRange.value = String(settings.shijiSize);
      els.shijiSizeVal.textContent = settings.shijiSize + "%";
    }
    renderShijiSwatches();
    syncShijiStyle();
    if (settings.shijiEnabled) {
      buildShiji();
      applyShijiOptions();
      updateShiji(new Date());
      startShiji();
    } else {
      stopShiji();
    }
  }

  function applyShijiOptions() {
    if (!shijiParts) {
      return;
    }
    shijiParts.digital.style.display = settings.shijiShowDigital ? "" : "none";
    shijiParts.secondHand.style.display = settings.showSeconds && settings.shijiShowSecondHand ? "" : "none";
    shijiParts.secondRing.style.display = settings.showSeconds ? "" : "none";
    shijiParts.numbers.forEach(function (group) {
      group.style.display = settings.shijiShowNumbers ? "" : "none";
    });
  }

  function renderShijiSwatches() {
    var definitions = [
      [els.shijiSecondSwatches, "shijiSecondColor"],
      [els.shijiMinuteSwatches, "shijiMinuteColor"],
      [els.shijiAccentSwatches, "shijiAccentColor"]
    ];
    definitions.forEach(function (definition) {
      var container = definition[0];
      var key = definition[1];
      if (!container) {
        return;
      }
      container.innerHTML = "";
      SHIJI_COLORS.forEach(function (color) {
        var button = document.createElement("button");
        button.type = "button";
        button.className = "swatch";
        button.style.background = color;
        button.title = color;
        button.setAttribute("aria-label", "颜色 " + color);
        if (String(settings[key]).toLowerCase() === color) {
          button.classList.add("active");
        }
        button.addEventListener("click", function () {
          settings[key] = color;
          document.documentElement.style.setProperty(
            key === "shijiSecondColor" ? "--shiji-second-color" :
              (key === "shijiMinuteColor" ? "--shiji-minute-color" : "--shiji-accent-color"),
            color
          );
          renderShijiSwatches();
          persistSoon();
        });
        container.appendChild(button);
      });
    });
  }

  function syncShijiStyle() {
    if (!els.shijiStyleSeg) {
      return;
    }
    els.shijiStyleSeg.querySelectorAll("button").forEach(function (button) {
      button.classList.toggle(
        "active",
        button.getAttribute("data-shiji-variant") === settings.shijiVariant
      );
    });
  }

  function applyShijiVariant(animate) {
    if (shijiTransition) {
      shijiTransition.cancel();
      shijiTransition = null;
    }
    if (!animate || !settings.shijiEnabled || !shijiParts || !els.shijiSvg.animate ||
        (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches)) {
      renderShijiVariant();
      return;
    }
    var svg = els.shijiSvg;
    var outgoing = svg.animate([{opacity: 1}, {opacity: 0.18}],
      {duration: 105, easing: "ease-in", fill: "forwards"});
    shijiTransition = outgoing;
    outgoing.onfinish = function () {
      if (shijiTransition !== outgoing) { return; }
      renderShijiVariant();
      outgoing.cancel();
      var incoming = svg.animate([{opacity: 0.18}, {opacity: 1}],
        {duration: 250, easing: "cubic-bezier(.2,.7,.25,1)"});
      shijiTransition = incoming;
      incoming.onfinish = function () {
        if (shijiTransition === incoming) { shijiTransition = null; }
      };
    };
  }

  function renderShijiVariant() {
    document.body.classList.toggle("shiji-orbit", settings.shijiVariant === "orbit");
    shijiParts = null;
    els.shijiSvg.innerHTML = "";
    syncShijiStyle();
    if (settings.shijiEnabled) {
      buildShiji();
      applyShijiOptions();
      updateShiji(new Date());
    }
  }

  function toggleShijiVariant() {
    settings.shijiVariant = settings.shijiVariant === "orbit" ? "rings" : "orbit";
    applyShijiVariant(true);
    persistNow();
    toast(settings.shijiVariant === "orbit" ? "时迹：环绕双盘" : "时迹：同心双环");
  }

  function buildShiji() {
    var variant = settings.shijiVariant === "orbit" ? "orbit" : "rings";
    if (shijiParts && shijiParts.variant === variant) {
      return;
    }
    var NS = "http://www.w3.org/2000/svg";
    var svg = els.shijiSvg;
    svg.innerHTML = "";
    svg.setAttribute("viewBox", variant === "orbit" ? "-80 -80 560 560" : "0 0 400 400");
    svg.setAttribute(
      "preserveAspectRatio",
      "xMidYMid meet"
    );
    shijiParts = null;
    var center = 200;
    var orbit = variant === "orbit";
    var minuteTip = orbit ? 136 : 113;
    var secondTip = orbit ? 172 : 161;

    function node(tag, attrs) {
      var element = document.createElementNS(NS, tag);
      Object.keys(attrs || {}).forEach(function (key) {
        element.setAttribute(key, attrs[key]);
      });
      return element;
    }

    function scale(radius, labelRadius, color, fontSize, interval) {
      var group = node("g");
      var marks = node("path", {
        "class": "shiji-" + color + "-marks",
        "stroke-width": orbit ? 1.25 : 0.85,
        opacity: 0.58
      });
      var majorMarks = node("path", {
        "class": "shiji-" + color + "-marks",
        "stroke-width": orbit ? 2.4 : 1.55
      });
      var numbers = node("g", {"class": "shiji-" + color + "-nums"});
      var minorPath = [];
      var majorPath = [];
      var subdivisions = orbit ? 5 : 1;

      for (var i = 0; i < 60 * subdivisions; i++) {
        var angle = i * 6 / subdivisions;
        var radians = (angle - 90) * Math.PI / 180;
        var x = Math.cos(radians);
        var y = Math.sin(radians);
        var major = i % (interval * subdivisions) === 0;
        var length = major ? (orbit ? 14 : 10) : (orbit ? 8 : 4);
        (major ? majorPath : minorPath).push(
          "M" + (x * radius).toFixed(2) + " " + (y * radius).toFixed(2) +
          "L" + (x * (radius - length)).toFixed(2) + " " + (y * (radius - length)).toFixed(2)
        );
        if (major) {
          var labelX = x * labelRadius;
          var labelY = y * labelRadius;
          var text = node("text", {
            x: labelX,
            y: labelY,
            "text-anchor": "middle",
            "dominant-baseline": "middle",
            "font-size": fontSize,
            "font-weight": orbit ? 650 : 450,
            transform: "rotate(" + angle + " " + labelX + " " + labelY + ")"
          });
          text.textContent = String((60 - i / subdivisions) % 60);
          numbers.appendChild(text);
        }
      }
      marks.setAttribute("d", minorPath.join(""));
      majorMarks.setAttribute("d", majorPath.join(""));
      group.appendChild(marks);
      group.appendChild(majorMarks);
      group.appendChild(numbers);
      return { group: group, numbers: numbers };
    }

    function centralDial() {
      var dial = node("g");
      dial.appendChild(node("circle", {
        cx: center, cy: center, r: 86,
        fill: "rgba(8,11,16,.72)",
        stroke: "rgba(255,255,255,.18)",
        "stroke-width": 1.2
      }));
      for (var h = 0; h < 60; h++) {
        var hourAngle = h * 6;
        var hRad = (hourAngle - 90) * Math.PI / 180;
        dial.appendChild(node("line", {
          x1: center + Math.cos(hRad) * 80,
          y1: center + Math.sin(hRad) * 80,
          x2: center + Math.cos(hRad) * (h % 5 === 0 ? 72 : 77),
          y2: center + Math.sin(hRad) * (h % 5 === 0 ? 72 : 77),
          stroke: "rgba(255,255,255,.7)",
          "stroke-width": h % 5 === 0 ? 1.7 : 0.8,
          "stroke-linecap": "round"
        }));
      }
      [[12, 0], [3, 90], [6, 180], [9, 270]].forEach(function (item) {
        var a = (item[1] - 90) * Math.PI / 180;
        var label = node("text", {
          x: center + Math.cos(a) * 62,
          y: center + Math.sin(a) * 62,
          "text-anchor": "middle",
          "dominant-baseline": "middle",
          "font-size": 19,
          fill: "rgba(244,241,233,.92)"
        });
        label.textContent = String(item[0]);
        dial.appendChild(label);
      });

      var hourHand = node("line", {
        x1: center, y1: center, x2: center, y2: center - 54,
        stroke: "#f4f1e9", "stroke-width": 7, "stroke-linecap": "round"
      });
      var minuteHand = node("line", {
        x1: center, y1: center, x2: center, y2: center - minuteTip,
        stroke: "#f4f1e9", "stroke-width": 3.6, "stroke-linecap": "round"
      });
      var secondHand = node("line", {
        x1: center, y1: center + 22, x2: center, y2: center - secondTip,
        "stroke-width": 2.5, "stroke-linecap": "round"
      });
      secondHand.setAttribute("class", "shiji-accent");
      var centerDot = node("circle", {
        cx: center, cy: center, r: 3.2
      });
      centerDot.setAttribute("class", "shiji-accent");
      dial.appendChild(hourHand);
      dial.appendChild(minuteHand);
      dial.appendChild(secondHand);
      dial.appendChild(centerDot);

      var digital = node("text", {
        x: center, y: center + 20,
        "text-anchor": "middle",
        "dominant-baseline": "middle",
        "font-size": 13,
        fill: "rgba(244,241,233,.88)",
        "letter-spacing": "0.08em"
      });
      dial.appendChild(digital);

      var hit = node("circle", {
        cx: center, cy: center, r: 86,
        fill: "transparent",
        "pointer-events": "all",
        style: "cursor:pointer",
        "aria-label": "切换时迹样式",
        "class": "shiji-hit"
      });
      dial.appendChild(hit);
      return {
        group: dial,
        hourHand: hourHand,
        minuteHand: minuteHand,
        secondHand: secondHand,
        digital: digital,
        hit: hit
      };
    }

    var minuteRadius = orbit ? 760 : 113;
    var secondRadius = orbit ? 850 : 161;
    var minuteRing = scale(minuteRadius, minuteRadius - (orbit ? 25 : 19),
      "minute", orbit ? 24 : 11, orbit ? 1 : 5);
    var secondRing = scale(secondRadius, secondRadius - (orbit ? 26 : 20),
      "second", orbit ? 25 : 15, orbit ? 1 : 5);
    svg.appendChild(minuteRing.group);
    svg.appendChild(secondRing.group);

    var dial = centralDial();
    svg.appendChild(dial.group);
    dial.hit.addEventListener("click", function (event) {
      event.stopPropagation();
      toggleShijiVariant();
    });

    shijiParts = {
      variant: variant,
      minuteRing: minuteRing.group,
      minuteOffset: orbit ? minuteRadius - minuteTip : 0,
      secondRing: secondRing.group,
      secondOffset: orbit ? secondRadius - secondTip : 0,
      numbers: [minuteRing.numbers, secondRing.numbers],
      hourHand: dial.hourHand,
      minuteHand: dial.minuteHand,
      secondHand: dial.secondHand,
      digital: dial.digital
    };
    applyShijiOptions();
  }

  function updateShiji(now) {
    if (!shijiParts) {
      return;
    }
    var h = now.getHours();
    var m = now.getMinutes();
    var s = now.getSeconds() + now.getMilliseconds() / 1000;
    var displayHour = settings.use24h ? h : (h % 12 || 12);
    var hourAngle = ((h % 12) + m / 60 + s / 3600) * 30;
    var minuteAngle = (m + s / 60) * 6;
    var secondAngle = s * 6;
    function moveScale(group, angle, offset) {
      var radians = angle * Math.PI / 180;
      // Place the wheel center behind the hand so its near rim meets the tip.
      var x = 200 - Math.sin(radians) * offset;
      var y = 200 + Math.cos(radians) * offset;
      // The descending scale sweeps past the hand at one unit per time step.
      group.setAttribute("transform", "translate(" + x + " " + y + ") rotate(" + (2 * angle) + ")");
    }
    moveScale(shijiParts.minuteRing, minuteAngle, shijiParts.minuteOffset);
    moveScale(shijiParts.secondRing, secondAngle, shijiParts.secondOffset);
    shijiParts.hourHand.setAttribute("transform", "rotate(" + hourAngle + " 200 200)");
    shijiParts.minuteHand.setAttribute("transform", "rotate(" + minuteAngle + " 200 200)");
    shijiParts.secondHand.setAttribute("transform", "rotate(" + secondAngle + " 200 200)");
    var digitalTime = displayHour + ":" + pad2(m);
    if (shijiParts.digital.textContent !== digitalTime) {
      shijiParts.digital.textContent = digitalTime;
    }
  }

  function startShiji() {
    stopShiji();
    var lastFrame = -Infinity;
    function frame(timestamp) {
      if (timestamp - lastFrame >= 30) {
        updateShiji(new Date());
        lastFrame = timestamp;
      }
      shijiTimer = requestAnimationFrame(frame);
    }
    shijiTimer = requestAnimationFrame(frame);
  }

  function stopShiji() {
    if (shijiTimer !== null) {
      cancelAnimationFrame(shijiTimer);
      shijiTimer = null;
    }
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

  function startClock() {
    if (clockTimer) {
      clearTimeout(clockTimer);
    }
    tick(true);
    scheduleTick();
  }

  function scheduleTick() {
    var delay = 1000 - (Date.now() % 1000) + 24;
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
      updateFlipTime(displayHour, m, animateFlip);
      lastFlipKey = flipKey;
    } else if (els.timeText.textContent !== newTime) {
      els.timeText.textContent = newTime;
    }
    var newSec = pad2(s);
    if (els.secondsText.textContent !== newSec) {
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
    var lunar = getLunarInfo(now);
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

  /* ---------- lunar ---------- */

  function chineseDayName(day) {
    var digits = ["", "一", "二", "三", "四", "五", "六", "七", "八", "九", "十"];
    if (day <= 0 || day > 30) {
      return "";
    }
    if (day <= 10) {
      return day === 10 ? "初十" : "初" + digits[day];
    }
    if (day < 20) {
      return "十" + digits[day - 10];
    }
    if (day === 20) {
      return "二十";
    }
    if (day < 30) {
      return "廿" + digits[day - 20];
    }
    return "三十";
  }

  function chineseMonthName(month, isLeap) {
    var names = ["", "正", "二", "三", "四", "五", "六", "七", "八", "九", "十", "冬", "腊"];
    var name = month >= 1 && month <= 12 ? names[month] + "月" : "";
    return (isLeap ? "闰" : "") + name;
  }

  function parseMonthNumber(name) {
    var clean = String(name || "").replace(/^闰/, "");
    var map = {
      "正月": 1, "一月": 1,
      "二月": 2, "三月": 3, "四月": 4, "五月": 5, "六月": 6,
      "七月": 7, "八月": 8, "九月": 9, "十月": 10,
      "冬月": 11, "十一月": 11, "腊月": 12, "十二月": 12
    };
    if (map[clean]) {
      return map[clean];
    }
    var match = clean.match(/[0-9]+/);
    return match ? Number(match[0]) : 0;
  }

  function parseDayNumber(value) {
    if (typeof value === "number") {
      return value;
    }
    var text = String(value || "");
    if (/^\d+$/.test(text)) {
      return Number(text);
    }
    var map = {
      "初一": 1, "初二": 2, "初三": 3, "初四": 4, "初五": 5,
      "初六": 6, "初七": 7, "初八": 8, "初九": 9, "初十": 10,
      "十一": 11, "十二": 12, "十三": 13, "十四": 14, "十五": 15,
      "十六": 16, "十七": 17, "十八": 18, "十九": 19, "二十": 20,
      "廿一": 21, "廿二": 22, "廿三": 23, "廿四": 24, "廿五": 25,
      "廿六": 26, "廿七": 27, "廿八": 28, "廿九": 29, "三十": 30
    };
    return map[text] || 0;
  }

  function ganzhiForYear(year) {
    var stems = "甲乙丙丁戊己庚辛壬癸";
    var branches = "子丑寅卯辰巳午未申酉戌亥";
    var zodiacs = "鼠牛虎兔龙蛇马羊猴鸡狗猪";
    var stem = stems[((year - 4) % 10 + 10) % 10];
    var branch = branches[((year - 4) % 12 + 12) % 12];
    var zodiac = zodiacs[((year - 4) % 12 + 12) % 12];
    return { name: stem + branch, zodiac: zodiac };
  }

  function lunarFestival(month, day, date) {
    if (month === 1 && day === 1) { return "春节"; }
    if (month === 1 && day === 15) { return "元宵"; }
    if (month === 5 && day === 5) { return "端午"; }
    if (month === 7 && day === 7) { return "七夕"; }
    if (month === 8 && day === 15) { return "中秋"; }
    if (month === 9 && day === 9) { return "重阳"; }
    if (month === 12 && day === 8) { return "腊八"; }
    if (month === 12 && day >= 29) {
      var next = new Date(date.getTime() + 86400000);
      var nextLunar = getLunarInfo(next);
      if (nextLunar && nextLunar.month === 1 && nextLunar.day === 1) {
        return "除夕";
      }
    }
    return "";
  }

  function getLunarInfo(date) {
    var result = null;

    try {
      if (window.Intl && Intl.DateTimeFormat) {
        var formatter = new Intl.DateTimeFormat("zh-CN-u-ca-chinese", {
          year: "numeric",
          month: "long",
          day: "numeric"
        });
        var parts = formatter.formatToParts(date);
        var monthName = "";
        var dayValue = "";
        var yearName = "";
        parts.forEach(function (part) {
          if (part.type === "month") { monthName = part.value; }
          if (part.type === "day") { dayValue = part.value; }
          if (part.type === "yearName") { yearName = part.value; }
        });
        var day = parseDayNumber(dayValue);
        var month = parseMonthNumber(monthName);
        if (month && day) {
          result = {
            month: month,
            day: day,
            isLeap: String(monthName).indexOf("闰") === 0,
            monthName: monthName,
            dayName: chineseDayName(day),
            yearName: yearName
          };
        }
      }
    } catch (e) {
      result = null;
    }

    if (!result && window.JingshiLunar && window.JingshiLunar.solarToLunar) {
      var lunar = window.JingshiLunar.solarToLunar(
        date.getFullYear(),
        date.getMonth() + 1,
        date.getDate()
      );
      if (lunar) {
        result = {
          month: lunar.month,
          day: lunar.day,
          isLeap: lunar.isLeap,
          monthName: chineseMonthName(lunar.month, lunar.isLeap),
          dayName: chineseDayName(lunar.day),
          yearName: ""
        };
      }
    }

    if (!result) {
      return null;
    }

    if (!result.yearName) {
      result.yearName = "";
    }
    if (!result.monthName) {
      result.monthName = chineseMonthName(result.month, result.isLeap);
    }
    if (!result.dayName) {
      result.dayName = chineseDayName(result.day);
    }
    if (!result.yearName) {
      var lunarYear = date.getFullYear();
      var fallback = window.JingshiLunar && window.JingshiLunar.solarToLunar(
        date.getFullYear(), date.getMonth() + 1, date.getDate()
      );
      if (fallback) {
        lunarYear = fallback.year;
      }
      gz = ganzhiForYear(lunarYear);
      result.yearName = gz.name;
      result.zodiac = gz.zodiac;
    } else {
      var branch = result.yearName.charAt(1);
      var branchIndex = "子丑寅卯辰巳午未申酉戌亥".indexOf(branch);
      result.zodiac = branchIndex >= 0 ? "鼠牛虎兔龙蛇马羊猴鸡狗猪".charAt(branchIndex) : "";
    }
    if (!result.isLeap) {
      result.festival = lunarFestival(result.month, result.day, date);
    } else {
      result.festival = "";
    }
    return result;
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
            if (settings.showWeather) { fetchWeather(false); }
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
        els.closeBtn.focus({ preventScroll: true });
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
    if (burnTimer) {
      clearInterval(burnTimer);
      burnTimer = null;
    }
    if (!settings.burnIn) {
      document.documentElement.style.setProperty("--shift-x", "0px");
      document.documentElement.style.setProperty("--shift-y", "0px");
      return;
    }
    applyDrift();
    burnTimer = setInterval(applyDrift, 60000);
  }

  function applyDrift() {
    var n = Math.floor(Date.now() / 60000);
    var x = ((n * 7) % 5) - 2;
    var y = ((n * 3) % 5) - 2;
    document.documentElement.style.setProperty("--shift-x", x + "px");
    document.documentElement.style.setProperty("--shift-y", y + "px");
  }

  /* ---------- weather ---------- */

  function cityKey(city) {
    return Number(city.lat).toFixed(3) + "," + Number(city.lon).toFixed(3);
  }

  function weatherPlaceLabel(city) {
    var name = city.name || "未设置";
    var region = city.source === "default" ? "" : city.admin1 || "";
    return region && name.indexOf(region) < 0 && region.indexOf(name) < 0
      ? region + " · " + name : name;
  }

  function resolveWeatherPlace(city, freshLocation) {
    if (window.ShiJingWindows && typeof window.resolveDesktopWeatherPlace === "function") {
      if (!freshLocation) { return; }
      locatingPlace = city;
      window.resolveDesktopWeatherPlace(++placeRequestId, city.lat, city.lon);
      return;
    }
    if (!window.Android || !window.Android.resolveWeatherPlace) { return; }
    locatingPlace = city;
    window.Android.resolveWeatherPlace(++placeRequestId, city.lat, city.lon);
  }

  window.onWeatherPlace = function (id, name, cityName) {
    if (id !== placeRequestId || settings.city !== locatingPlace) { return; }
    locatingPlace = null;
    if (!name) {
      if (window.ShiJingWindows) { toast("暂未查到地名，可在天气设置中搜索城市或区县"); }
      return;
    }
    settings.city.name = name;
    settings.city.admin1 = cityName || "";
    persistNow();
    renderCity();
  };

  function renderCity() {
    var city = settings.city || DEFAULTS.city;
    els.cityName.textContent = city.name || "未设置";
    els.weatherCity.textContent = weatherPlaceLabel(city);
    els.weatherCity.title = weatherPlaceLabel(city);
    var source = city.source === "geo" ? "已定位" : (city.source === "search" ? "已选择" : "默认城市");
    var region = city.admin1 && city.admin1 !== city.name ? city.admin1 : "";
    els.citySub.textContent = [region, source].filter(Boolean).join(" · ");
  }

  function loadWeatherCache() {
    try {
      var cached = JSON.parse(localStorage.getItem(WEATHER_KEY) || "null");
      if (cached && cached.key === cityKey(settings.city) && cached.data) {
        weather = cached.data;
        weather.key = cached.key;
        renderWeather();
      }
    } catch (e) { /* noop */ }
  }

  function fetchWeather(force) {
    if (!settings.showWeather || !settings.city) {
      return;
    }
    var key = cityKey(settings.city);
    if (!force && weather && weather.key === key && Date.now() - (weather.ts || 0) < 15 * 60 * 1000) {
      renderWeather();
      return;
    }
    if (!force && Date.now() - lastWeatherFetch < 30000) {
      return;
    }

    lastWeatherFetch = Date.now();
    var requestId = ++weatherRequestId;
    var city = settings.city;
    var url = "https://api.open-meteo.com/v1/forecast?latitude=" +
      encodeURIComponent(city.lat) + "&longitude=" + encodeURIComponent(city.lon) +
      "&current=temperature_2m,relative_humidity_2m,apparent_temperature,is_day,precipitation,weather_code,wind_speed_10m" +
      "&daily=weather_code,temperature_2m_max,temperature_2m_min&timezone=auto&forecast_days=1";

    var controller = null;
    var timeout = null;
    try {
      controller = new AbortController();
      timeout = setTimeout(function () { controller.abort(); }, 12000);
    } catch (e) { /* noop */ }

    var options = { cache: "no-store" };
    if (controller) {
      options.signal = controller.signal;
    }

    if (!weather || weather.key !== key) {
      els.weatherTemp.textContent = "--°";
      els.weatherDesc.textContent = "更新中";
      els.weatherRange.textContent = "";
      els.weatherCity.textContent = weatherPlaceLabel(city);
    }

    fetch(url, options)
      .then(function (response) {
        if (!response.ok) {
          throw new Error("HTTP " + response.status);
        }
        return response.json();
      })
      .then(function (data) {
        if (requestId !== weatherRequestId) {
          return;
        }
        if (!data || !data.current || !data.daily) {
          throw new Error("bad weather data");
        }
        var temp = Number(data.current.temperature_2m);
        if (!isFinite(temp)) {
          throw new Error("bad temperature");
        }
        var maxTemp = Number(data.daily.temperature_2m_max && data.daily.temperature_2m_max[0]);
        var minTemp = Number(data.daily.temperature_2m_min && data.daily.temperature_2m_min[0]);
        var code = Number(data.current.weather_code);
        var info = weatherInfo(code);
        var current = {
          key: key,
          temp: Math.round(temp),
          feels: Math.round(Number(data.current.apparent_temperature)),
          humidity: Math.round(Number(data.current.relative_humidity_2m)),
          wind: Math.round(Number(data.current.wind_speed_10m)),
          isDay: Number(data.current.is_day) === 1,
          code: code,
          desc: info.desc,
          icon: info.icon,
          max: isFinite(maxTemp) ? Math.round(maxTemp) : Math.round(temp),
          min: isFinite(minTemp) ? Math.round(minTemp) : Math.round(temp),
          ts: Date.now()
        };
        weather = current;
        renderWeather();
        try {
          localStorage.setItem(WEATHER_KEY, JSON.stringify({ key: key, data: current }));
        } catch (e) { /* noop */ }
      })
      .catch(function () {
        if (requestId !== weatherRequestId) {
          return;
        }
        if (!weather || weather.key !== key) {
          els.weatherTemp.textContent = "--°";
          els.weatherDesc.textContent = "天气暂不可用";
          els.weatherRange.textContent = "";
          els.weatherCity.textContent = weatherPlaceLabel(city);
        }
      })
      .finally(function () {
        if (timeout) {
          clearTimeout(timeout);
        }
      });
  }

  function renderWeather() {
    if (!weather) {
      return;
    }
    els.weatherTemp.textContent = weather.temp + "°";
    els.weatherDesc.textContent = weather.desc;
    els.weatherCity.textContent = weatherPlaceLabel(settings.city);
    els.weatherRange.textContent = "↑" + weather.max + "°  ↓" + weather.min + "°";
    els.weatherIcon.innerHTML = weatherSvg(weather.icon, weather.isDay);
  }

  function weatherInfo(code) {
    var map = {
      0: ["晴", "clear"],
      1: ["大部晴朗", "partly"],
      2: ["多云", "partly"],
      3: ["阴", "cloud"],
      45: ["有雾", "fog"],
      48: ["雾凇", "fog"],
      51: ["零星毛毛雨", "drizzle"],
      53: ["毛毛雨", "drizzle"],
      55: ["浓毛毛雨", "drizzle"],
      56: ["冻毛毛雨", "sleet"],
      57: ["冻毛毛雨", "sleet"],
      61: ["小雨", "rain"],
      63: ["中雨", "rain"],
      65: ["大雨", "rain"],
      66: ["冻雨", "sleet"],
      67: ["冻雨", "sleet"],
      71: ["小雪", "snow"],
      73: ["中雪", "snow"],
      75: ["大雪", "snow"],
      77: ["雪粒", "snow"],
      80: ["阵雨", "rain"],
      81: ["强阵雨", "rain"],
      82: ["暴雨", "rain"],
      85: ["阵雪", "snow"],
      86: ["强阵雪", "snow"],
      95: ["雷阵雨", "storm"],
      96: ["雷雨伴冰雹", "storm"],
      99: ["强雷暴", "storm"]
    };
    var item = map[code] || ["天气", "cloud"];
    return { desc: item[0], icon: item[1] };
  }

  function weatherSvg(type, isDay) {
    var start = '<svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">';
    var end = "</svg>";
    var sun = '<circle cx="24" cy="24" r="7.4"/><path d="M24 7.8v3.4M24 36.8v3.4M7.8 24h3.4M36.8 24h3.4M12.6 12.6l2.4 2.4M33 33l2.4 2.4M35.4 12.6L33 15M15 33l-2.4 2.4"/>';
    var moon = '<path d="M29.5 9.8a15.2 15.2 0 1 0 8.7 27.4A16.2 16.2 0 1 1 29.5 9.8z"/>';
    var cloud = '<path d="M14.6 35.5a7.4 7.4 0 0 1-.5-14.8 10.2 10.2 0 0 1 19.5-2.5 6.8 6.8 0 0 1 1.7 13.4H14.6z"/>';

    if (type === "clear") {
      return start + (isDay ? sun : moon) + end;
    }
    if (type === "partly") {
      return start +
        '<circle cx="18" cy="18" r="5.2"/>' +
        '<path d="M18 8.5v2.3M7.5 18h2.3M10.6 10.6l1.6 1.6M25.4 10.6l-1.6 1.6"/>' +
        '<path d="M17.5 37.5a6.6 6.6 0 0 1-.5-13.2 9.1 9.1 0 0 1 17.4-2.2 6 6 0 0 1 1.5 11.8H17.5z"/>' +
        end;
    }
    if (type === "cloud") {
      return start + cloud + end;
    }
    if (type === "fog") {
      return start + cloud +
        '<path d="M12 41h24M16 45h16"/>' + end;
    }
    if (type === "drizzle") {
      return start + cloud +
        '<path d="M17 40l-1.5 3M25 40l-1.5 3M33 40l-1.5 3"/>' + end;
    }
    if (type === "rain") {
      return start + cloud +
        '<path d="M15 40l-2 5M24 40l-2 5M33 40l-2 5"/>' + end;
    }
    if (type === "sleet") {
      return start + cloud +
        '<path d="M15 40l-2 5M24 40l-2 5M33 40l-2 5M18 43h.1M27 43h.1"/>' + end;
    }
    if (type === "snow") {
      return start + cloud +
        '<path d="M16 41v4M14.2 42l3.6 2M17.8 42l-3.6 2M25 41v4M23.2 42l3.6 2M26.8 42l-3.6 2M34 41v4M32.2 42l3.6 2M35.8 42l-3.6 2"/>' + end;
    }
    if (type === "storm") {
      return start + cloud +
        '<path d="M26 38l-5 7h5l-2 5 7-8h-5l3-4z" fill="currentColor" stroke="none"/>' + end;
    }
    return start + cloud + end;
  }

  function searchCities() {
    var query = els.citySearch.value.trim();
    if (!query) {
      toast("请输入城市名称");
      return;
    }
    els.citySearchBtn.disabled = true;
    els.citySearchBtn.textContent = "搜索中";
    els.cityResults.innerHTML = '<div class="city-result-empty">正在搜索…</div>';

    fetch("https://geocoding-api.open-meteo.com/v1/search?name=" + encodeURIComponent(query) +
      "&count=6&language=zh&format=json")
      .then(function (response) {
        if (!response.ok) {
          throw new Error("HTTP " + response.status);
        }
        return response.json();
      })
      .then(function (data) {
        var results = (data && data.results) || [];
        els.cityResults.innerHTML = "";
        if (results.length === 0) {
          els.cityResults.innerHTML = '<div class="city-result-empty">没有找到这个城市，换个名称试试</div>';
          return;
        }
        results.forEach(function (item) {
          var button = document.createElement("button");
          button.type = "button";
          button.className = "city-result";
          var name = document.createElement("span");
          name.textContent = item.name;
          var meta = document.createElement("small");
          meta.textContent = [item.admin1, item.country].filter(Boolean).join(" · ");
          button.appendChild(name);
          button.appendChild(meta);
          button.addEventListener("click", function () {
            settings.city = {
              name: item.name,
              lat: Number(item.latitude),
              lon: Number(item.longitude),
              admin1: item.admin1 || "",
              source: "search"
            };
            persistNow();
            renderCity();
            els.cityResults.innerHTML = "";
            els.citySearch.value = "";
            fetchWeather(true);
            toast("已切换到 " + item.name);
          });
          els.cityResults.appendChild(button);
        });
      })
      .catch(function () {
        els.cityResults.innerHTML = '<div class="city-result-empty">搜索失败，请检查网络</div>';
      })
      .finally(function () {
        els.citySearchBtn.disabled = false;
        els.citySearchBtn.textContent = "搜索";
      });
  }

  function useCurrentLocation() {
    if (!navigator.geolocation) {
      toast("此设备不支持定位，请手动搜索城市");
      return;
    }
    els.locBtn.disabled = true;
    els.locBtn.textContent = "定位中…";
    navigator.geolocation.getCurrentPosition(function (position) {
      settings.city = {
        name: "当前位置",
        lat: Number(position.coords.latitude),
        lon: Number(position.coords.longitude),
        admin1: "",
        source: "geo"
      };
      persistNow();
      renderCity();
      fetchWeather(true);
      els.locBtn.disabled = false;
      els.locBtn.textContent = "使用当前位置";
      resolveWeatherPlace(settings.city, true);
      toast("已使用当前位置");
    }, function (error) {
      els.locBtn.disabled = false;
      els.locBtn.textContent = "使用当前位置";
      var message = error && error.code === 1 ? "定位权限未开启，请在系统设置中允许" : "定位失败，请手动搜索城市";
      toast(message);
    }, { enableHighAccuracy: false, timeout: 12000, maximumAge: 600000 });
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
            localStorage.setItem(IMAGE_KEY, data);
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
          els.weatherBlock.classList.toggle("off", !settings.showWeather);
          if (settings.showWeather) {
            loadWeatherCache();
            fetchWeather(false);
          }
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
          applyShiji();
          if (settings.shijiEnabled) {
            toast("时迹表盘已开启");
          }
        } else if (key.indexOf("shiji") === 0) {
          applyShijiOptions();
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
        settings.shijiVariant = button.getAttribute("data-shiji-variant");
        applyShijiVariant(true);
        persistNow();
        toast(settings.shijiVariant === "orbit" ? "时迹：环绕双盘" : "时迹：同心双环");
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
      try {
        localStorage.removeItem(IMAGE_KEY);
      } catch (e) { /* noop */ }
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

    els.citySearchBtn.addEventListener("click", searchCities);
    els.citySearch.addEventListener("keydown", function (event) {
      if (event.key === "Enter") {
        event.preventDefault();
        searchCities();
      }
    });
    els.locBtn.addEventListener("click", useCurrentLocation);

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
        try { localStorage.removeItem(IMAGE_KEY); } catch (e) { /* noop */ }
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

    document.addEventListener("visibilitychange", function () {
      if (!document.hidden) {
        tick(true);
        fetchWeather(false);
        if (window.Android && window.Android.keepAwake) {
          try { window.Android.keepAwake(settings.keepAwake); } catch (e) { /* noop */ }
        }
      } else {
        persistNow();
      }
    });

    window.addEventListener("pagehide", persistNow);
    window.addEventListener("online", function () {
      fetchWeather(true);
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
    tick(true);
    applyBrightness();
    if (window.Android && window.Android.keepAwake) {
      try { window.Android.keepAwake(settings.keepAwake); } catch (e) { /* noop */ }
    }
    fetchWeather(false);
  };

  window.onAppPause = function () {
    persistNow();
  };

  setInterval(function () {
    fetchWeather(false);
  }, 20 * 60 * 1000);

  init();
})();

