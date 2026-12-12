(function () {
  "use strict";

  var STORE_KEY = "jingshi.settings.v1";
  var IMAGE_KEY = "jingshi.background.image.v1";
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
    if (!Number.isFinite(merged.city.lat) || Math.abs(merged.city.lat) > 90 ||
        !Number.isFinite(merged.city.lon) || Math.abs(merged.city.lon) > 180 ||
        typeof merged.city.name !== "string" || typeof merged.city.admin1 !== "string") {
      merged.city = Object.assign({}, DEFAULTS.city);
    }
    merged.todos = Array.isArray(raw.todos) ? raw.todos.filter(isValidTodo) : [];

    if (!Object.prototype.hasOwnProperty.call(PRESETS, merged.background.preset)) {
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

  function open(notify) {
    var settings = loadSettings();
    var pending = null;
    var lastSaved;

    function save() {
      clearTimeout(pending);
      pending = null;
      try {
        var data = JSON.stringify(settings);
        if (data !== lastSaved) {
          localStorage.setItem(STORE_KEY, data);
          lastSaved = data;
        }
      } catch (error) {
        notify("保存失败：本地存储空间不足");
      }
    }

    function scheduleSave(delay) {
      clearTimeout(pending);
      pending = setTimeout(save, typeof delay === "number" ? delay : 120);
    }

    return { settings: settings, save: save, scheduleSave: scheduleSave };
  }

  window.ShiJingSettings = {
    open: open, defaults: DEFAULTS, presets: PRESETS,
    loadImage: loadImageData,
    saveImage: function (data) { localStorage.setItem(IMAGE_KEY, data); },
    clearImage: function () { try { localStorage.removeItem(IMAGE_KEY); } catch (e) {} }
  };
})();
