(function () {
  "use strict";

  // The phone summary and Windows history use the same validated numbers.
  // A missing reading is null. A reported zero remains a visible measurement.
  function rows(devices) {
    return Array.isArray(devices) ? devices.slice(0, 32).filter(function (item) {
      return item && typeof item === "object";
    }) : [];
  }

  function name(value) {
    return typeof value === "string" ? value.trim().slice(0, 120) : "";
  }

  function formatFps(value) {
    return Number.isFinite(value) && value >= 0 ? Math.round(value * 10) / 10 + " FPS" : "";
  }

  function sourceLabel(frames) {
    if (frames.source === "presentmon") return "前台应用提交";
    if (frames.source === "dwm") return "桌面合成";
    return name(frames.name);
  }

  function fpsTrackingHint(state) {
    switch (state) {
      case "waiting": return "等待前台应用提交画面。";
      case "self": return "请切换到要测量的游戏或应用。";
      case "legacy": return "旧版电脑端无法验证桌面帧率，请升级到 1.9.1 或更高版本。";
      case "off": return "前台采集已关闭，仅查看桌面合成帧率。";
      case "permission": return "当前 Windows 账户缺少性能日志采集权限。";
      case "unavailable": return "前台应用帧率采集暂不可用。";
      case "active": return "正在读取前台应用提交的帧率。";
      default: return "";
    }
  }

  function percent(value) {
    return Number.isFinite(value) && value >= 0 && value <= 100 ? value : null;
  }

  function nonNegative(value) {
    return Number.isFinite(value) && value >= 0 ? value : null;
  }

  function sum(adapters, key) {
    var total = null;
    adapters.forEach(function (adapter) {
      var value = nonNegative(adapter[key]);
      if (value !== null) { total = (total || 0) + value; }
    });
    return total;
  }

  function values(sample) {
    sample = sample || {};
    var gpus = rows(sample.gpus);
    var loads = gpus.map(function (gpu) { return gpu ? percent(gpu.percent) : null; })
      .filter(function (load) { return load !== null; });
    var adapters = rows(sample.network);
    var disks = rows(sample.disks);
    var fps = sample.fps || {};
    // Older PC builds could derive DWM rates from the polling interval.
    var legacy = fps.source === "dwm" && fps.counter !== "displayed";
    var fpsSource = legacy ? "" : sourceLabel(fps);
    var trackId = typeof fps.trackId === "string" || Number.isFinite(fps.trackId) ? String(fps.trackId) : "";
    return {
      cpu: percent((sample.cpu || {}).percent),
      gpu: loads.length ? Math.max.apply(null, loads) : null,
      memory: percent((sample.memory || {}).percent),
      fps: legacy ? null : nonNegative(fps.value),
      fpsSource: fpsSource,
      fpsSeries: (fps.source || fpsSource) + ":" + trackId,
      fpsTracking: legacy && sample.fpsTracking !== "permission" ? "legacy" : sample.fpsTracking,
      receive: sum(adapters, "receiveBytesPerSec"),
      send: sum(adapters, "sendBytesPerSec"),
      read: sum(disks, "readBytesPerSec"),
      write: sum(disks, "writeBytesPerSec")
    };
  }

  function lowestBattery(devices) {
    return rows(devices).reduce(function (lowest, device) {
      if (percent(device.percent) === null) { return lowest; }
      return !lowest || device.percent < lowest.percent ? device : lowest;
    }, null);
  }

  window.ShiJingMetrics = {
    values: values, rows: rows, name: name, percent: percent, lowestBattery: lowestBattery,
    formatFps: formatFps, fpsSource: sourceLabel, fpsTrackingHint: fpsTrackingHint
  };
})();
