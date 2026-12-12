(function () {
  "use strict";

  var storageKey = "shijing.pomodoro.v1";
  var reminderId = "shijing_pomodoro";
  var phases = { focus: "专注", break: "休息" };
  var permissionMessages = {
    notifications: "允许时静发送通知后，可在后台收到番茄提醒。",
    exact: "允许时静设置闹钟和提醒后，可在后台准时响铃。",
    channel: "请在系统设置中启用日程闹钟通知及声音。"
  };
  var state = load();
  var ui;
  var toast;
  var audio;
  var refreshTimer = null;

  function minutes(value, max, fallback) {
    var number = Number(value);
    return Number.isInteger(number) && number >= 1 && number <= max ? number : fallback;
  }

  function load() {
    var saved;
    try { saved = JSON.parse(localStorage.getItem(storageKey)); } catch (error) { /* use defaults */ }
    if (!saved || typeof saved !== "object") { saved = {}; }
    var focus = minutes(saved.focus, 180, 25);
    var rest = minutes(saved.rest, 60, 5);
    var phase = saved.phase === "break" ? "break" : "focus";
    var max = (phase === "focus" ? focus : rest) * 60000;
    var deadline = Number.isSafeInteger(saved.deadline) && saved.deadline > 0 ? saved.deadline : 0;
    var paused = !deadline && Number.isSafeInteger(saved.paused) && saved.paused > 0
      ? Math.min(max, saved.paused) : 0;
    var alarm = deadline && (saved.alarm === "scheduled" || isPermissionError(saved.alarm))
      ? saved.alarm : "";
    return { focus: focus, rest: rest, phase: phase, deadline: deadline, paused: paused,
      done: !deadline && !paused && saved.done === true, alarm: alarm };
  }

  function save() {
    try { localStorage.setItem(storageKey, JSON.stringify(state)); } catch (error) { /* timer remains usable */ }
  }

  function duration() {
    return (state.phase === "focus" ? state.focus : state.rest) * 60000;
  }

  function nextPhase() {
    return state.phase === "focus" ? "break" : "focus";
  }

  function isPermissionError(result) {
    return Object.prototype.hasOwnProperty.call(permissionMessages, result);
  }

  function reminder(title, deadline, mode) {
    var native = window.Android;
    if (!native || typeof native.updateReminder !== "function") { return "unavailable"; }
    try { return native.updateReminder(reminderId, title, deadline, mode); } catch (error) { return "failed"; }
  }

  function scheduleReminder() {
    var title = state.phase === "focus" ? "番茄时钟 · 专注结束" : "番茄时钟 · 休息结束";
    var result = reminder(title, state.deadline, "alarm");
    return result === "" ? "scheduled" : isPermissionError(result) ? result : "unavailable";
  }

  function stopReminder() {
    if (state.alarm !== "scheduled" || reminder("", 0, "none") === "") { return true; }
    toast("无法取消响铃，请重试");
    return false;
  }

  function prepareSound() {
    var AudioContext = window.AudioContext || window.webkitAudioContext;
    if (!AudioContext) { return; }
    try {
      if (!audio) { audio = new AudioContext(); }
      if (audio.state !== "running") { audio.resume().catch(function () {}); }
    } catch (error) { /* the countdown still completes */ }
  }

  function playSound() {
    if (!audio || audio.state !== "running") { return; }
    try {
      var tone = audio.createOscillator();
      var volume = audio.createGain();
      var now = audio.currentTime;
      tone.frequency.value = 660;
      volume.gain.setValueAtTime(0.12, now);
      volume.gain.exponentialRampToValueAtTime(0.001, now + 0.45);
      tone.connect(volume);
      volume.connect(audio.destination);
      tone.start(now);
      tone.stop(now + 0.45);
    } catch (error) { /* the countdown still completes */ }
  }

  function writeText(element, text) {
    if (element.textContent !== text) { element.textContent = text; }
  }

  function format(remaining) {
    var seconds = Math.ceil(remaining / 1000);
    return String(Math.floor(seconds / 60)).padStart(2, "0") + ":" + String(seconds % 60).padStart(2, "0");
  }

  function render(now) {
    var running = state.deadline > 0;
    var paused = state.paused > 0;
    var remaining = running ? Math.max(0, state.deadline - now) : state.paused || (state.done ? 0 : duration());
    var label = phases[state.phase];
    var status = running ? (state.phase === "focus" ? "专注中" : "休息中") :
      paused ? label + "已暂停" : state.done ? label + "已完成" : "准备" + label;
    var action = running ? "暂停" : paused ? "继续" : "开始" + phases[state.done ? nextPhase() : state.phase];
    var output = format(remaining);

    ui.card.dataset.phase = state.phase;
    ui.focus.setAttribute("aria-pressed", String(state.phase === "focus"));
    ui.rest.setAttribute("aria-pressed", String(state.phase === "break"));
    ui.focus.disabled = ui.rest.disabled = running;
    ui.focusMinutes.disabled = ui.breakMinutes.disabled = ui.save.disabled = running || paused;
    ui.reset.disabled = !(running || paused || state.done);
    writeText(ui.time, output);
    writeText(ui.status, status);
    writeText(ui.toggle, action);
    ui.progress.value = 1 - Math.min(1, remaining / duration());
    ui.clock.hidden = !(running || paused || state.done);
    writeText(ui.clock, state.done ? status : status + " · " + output);

    var message = "";
    if (running && state.alarm === "scheduled") {
      message = window.ShiJingWindows ? "请保持时静在系统托盘运行，以便到时响铃。" : "到时将通过系统闹钟响铃。";
    } else if (running) {
      message = permissionMessages[state.alarm] || "后台提醒暂不可用，请保持计时界面可见。";
    }
    ui.reminder.hidden = !message;
    writeText(ui.reminder, message);
    ui.access.hidden = !running || !isPermissionError(state.alarm);
  }

  // Align updates with the next displayed second. The native reminder is
  // owned by the deadline, independent of this view timer.
  function scheduleRefresh(now) {
    if (refreshTimer !== null) {
      clearTimeout(refreshTimer);
      refreshTimer = null;
    }
    if (!state.deadline) { return; }
    var left = Math.max(1, state.deadline - now);
    var delay = document.visibilityState === "hidden" ? left : (left - 1) % 1000 + 1;
    refreshTimer = setTimeout(refresh, delay);
  }

  function refresh() {
    var now = Date.now();
    if (state.deadline && state.deadline <= now) {
      var notifyNow = now - state.deadline < 10000 && document.visibilityState !== "hidden";
      if (notifyNow && state.alarm !== "scheduled") { playSound(); }
      state.deadline = 0;
      state.alarm = "";
      state.done = true;
      save();
      if (notifyNow) { toast(phases[state.phase] + "已完成"); }
    }
    render(now);
    scheduleRefresh(now);
  }

  function restartReminder() {
    state.alarm = scheduleReminder();
    save();
    refresh();
  }

  function resume() {
    refresh();
    if (state.deadline && state.alarm !== "scheduled") { restartReminder(); }
  }

  function syncDurations() {
    ui.focusMinutes.value = state.focus;
    ui.breakMinutes.value = state.rest;
  }

  function toggle() {
    var running = !!state.deadline;
    refresh();
    if (running) {
      if (!state.deadline || !stopReminder()) { return; }
      state.paused = Math.max(1, state.deadline - Date.now());
      state.deadline = 0;
      state.alarm = "";
      save();
      refresh();
      return;
    }
    if (state.done) { state.phase = nextPhase(); }
    state.deadline = Date.now() + (state.paused || duration());
    state.paused = 0;
    state.done = false;
    syncDurations();
    restartReminder();
    if (state.alarm !== "scheduled") { prepareSound(); }
  }

  function reset(phase) {
    refresh();
    if (!stopReminder()) { return; }
    state.phase = phase;
    state.deadline = state.paused = 0;
    state.alarm = "";
    state.done = false;
    save();
    refresh();
  }

  function init(openPanel, showToast) {
    function element(name) { return document.getElementById("pomodoro" + name); }
    toast = showToast;
    ui = {
      clock: element("Clock"), focus: element("Focus"), rest: element("Break"), time: element("Time"),
      progress: element("Progress"), status: element("Status"), toggle: element("Toggle"), reset: element("Reset"),
      reminder: element("Reminder"), access: element("ReminderAccess"), form: element("Durations"),
      focusMinutes: element("FocusMinutes"), breakMinutes: element("BreakMinutes"), save: element("Save")
    };
    ui.card = ui.time.parentElement;
    ui.clock.addEventListener("click", openPanel);
    ui.toggle.addEventListener("click", toggle);
    ui.reset.addEventListener("click", function () { reset(state.phase); });
    ui.focus.addEventListener("click", function () { if (state.phase !== "focus") { reset("focus"); } });
    ui.rest.addEventListener("click", function () { if (state.phase !== "break") { reset("break"); } });
    ui.access.addEventListener("click", function () {
      refresh();
      if (!state.deadline) { return; }
      restartReminder();
      if (isPermissionError(state.alarm) && window.Android && window.Android.requestReminderAccess) {
        window.Android.requestReminderAccess(state.alarm, "alarm");
      }
    });
    ui.form.addEventListener("submit", function (event) {
      event.preventDefault();
      if (state.deadline || state.paused) { return; }
      var focus = minutes(ui.focusMinutes.value, 180, 0);
      var rest = minutes(ui.breakMinutes.value, 60, 0);
      if (!focus || !rest) { return; }
      state.focus = focus;
      state.rest = rest;
      reset(state.phase);
      toast("番茄时钟时长已保存");
    });
    syncDurations();
    document.addEventListener("visibilitychange", refresh);
    resume();
  }

  window.ShiJingPomodoro = { init: init, resume: resume };
})();
