import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const assets = new URL("../app/main/assets/www/", import.meta.url);
const html = readFileSync(new URL("index.html", assets), "utf8");
const source = readFileSync(new URL("pomodoro.js", assets), "utf8");
const storage = new Map();
const reminders = new Map();
const accesses = [];
let error = "";
let cancelError = "";
let now = 1_800_000_000_000;

const android = {
  updateReminder(id, title, due, mode) {
    if (mode === "none") {
      if (cancelError) return cancelError;
      reminders.delete(id);
    } else {
      if (error) return error;
      reminders.set(id, { title, due, mode });
    }
    return "";
  },
  requestReminderAccess(reason, mode) { accesses.push({ reason, mode }); }
};

function load({ native = android, windows = false, AudioContext } = {}) {
  const messages = [];
  const elements = new Map();
  const events = {};
  let onTick;
  let panelOpen = false;
  const document = {
    visibilityState: "visible",
    getElementById(id) {
      assert(html.includes(`id="${id}"`), `Missing element ${id}`);
      if (!elements.has(id)) {
        const listeners = {};
        elements.set(id, {
          parentElement: { dataset: {} },
          setAttribute(key, value) { this[key] = value; },
          addEventListener(event, callback) { listeners[event] = callback; },
          fire(event) { return listeners[event]({ preventDefault() {} }); }
        });
      }
      return elements.get(id);
    },
    addEventListener(event, callback) { events[event] = callback; }
  };
  const window = { Android: native, ShiJingWindows: windows, AudioContext };
  vm.runInNewContext(source, {
    window,
    document,
    localStorage: {
      getItem(key) { return storage.get(key) ?? null; },
      setItem(key, value) { storage.set(key, value); }
    },
    Date: { now() { return now; } },
    setTimeout(callback, delay) {
      assert.equal(onTick, undefined, "Only one timer may be active");
      assert.ok(delay > 0 && delay <= 180 * 60000);
      onTick = callback;
      return 1;
    },
    clearTimeout() { onTick = undefined; }
  });
  window.ShiJingPomodoro.init(() => { panelOpen = true; }, message => messages.push(message));
  return {
    element(name) { return elements.get("pomodoro" + name); },
    ticking() { return !!onTick; },
    tick(milliseconds) { now += milliseconds; if (onTick) onTick(); },
    resume() { window.ShiJingPomodoro.resume(); },
    changeVisibility(visibility) { document.visibilityState = visibility; events.visibilitychange(); },
    opened() { return panelOpen; },
    messages
  };
}

const reminderId = "shijing_pomodoro";
let app = load({ windows: true });
assert.equal(app.element("Time").textContent, "25:00");
assert.equal(app.element("Clock").hidden, true);
assert.equal(app.ticking(), false);
app.element("FocusMinutes").value = "12";
app.element("BreakMinutes").value = "2";
app.element("Durations").fire("submit");
assert.equal(app.element("Time").textContent, "12:00");
assert.deepEqual(app.messages, ["番茄时钟时长已保存"]);
app.element("Toggle").fire("click");
assert.equal(reminders.get(reminderId).due, now + 12 * 60000);
assert.match(app.element("Reminder").textContent, /托盘/);
app.element("Clock").fire("click");
assert(app.opened());
app.tick(65000);
assert.equal(app.element("Time").textContent, "10:55");
assert.equal(app.ticking(), true);
cancelError = "failed";
app.element("Toggle").fire("click");
assert.equal(app.element("Toggle").textContent, "暂停");
assert.equal(app.messages.at(-1), "无法取消响铃，请重试");
cancelError = "";
app.element("Toggle").fire("click");
assert.equal(reminders.has(reminderId), false);

assert.equal(app.ticking(), false);
now += 20 * 60000;
app = load({ windows: true });
assert.equal(app.element("Toggle").textContent, "继续");
assert.equal(app.element("Time").textContent, "10:55");
app.element("Toggle").fire("click");
assert.equal(reminders.get(reminderId).due, now + 655000);
now += 1000;
app = load({ windows: true });
assert.equal(app.element("Time").textContent, "10:54");
app.changeVisibility("hidden");
app.tick(655000);
assert.equal(app.element("Status").textContent, "专注已完成");
assert.equal(app.element("Toggle").textContent, "开始休息");
assert.deepEqual(app.messages, []);

app = load({ windows: true });
assert.equal(app.element("Toggle").textContent, "开始休息");
app.element("Toggle").fire("click");
assert.equal(app.element("Time").textContent, "02:00");
assert.equal(app.element("Break")["aria-pressed"], "true");
assert.equal(reminders.get(reminderId).due, now + 120000);
app.element("Reset").fire("click");
assert.equal(reminders.has(reminderId), false);
assert.equal(app.element("Clock").hidden, true);
assert.equal(app.ticking(), false);

storage.clear();
error = "exact";
app = load();
app.element("Toggle").fire("click");
assert.equal(app.element("ReminderAccess").hidden, false);
app.element("ReminderAccess").fire("click");
assert.deepEqual(accesses.pop(), { reason: "exact", mode: "alarm" });
assert.equal(reminders.has(reminderId), false);
error = "";
app.resume();
assert.equal(app.element("ReminderAccess").hidden, true);
assert.equal(reminders.get(reminderId).mode, "alarm");
app.tick(25 * 60000);
assert.deepEqual(app.messages, ["专注已完成"]);
assert.equal(app.ticking(), false);
app.tick(10);
assert.deepEqual(app.messages, ["专注已完成"]);

storage.clear();
let tones = 0;
class MockAudioContext {
  state = "running";
  currentTime = 0;
  createOscillator() {
    return { frequency: {}, connect() {}, start() { tones += 1; }, stop() {} };
  }
  createGain() {
    return { gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect() {} };
  }
}
app = load({ native: {}, AudioContext: MockAudioContext });
app.element("Break").fire("click");
app.element("Toggle").fire("click");
assert.match(app.element("Reminder").textContent, /后台提醒暂不可用/);
app.tick(5 * 60000);
assert.equal(tones, 1);
assert.equal(app.element("Toggle").textContent, "开始专注");
app.tick(2000);
assert.equal(tones, 1);
console.log("1.2.1 Pomodoro focus, pause, restart, finish, and reminder recovery passed");
