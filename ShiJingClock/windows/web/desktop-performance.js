(function () {
  "use strict";

  var preference = "shijing.windows.performanceDetails";
  var clockPreference = "shijing.windows.performanceClockDetails";
  var metricPreference = "shijing.windows.performanceMetrics";
  var overlayPreference = "shijing.windows.performanceOverlay";
  var overlayMetricPreference = "shijing.windows.performanceOverlayMetrics";
  var foregroundFpsPreference = "shijing.windows.foregroundFrameTracking";
  var metrics = [
    ["cpu", "处理器（CPU）"], ["gpu", "显卡（GPU）"], ["memory", "内存"],
    ["fps", "实时帧率（FPS）"], ["disk", "磁盘"], ["network", "网络"], ["battery", "无线设备电量"]
  ];
  var selected = {};
  var overlaySelected = {};
  var historyLength = 120000;
  var history = [];
  var ui;
  var detailed = false;
  var clockDetails = false;
  var latestPoint = null;

  function node(tag, className, text) {
    var element = document.createElement(tag);
    if (className) element.className = className;
    if (text) element.textContent = text;
    return element;
  }

  function shareButton(bridge, title, hint, mode) {
    var button = node("button", "pc-share-option");
    button.type = "button";
    button.append(node("strong", "", title), node("small", "", hint));
    button.addEventListener("click", function () { bridge.openDesktopSharingMode(mode); });
    return button;
  }

  function switchRow(id, title, hint, checked, onChange) {
    var label = node("label", "switch-row");
    var copy = node("span", "switch-copy");
    copy.appendChild(node("b", "", title));
    if (hint) copy.appendChild(node("small", "", hint));
    var toggle = node("input");
    toggle.type = "checkbox";
    toggle.id = id;
    toggle.setAttribute("role", "switch");
    toggle.checked = checked;
    var indicator = node("span", "switch");
    indicator.setAttribute("aria-hidden", "true");
    label.append(copy, toggle, indicator);
    toggle.addEventListener("change", function () { onChange(toggle.checked); });
    return label;
  }

  function read(key) {
    try { return localStorage.getItem(key); }
    catch (error) { return null; }
  }

  function save(key, value) {
    try { localStorage.setItem(key, value); }
    catch (error) { /* Settings can still be used for this session. */ }
  }

  function refresh() {
    if (window.ShiJingPerformance) window.ShiJingPerformance.refresh();
  }

  function syncOverlayMetrics(bridge) {
    var keys = metrics.filter(function (metric) { return overlaySelected[metric[0]]; })
      .map(function (metric) { return metric[0]; });
    bridge.setPerformanceOverlayMetrics(keys.join(","));
  }

  function restoreMetrics(key, defaults) {
    var settings;
    try { settings = JSON.parse(read(key)) || {}; }
    catch (error) { settings = {}; }
    var result = {};
    metrics.forEach(function (metric) {
      var id = metric[0];
      result[id] = typeof settings[id] === "boolean" ? settings[id] : defaults.includes(id);
    });
    return result;
  }

  function metricSwitches(prefix, selection, onChange) {
    var toggles = node("div", "pc-metric-switches");
    metrics.forEach(function (metric) {
      var id = metric[0];
      toggles.appendChild(switchRow(prefix + id, metric[1], "", selection[id], function (checked) {
        selection[id] = checked;
        onChange();
      }));
    });
    return toggles;
  }

  function metricEnabled(key) { return selected[key] !== false; }

  function mount(page, bridge) {
    if (ui) return;
    detailed = read(preference) === "true";
    clockDetails = read(clockPreference) === "true";
    selected = restoreMetrics(metricPreference, metrics.map(function (metric) { return metric[0]; }));
    var stylesheet = node("link");
    stylesheet.rel = "stylesheet";
    stylesheet.href = new URL("desktop-performance.css", location.href);
    document.head.appendChild(stylesheet);

    var share = node("div", "section");
    share.appendChild(node("h3", "section-title", "手机连接"));
    var choices = node("div", "pc-share-options");
    choices.append(
      shareButton(bridge, "USB 有线连接", "数据线、USB 调试与 ADB", "usb"),
      shareButton(bridge, "Wi-Fi 无线连接", "同一局域网内配对", "wifi")
    );
    share.appendChild(choices);
    page.insertBefore(share, page.firstElementChild);

    var details = document.getElementById("pcDetails");
    var selection = node("div", "section pc-display-settings");
    selection.appendChild(node("h3", "section-title", "显示项目"));
    selection.appendChild(metricSwitches("pcMetric-", selected, function () {
      save(metricPreference, JSON.stringify(selected));
      refresh();
    }));
    var foregroundSwitch = null;
    var foregroundStatus = null;
    if (typeof bridge.setForegroundFrameTracking === "function") {
      var foreground = read(foregroundFpsPreference) !== "false";
      var foregroundRow = switchRow("pcForegroundFpsSwitch", "前台应用帧率（PresentMon）",
        "开启后切换到游戏或应用查看帧率。关闭后只采集桌面合成帧率。", foreground, function (checked) {
          save(foregroundFpsPreference, String(checked));
          bridge.setForegroundFrameTracking(checked);
          foregroundStatus.hidden = !checked;
          foregroundStatus.textContent = checked ? "准备采集前台应用帧率…" : "";
        });
      foregroundSwitch = foregroundRow.querySelector("input");
      foregroundStatus = node("p", "hint pc-foreground-fps-status");
      foregroundStatus.id = "pcForegroundFpsStatus";
      foregroundStatus.setAttribute("role", "status");
      foregroundStatus.hidden = true;
      foregroundSwitch.setAttribute("aria-describedby", foregroundStatus.id);
      selection.append(foregroundRow, foregroundStatus);
      bridge.setForegroundFrameTracking(foreground);
    }
    page.insertBefore(selection, details);

    var display = node("div", "section pc-display-settings");
    display.append(node("h3", "section-title", "显示位置"),
      switchRow("pcDesktopDetailsSwitch", "详细性能监测", "在此页显示实时曲线与硬件数据", detailed, function (checked) {
        detailed = checked;
        save(preference, String(detailed));
        updateDetails();
      }),
      switchRow("pcDesktopClockSwitch", "时钟页显示详情", "在时钟下方显示所选指标和实时曲线", clockDetails, function (checked) {
        clockDetails = checked;
        save(clockPreference, String(clockDetails));
        updateDetails();
      })
    );
    page.insertBefore(display, details);
    if (typeof bridge.setPerformanceOverlay === "function" && typeof bridge.setPerformanceOverlayMetrics === "function") {
      mountOverlay(page, details, bridge);
    }

    var settingsCharts = chartPanel("pcDesktopCharts");
    var battery = node("div", "section pc-settings-battery");
    battery.id = "pcDesktopBattery";
    battery.hidden = true;
    page.insertBefore(battery, details);
    page.insertBefore(settingsCharts.root, details);

    var stage = document.getElementById("clockStage");
    var home = node("section", "pc-home-performance");
    home.id = "pcHomePerformance";
    home.hidden = true;
    home.setAttribute("aria-labelledby", "pcHomePerformanceTitle");
    home.tabIndex = 0;
    ["pointerdown", "click"].forEach(function (event) {
      home.addEventListener(event, function (interaction) { interaction.stopPropagation(); });
    });
    var homeHead = node("header", "pc-home-performance-head");
    var title = node("h2", "", "本机性能");
    title.id = "pcHomePerformanceTitle";
    var hardwareButton = node("button", "pc-home-hardware-toggle", "硬件详情");
    hardwareButton.type = "button";
    hardwareButton.setAttribute("aria-expanded", "false");
    hardwareButton.setAttribute("aria-controls", "pcHomeDetails");
    hardwareButton.hidden = true;
    homeHead.append(title, hardwareButton);
    var clockCharts = chartPanel("pcHomeCharts", true);
    var clockData = node("div", "pc-home-data");
    clockData.id = "pcHomeDetails";
    clockData.hidden = true;
    hardwareButton.addEventListener("click", function () {
      clockData.hidden = !clockData.hidden;
      hardwareButton.setAttribute("aria-expanded", String(!clockData.hidden));
      hardwareButton.textContent = clockData.hidden ? "硬件详情" : "收起详情";
      if (!clockData.hidden) refresh();
    });
    home.append(homeHead, clockData, clockCharts.root);
    stage.insertBefore(home, document.getElementById("footerHint"));
    ui = {
      stage: stage, home: home, hardwareButton: hardwareButton, clockData: clockData,
      settingsCharts: settingsCharts, clockCharts: clockCharts,
      foregroundSwitch: foregroundSwitch, foregroundStatus: foregroundStatus
    };

    var observer = new ResizeObserver(drawVisible);
    settingsCharts.charts.concat(clockCharts.charts).forEach(function (item) { observer.observe(item.canvas); });
    refresh();
  }

  function mountOverlay(page, before, bridge) {
    var enabled = read(overlayPreference) === "true";
    overlaySelected = restoreMetrics(overlayMetricPreference, ["cpu", "memory", "fps"]);
    var section = node("div", "section pc-display-settings");
    var toggle = switchRow("pcDesktopOverlaySwitch", "性能悬浮窗", "在桌面上置顶显示所选指标", enabled, function (checked) {
      save(overlayPreference, String(checked));
      syncOverlayMetrics(bridge);
      bridge.setPerformanceOverlay(checked);
    });
    var options = metricSwitches("pcOverlayMetric-", overlaySelected, function () {
      save(overlayMetricPreference, JSON.stringify(overlaySelected));
      syncOverlayMetrics(bridge);
    });
    var heading = node("h3", "section-title pc-overlay-content-label", "悬浮窗内容");
    heading.id = "pcOverlayContentTitle";
    options.setAttribute("role", "group");
    options.setAttribute("aria-labelledby", heading.id);
    section.append(toggle, heading, options);
    page.insertBefore(section, before);
    window.onPerformanceOverlayClosed = function () {
      toggle.querySelector("input").checked = false;
      save(overlayPreference, "false");
    };
    syncOverlayMetrics(bridge);
    bridge.setPerformanceOverlay(enabled);
  }

  function updateDetails() {
    if (!detailed && !clockDetails) clear();
    refresh();
  }

  function chartPanel(id, separate) {
    var panel = node("div", "pc-chart-display");
    panel.id = id;
    panel.hidden = true;
    var waiting = node("p", "hint pc-chart-waiting");
    waiting.setAttribute("role", "status");
    var cpu = ["cpu", "CPU", "#9ee5bb", "cpu"];
    var gpu = ["gpu", "GPU", "#8ccafb", "gpu"];
    var memory = ["memory", "内存", "#f6c984", "memory"];
    var fps = ["fps", "当前", "#f7ab8c", "fps"];
    var receive = ["receive", "接收", "#9ee5bb", "network"];
    var send = ["send", "发送", "#c1adfc", "network"];
    var read = ["read", "读取", "#8ccafb", "disk"];
    var write = ["write", "写入", "#f6c984", "disk"];
    var charts = separate ? [
      ["CPU 占用率", cpu, "percent"],
      ["GPU 占用率", gpu, "percent"],
      ["内存占用率", memory, "percent"],
      ["实时帧率", fps, "fps"],
      ["网络接收", receive, "rate"],
      ["网络发送", send, "rate"],
      ["磁盘读取", read, "rate"],
      ["磁盘写入", write, "rate"]
    ].map(function (item) { return chart(item[0], [item[1]], item[2], true); }) : [
      chart("占用率", [cpu, gpu, memory], "percent"),
      chart("实时帧率", [fps], "fps"),
      chart("网络速率", [receive, send], "rate"),
      chart("磁盘速率", [read, write], "rate")
    ];
    panel.appendChild(waiting);
    charts.forEach(function (item) { panel.appendChild(item.root); });
    var battery = null;
    if (separate) {
      var batteryCard = node("section", "pc-home-battery");
      batteryCard.id = "pcHomeBattery";
      batteryCard.hidden = true;
      var batteryHead = node("header", "pc-home-card-head");
      var batteryValue = node("strong", "pc-home-card-value", "—");
      var batterySource = node("small", "pc-home-card-source");
      batteryHead.append(node("h3", "", "无线设备电量"), batteryValue);
      batteryCard.append(batteryHead, batterySource);
      panel.appendChild(batteryCard);
      battery = { root: batteryCard, value: batteryValue, source: batterySource };
    }
    return { root: panel, waiting: waiting, charts: charts, battery: battery };
  }

  function chart(title, lines, unit, homeCard) {
    var root = node("section", "pc-live-chart");
    root.hidden = true;
    var canvas = node("canvas");
    canvas.setAttribute("role", "img");
    var legend = node("div", "pc-chart-legend");
    var series = lines.map(function (line) {
      var item = node("span");
      var swatch = node("i", "pc-chart-swatch");
      swatch.style.backgroundColor = line[2];
      var prefix = lines.length === 1 ? "" : line[1] + " ";
      var current = node(homeCard ? "strong" : "b", homeCard ? "pc-home-card-value" : "", prefix + "—");
      item.append(swatch, current);
      legend.appendChild(item);
      return { key: line[0], prefix: prefix, color: line[2], group: line[3], current: current, item: item };
    });
    var heading = node("h3", "", title);
    var source = null;
    if (homeCard) {
      var header = node("header", "pc-home-card-head");
      header.append(heading, legend);
      root.appendChild(header);
    } else {
      root.append(heading, legend);
    }
    if (unit === "fps") {
      if (homeCard) root.classList.add("pc-home-fps");
      source = node("small", homeCard ? "pc-home-card-source" : "pc-chart-source");
      root.appendChild(source);
    }
    root.appendChild(canvas);
    return { root: root, canvas: canvas, title: title, series: series, unit: unit, homeCard: homeCard, source: source };
  }

  function record(point) {
    if (!detailed && !clockDetails) return;
    var time = performance.now();
    if (point || history.length) history.push({ time: time, data: point || window.ShiJingMetrics.values(null) });
    while (history.length && (history[0].time < time - historyLength || history.length > 96)) history.shift();
  }

  function clear() { history.length = 0; }

  function rate(value) {
    if (value < 1024) return Math.round(value) + " B/s";
    var unit = value >= 1048576 ? " MiB/s" : " KiB/s";
    var scaled = value / (unit === " MiB/s" ? 1048576 : 1024);
    return (scaled >= 10 ? Math.round(scaled) : scaled.toFixed(1)) + unit;
  }

  function renderClockBattery(card, sample) {
    card.root.hidden = !sample || !metricEnabled("battery");
    if (card.root.hidden) return;
    var battery = window.ShiJingMetrics.lowestBattery(sample.wirelessDevices);
    card.value.textContent = battery ? Math.round(battery.percent) + "%" : "—";
    var deviceName = battery && typeof battery.name === "string" ? battery.name : "";
    card.source.textContent = battery && battery.charging === true
      ? (deviceName ? "充电中 · " + deviceName : "充电中") : deviceName;
    card.source.title = card.source.textContent;
  }

  function render(open, enabled, sample, point) {
    if (!ui) return;
    latestPoint = point;
    if (ui.foregroundStatus) {
      var hint = "";
      if (enabled && ui.foregroundSwitch.checked) {
        hint = window.ShiJingMetrics.fpsTrackingHint(point && point.fpsTracking) || "准备采集前台应用帧率…";
        if (point && point.fpsTracking === "permission") {
          hint += "请联系管理员将当前账户加入 Performance Log Users（性能日志用户）组，注销并重新登录 Windows 后再打开时静。";
        }
      } else if (enabled && point && point.fps === null) {
        hint = "暂时没有有效的桌面合成帧数据。";
      }
      if (ui.foregroundStatus.textContent !== hint) ui.foregroundStatus.textContent = hint;
      ui.foregroundStatus.hidden = !hint;
    }
    var showHome = clockDetails && enabled;
    ui.home.hidden = !showHome;
    ui.stage.classList.toggle("pc-home-detailed", showHome);
    var anyMetricSelected = metrics.some(function (item) { return metricEnabled(item[0]); });
    ui.hardwareButton.hidden = !sample || !anyMetricSelected;
    if (showHome) renderClockBattery(ui.clockCharts.battery, sample);
    var chartSelected = metrics.some(function (item) { return item[0] !== "battery" && metricEnabled(item[0]); });
    ui.settingsCharts.root.hidden = !open || !detailed || !chartSelected;
    ui.clockCharts.root.hidden = !showHome || !anyMetricSelected;
    var waiting = !enabled ? "开启本机性能检测后显示实时曲线。" :
      (sample ? "当前没有可绘制的曲线数据。" : "正在采集性能数据…");
    ui.settingsCharts.waiting.textContent = waiting;
    ui.clockCharts.waiting.textContent = waiting;
    drawVisible();
  }

  function drawVisible() {
    if (ui.settingsCharts.root.hidden && ui.clockCharts.root.hidden) return;
    var current = latestPoint || window.ShiJingMetrics.values(null);
    var time = performance.now();
    var points = history.filter(function (point) { return point.time >= time - historyLength; });
    [ui.settingsCharts, ui.clockCharts].forEach(function (display) {
      if (display.root.hidden) return;
      display.charts.forEach(function (item) { draw(item, points, current, time); });
      display.waiting.hidden = (display.battery && !display.battery.root.hidden) ||
        display.charts.some(function (item) { return !item.root.hidden; });
    });
  }

  function draw(chart, points, current, now) {
    chart.series.forEach(function (line) { line.item.hidden = !metricEnabled(line.group); });
    var series = chart.series.filter(function (line) { return metricEnabled(line.group); });
    var hasData = series.some(function (line) {
      return current[line.key] !== null || points.some(function (point) { return point.data[line.key] !== null; });
    });
    chart.root.hidden = !hasData && !(chart.homeCard && series.length && latestPoint);
    chart.canvas.hidden = !hasData;
    if (chart.root.hidden) return;
    function format(value) {
      if (value === null) return "—";
      if (chart.unit === "percent") return Math.round(value) + "%";
      return chart.unit === "fps" ? window.ShiJingMetrics.formatFps(value) : rate(value);
    }
    var status = series.map(function (line) {
      var text = line.prefix + format(current[line.key]);
      line.current.textContent = text;
      return text;
    });
    if (chart.source) {
      var trackingHint = window.ShiJingMetrics.fpsTrackingHint(current.fpsTracking);
      var sourceText = current.fps === null ? "" : current.fpsSource;
      chart.source.textContent = sourceText || (current.fpsTracking === "permission" ? "缺少采集权限" :
        current.fpsTracking === "off" ? "暂无桌面帧数据" : trackingHint);
      chart.source.title = sourceText && trackingHint ? sourceText + " · " + trackingHint : chart.source.textContent;
    }
    if (!hasData) return;
    chart.canvas.setAttribute("aria-label", chart.title + "最近 2 分钟。当前 " + status.join("，"));
    var width = chart.canvas.clientWidth;
    var height = chart.canvas.clientHeight;
    if (width < 100 || height < 50) return;
    var scale = Math.min(window.devicePixelRatio || 1, 3);
    var pixelWidth = Math.round(width * scale), pixelHeight = Math.round(height * scale);
    if (chart.canvas.width !== pixelWidth || chart.canvas.height !== pixelHeight) {
      chart.canvas.width = pixelWidth;
      chart.canvas.height = pixelHeight;
    }
    var ctx = chart.canvas.getContext("2d");
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.clearRect(0, 0, width, height);
    ctx.font = '10px "Microsoft YaHei UI", sans-serif';
    ctx.fillStyle = "#aabbcb";
    var samples = series.map(function (line) {
      var previous = points.map(function (point) { return point.data[line.key]; });
      return Math.max(0, ...previous.filter(Number.isFinite), current[line.key] || 0);
    });
    var max = chart.unit === "percent" ? 100 :
      chart.unit === "fps" ? Math.max(20, Math.ceil(Math.max(...samples) / 20) * 20) :
      Math.pow(2, Math.ceil(Math.log2(Math.max(1024, ...samples))));
    var left = Math.ceil(ctx.measureText(format(max)).width) + 7, right = width - 5;
    var top = 11, bottom = height - 19;
    ctx.textAlign = "right";
    [1, 0.5, 0].forEach(function (line) {
      var y = bottom - (bottom - top) * line;
      ctx.strokeStyle = "rgba(202,222,236,.13)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(left, y);
      ctx.lineTo(right, y);
      ctx.stroke();
      ctx.fillText(format(max * line), left - 4, y + 3);
    });
    ctx.textAlign = "left";
    ctx.fillText(width < 156 ? "−2 分" : "2 分钟前", left, height - 4);
    ctx.textAlign = "right";
    ctx.fillText("现在", right, height - 4);

    series.forEach(function (line) {
      var previous = null;
      ctx.strokeStyle = line.color;
      ctx.fillStyle = line.color;
      ctx.lineWidth = 1.7;
      ctx.beginPath();
      points.forEach(function (point) {
        var value = point.data[line.key];
        if (value === null) { previous = null; return; }
        var x = right - (right - left) * (now - point.time) / historyLength;
        var y = bottom - (bottom - top) * value / max;
        var sameSource = chart.unit !== "fps" || (previous && previous.data.fpsSeries === point.data.fpsSeries);
        if (previous && sameSource && point.time - previous.time <= 8000) ctx.lineTo(x, y);
        else ctx.moveTo(x, y);
        previous = point;
      });
      ctx.stroke();
      if (current[line.key] !== null) {
        ctx.beginPath();
        ctx.arc(right, bottom - (bottom - top) * current[line.key] / max, 2.5, 0, Math.PI * 2);
        ctx.fill();
      }
    });
  }

  window.ShiJingDesktopPerformance = {
    mount: mount, render: render, record: record, clear: clear,
    isDetailed: function () { return detailed; },
    metricEnabled: metricEnabled,
    clockData: function () { return ui && !ui.home.hidden ? ui.clockData : null; }
  };
})();
