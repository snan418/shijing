(function () {
  "use strict";

  var connectionLabels = {
    waiting: "等待电脑连接",
    disconnected: "电脑未连接",
    connected: "电脑已连接",
    unsupported: "请在安卓应用中使用"
  };
  var transportLabels = { usb: "USB", wifi: "Wi-Fi" };
  var modeHints = {
    usb: "通过 USB 数据线连接 Windows 版。",
    wifi: "在同一局域网内，通过配对的 Windows 版连接。",
    auto: "优先使用 USB，USB 不可用时尝试已配对的 Wi-Fi。"
  };

  var els = {};
  var enabled;
  var settingsOpen = false;
  var connectionSettings = { mode: "usb", host: "", hasWifi: false };
  var update = {};
  var metrics = window.ShiJingMetrics;
  var rows = metrics.rows;
  var name = metrics.name;
  var formatFps = metrics.formatFps;
  var fpsSource = metrics.fpsSource;
  var fpsTrackingHint = metrics.fpsTrackingHint;
  var point = null;

  function init(openSettings, notify) {
    [
      "pcSummary", "pcSummaryStatus", "pcSummaryMetrics", "pcSummaryCpu", "pcSummaryGpu",
      "pcSummaryMemory", "pcConnection", "pcConnectionHelp", "pcDetails", "pcSetup",
      "pcPairing", "pcPairingCode", "pcCopyCode", "pcMonitoringSwitch",
      "pcLinkForm", "pcMode", "pcModeHint", "pcWifiFields", "pcWifiInput", "pcWifiSaved",
      "pcSaveConnection", "pcForgetWifi", "pcLinkFeedback", "pcUsbSetup", "pcWifiSetup"
    ].forEach(function (id) {
      els[id] = document.getElementById(id);
    });
    if (window.ShiJingDesktopPerformance) {
      var fpsSummary = document.createElement("span");
      els.pcSummaryFps = document.createElement("b");
      els.pcSummaryFps.id = "pcSummaryFps";
      els.pcSummaryFpsLabel = document.createTextNode("帧率 ");
      fpsSummary.append(els.pcSummaryFpsLabel, els.pcSummaryFps);
      els.pcSummaryMetrics.appendChild(fpsSummary);
    }
    els.pcSummary.addEventListener("click", openSettings);
    els.pcCopyCode.addEventListener("click", function () {
      try {
        if (window.Android.copyPcMonitorPairingCode() === false) {
          notify("未能复制配对码");
        } else {
          notify("配对码已复制");
        }
      } catch (error) {
        notify("未能复制配对码");
      }
    });
    if (!window.Android || typeof window.Android.setPcMonitoring !== "function") {
      els.pcMonitoringSwitch.disabled = true;
    }
    if (!window.ShiJingWindows && window.Android && typeof window.Android.pcMonitorConnectionSettings === "function"
        && typeof window.Android.savePcMonitorConnection === "function") {
      els.pcLinkForm.hidden = false;
      loadConnectionSettings();
      els.pcMode.addEventListener("change", function () {
        showConnectionFeedback("");
        renderConnectionForm();
        updatePairingCode();
      });
      els.pcLinkForm.addEventListener("submit", function (event) {
        event.preventDefault();
        saveConnection(false);
      });
      els.pcForgetWifi.addEventListener("click", function () { saveConnection(true); });
    }
    window.onPcPerformance = function (payload) {
      if (!enabled || !payload || !Object.prototype.hasOwnProperty.call(connectionLabels, payload.status)) {
        return;
      }
      update = payload;
      point = payload.status === "connected" && payload.sample && typeof payload.sample === "object"
        ? metrics.values(payload.sample) : null;
      if (window.ShiJingDesktopPerformance) {
        window.ShiJingDesktopPerformance.record(point);
      }
      render();
    };
  }

  function setEnabled(next) {
    if (next === enabled) { return; }
    enabled = next;
    if (!enabled && window.ShiJingDesktopPerformance) { window.ShiJingDesktopPerformance.clear(); }
    update = { status: "waiting" };
    point = null;
    if (els.pcMonitoringSwitch.disabled) {
      update.status = "unsupported";
    } else {
      try {
        window.Android.setPcMonitoring(next);
      } catch (error) {
        update.status = "unsupported";
      }
    }
    if (enabled && settingsOpen) { els.pcSetup.open = true; }
    renderConnectionForm();
    updatePairingCode();
    render();
  }

  function setSettingsOpen(next) {
    if (next === settingsOpen) { return; }
    settingsOpen = next;
    if (!els.pcLinkForm.hidden) {
      els.pcWifiInput.value = "";
      showConnectionFeedback("");
      if (settingsOpen) { loadConnectionSettings(); }
    }
    if (settingsOpen && enabled && update.status !== "connected") { els.pcSetup.open = true; }
    renderConnectionForm();
    updatePairingCode();
    render();
  }

  function updatePairingCode() {
    var code = "";
    if (enabled && settingsOpen && els.pcMode.value !== "wifi"
        && window.Android && typeof window.Android.pcMonitorPairingCode === "function") {
      try {
        var candidate = window.Android.pcMonitorPairingCode();
        if (typeof candidate === "string" && /^[0-9a-f]{32}$/i.test(candidate)) { code = candidate; }
      } catch (error) { /* The pairing code remains hidden until the bridge can supply it. */ }
    }
    els.pcPairing.hidden = !code;
    els.pcPairingCode.textContent = code;
    els.pcCopyCode.disabled = !code || !window.Android || typeof window.Android.copyPcMonitorPairingCode !== "function";
  }

  function loadConnectionSettings() {
    try {
      var stored = JSON.parse(window.Android.pcMonitorConnectionSettings());
      if (stored && Object.prototype.hasOwnProperty.call(modeHints, stored.mode)) {
        connectionSettings = {
          mode: stored.mode,
          host: typeof stored.host === "string" ? stored.host.slice(0, 45) : "",
          hasWifi: stored.hasWifi === true
        };
      }
    } catch (error) { /* Keep the last loaded settings if the bridge cannot respond. */ }
    els.pcMode.value = connectionSettings.mode;
  }

  function showConnectionFeedback(message, isError) {
    els.pcLinkFeedback.textContent = message;
    els.pcLinkFeedback.dataset.error = String(!!isError);
    els.pcLinkFeedback.hidden = !message;
  }

  function renderConnectionForm() {
    var mode = els.pcMode.value;
    els.pcModeHint.textContent = modeHints[mode] || "";
    els.pcWifiFields.hidden = mode === "usb";
    els.pcUsbSetup.hidden = mode === "wifi";
    els.pcWifiSetup.hidden = mode === "usb";
    els.pcWifiSaved.hidden = !connectionSettings.hasWifi;
    els.pcWifiSaved.textContent = connectionSettings.hasWifi
      ? "已配对电脑 " + connectionSettings.host + "。留空可继续使用这台电脑。"
      : "";
    els.pcForgetWifi.hidden = !connectionSettings.hasWifi;
    els.pcSaveConnection.textContent = enabled ? "保存并连接" : "保存设置";
  }

  function saveConnection(clearWifi) {
    var mode = clearWifi ? "usb" : els.pcMode.value;
    var pairingText = !clearWifi && mode !== "usb" ? els.pcWifiInput.value.trim() : "";
    if (mode === "wifi" && !connectionSettings.hasWifi && !pairingText) {
      showConnectionFeedback("请粘贴 Windows 版生成的 Wi-Fi 配对信息。", true);
      els.pcWifiInput.focus();
      return;
    }
    var error;
    try {
      error = window.Android.savePcMonitorConnection(mode, pairingText, clearWifi);
    } catch (exception) {
      error = "保存失败，请重试。";
    }
    if (error !== "") {
      showConnectionFeedback(typeof error === "string" ? error : "保存失败，请重试。", true);
      return;
    }
    els.pcWifiInput.value = "";
    loadConnectionSettings();
    renderConnectionForm();
    updatePairingCode();
    if (enabled) { update = { status: "waiting" }; point = null; }
    showConnectionFeedback(clearWifi ? "已忘记 Wi-Fi 配对，连接方式已切换到 USB。" : "连接设置已保存。");
    render();
  }

  function connectionLabel(status) {
    if (window.ShiJingWindows) {
      if (status === "waiting") { return "正在读取本机性能"; }
      if (status === "disconnected") { return "本机性能数据暂不可用"; }
      if (status === "connected") { return "正在监测本机性能"; }
    }
    var transport = transportLabels[update.transport] || transportLabels[connectionSettings.mode];
    if (transport) {
      if (status === "waiting") { return "等待 " + transport + " 连接"; }
      if (status === "disconnected") { return transport + " 未连接"; }
      if (status === "connected") { return transport + " 已连接"; }
    }
    return connectionLabels[status] || "已关闭";
  }

  function render() {
    if (typeof enabled !== "boolean") return;
    var desktop = window.ShiJingDesktopPerformance;
    var shows = desktop ? desktop.metricEnabled : function () { return true; };
    var sample = point ? update.sample : null;
    var status = enabled ? update.status : "off";
    var label = connectionLabel(status);
    var hint = enabled && typeof update.message === "string" ? update.message.slice(0, 160) : "";
    els.pcSummary.hidden = !enabled;
    els.pcSummary.parentNode.classList.toggle("pc-monitoring", enabled);
    var frames = (sample && sample.fps) || {};
    var fps = desktop && shows("fps") ? formatFps(frames.value) : "";
    var showSummaryMetrics = !!sample && (shows("cpu") || shows("gpu") || shows("memory") || !!fps);
    els.pcSummaryStatus.hidden = showSummaryMetrics;
    els.pcSummaryStatus.textContent = sample && !showSummaryMetrics ? "性能检测" : label;
    els.pcSummaryMetrics.hidden = !showSummaryMetrics;
    els.pcSummaryCpu.parentElement.hidden = !shows("cpu");
    els.pcSummaryGpu.parentElement.hidden = !shows("gpu");
    els.pcSummaryMemory.parentElement.hidden = !shows("memory");
    if (els.pcSummaryFps) {
      els.pcSummaryFps.parentElement.hidden = !fps;
      els.pcSummaryFpsLabel.data = frames.source === "dwm" ? "合成帧率 " : "帧率 ";
      els.pcSummaryFps.textContent = fps;
      els.pcSummaryFps.title = fps ? fpsSource(frames) : "";
    }
    if (sample) {
      els.pcSummaryCpu.textContent = percent(point.cpu) || "—";
      els.pcSummaryGpu.textContent = percent(point.gpu) || "—";
      els.pcSummaryMemory.textContent = percent(point.memory) || "—";
    }
    if (els.pcConnection.getAttribute("data-state") !== status) { els.pcConnection.setAttribute("data-state", status); }
    if (els.pcConnection.textContent !== label) { els.pcConnection.textContent = label; }
    els.pcConnectionHelp.hidden = !hint;
    if (els.pcConnectionHelp.textContent !== hint) { els.pcConnectionHelp.textContent = hint; }
    if (desktop) {
      desktop.render(settingsOpen, enabled, sample, point);
      var battery = document.getElementById("pcDesktopBattery");
      if (battery) {
        battery.hidden = !settingsOpen || !sample || !shows("battery");
        battery.textContent = "";
        if (!battery.hidden) renderWirelessDevices(battery, sample);
      }
      var clock = desktop.clockData();
      if (clock) {
        if (sample && !clock.hidden) {
          renderDetails(sample, clock, shows, true);
        } else {
          clock.textContent = "";
        }
      }
    }
    var showDetails = !!sample && settingsOpen && (!desktop || desktop.isDetailed());
    els.pcDetails.hidden = !showDetails;
    if (!showDetails) {
      els.pcDetails.textContent = "";
    } else {
      renderDetails(sample, els.pcDetails, shows, false);
    }
  }

  function numberWithUnit(value, unit) {
    return Number.isFinite(value) ? Math.round(value) + unit : "";
  }

  function percent(value) {
    return metrics.percent(value) !== null ? Math.round(value) + "%" : "";
  }

  function bytes(value) {
    if (!Number.isFinite(value) || value < 0) { return ""; }
    var units = ["B", "KiB", "MiB", "GiB", "TiB", "PiB"];
    var index = 0;
    while (value >= 1024 && index < units.length - 1) {
      value /= 1024;
      index++;
    }
    return (index && value < 100 ? value.toFixed(1) : Math.round(value)) + " " + units[index];
  }

  function byteRate(value) {
    var valueText = bytes(value);
    return valueText ? valueText + "/s" : "";
  }

  function capacity(used, total) {
    var usedText = bytes(used);
    var totalText = bytes(total);
    if (usedText && totalText) { return usedText + " / " + totalText; }
    return usedText || (totalText && "总计 " + totalText);
  }

  function uptime(seconds) {
    if (!Number.isFinite(seconds) || seconds < 0) { return ""; }
    var days = Math.floor(seconds / 86400);
    var hours = Math.floor(seconds / 3600) % 24;
    var minutes = Math.floor(seconds / 60) % 60;
    return (days ? days + " 天 " : "") + (hours ? hours + " 小时 " : "") + minutes + " 分钟";
  }

  function addCard(parent, heading, fields) {
    var available = fields.filter(function (field) { return field[1]; });
    if (!available.length) { return; }
    var card = document.createElement("section");
    card.className = "pc-metric-card";
    var title = document.createElement("h3");
    title.textContent = heading;
    card.appendChild(title);
    var list = document.createElement("dl");
    available.forEach(function (field) {
      var term = document.createElement("dt");
      var value = document.createElement("dd");
      term.textContent = field[0];
      value.textContent = field[1];
      list.appendChild(term);
      list.appendChild(value);
    });
    card.appendChild(list);
    parent.appendChild(card);
    return card;
  }

  function renderWirelessDevices(parent, sample) {
    var readings = rows(sample.wirelessDevices).map(function (device) {
      var level = percent(device.percent);
      return [name(device.name) || "无线设备", level && device.charging === true ? level + " · 充电中" : level];
    }).filter(function (reading) { return reading[1]; });
    var card = addCard(parent, "无线设备电量", readings.length ? readings : [["状态", "未读到可用电量"]]);
    card.classList.add("pc-wireless-card");
  }

  function renderDetails(sample, target, shows, clock) {
    var cards = document.createDocumentFragment();
    var cpu = sample.cpu || {};
    var memory = sample.memory || {};
    var desktop = window.ShiJingDesktopPerformance;
    if (!clock && (!desktop || ["cpu", "gpu", "memory", "disk", "network"].some(shows))) addCard(cards, "电脑", [
      ["设备", name(sample.host)], ["系统", name(sample.os)], ["运行时间", uptime(sample.uptimeSeconds)],
      ["网络延迟", shows("network") ? numberWithUnit(sample.pingMs, " ms") : ""]
    ]);
    if (shows("cpu")) addCard(cards, "处理器", [
      ["型号", name(cpu.name)], ["占用", percent(cpu.percent)], ["温度", numberWithUnit(cpu.temperature, " °C")],
      ["频率", numberWithUnit(cpu.frequencyMhz, " MHz")], ["功耗", numberWithUnit(cpu.powerWatts, " W")]
    ]);
    if (shows("memory")) addCard(cards, "内存", [
      ["占用", percent(memory.percent)], ["已用 / 总量", capacity(memory.usedBytes, memory.totalBytes)]
    ]);
    var frames = sample.fps || {};
    var frameRate = formatFps(frames.value);
    var trackingHint = fpsTrackingHint(sample.fpsTracking);
    if (shows("fps") && (desktop || frameRate || trackingHint)) {
      addCard(cards, "实时帧率", [
        ["帧率", frameRate || "暂无读数"], ["来源", fpsSource(frames)],
        ["采集", sample.fpsTracking === "active" ? "" : trackingHint]
      ]);
    }
    if (shows("gpu")) rows(sample.gpus).forEach(function (gpu, index) {
      addCard(cards, "显卡 " + (index + 1), [
        ["型号", name(gpu.name)], ["占用", percent(gpu.percent)],
        ["温度", numberWithUnit(gpu.temperature, " °C")], ["频率", numberWithUnit(gpu.frequencyMhz, " MHz")],
        ["显存", capacity(gpu.usedBytes, gpu.totalBytes)], ["功耗", numberWithUnit(gpu.powerWatts, " W")],
        ["风扇", percent(gpu.fanPercent)]
      ]);
    });
    if (shows("disk")) rows(sample.disks).forEach(function (disk, index) {
      addCard(cards, "磁盘 " + (name(disk.name) || index + 1), [
        ["空间占用", percent(disk.percent)], ["已用 / 总量", capacity(disk.usedBytes, disk.totalBytes)],
        ["读取", byteRate(disk.readBytesPerSec)], ["写入", byteRate(disk.writeBytesPerSec)]
      ]);
    });
    if (shows("network")) rows(sample.network).forEach(function (adapter, index) {
      addCard(cards, "网络 " + (name(adapter.name) || index + 1), [
        ["接收", byteRate(adapter.receiveBytesPerSec)], ["发送", byteRate(adapter.sendBytesPerSec)]
      ]);
    });
    if (shows("battery") && (clock || (!desktop && rows(sample.wirelessDevices).length))) {
      renderWirelessDevices(cards, sample);
    }
    if (!cards.firstChild) {
      var anyHardware = ["cpu", "gpu", "memory", "disk", "network"].some(shows);
      if (!clock && !anyHardware && shows("battery")) {
        target.textContent = "";
        return;
      }
      var empty = document.createElement("p");
      empty.className = "hint";
      empty.textContent = anyHardware ? "电脑尚未返回可显示的性能数据。" : "未选择显示项目。";
      cards.appendChild(empty);
    }
    target.replaceChildren(cards);
  }

  window.ShiJingPerformance = {
    init: init,
    setEnabled: setEnabled,
    setSettingsOpen: setSettingsOpen,
    formatFps: formatFps,
    fpsSource: fpsSource,
    fpsTrackingHint: fpsTrackingHint,
    refresh: render
  };
})();
