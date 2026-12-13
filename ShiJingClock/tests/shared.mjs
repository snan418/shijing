import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const assets = new URL("../app/main/assets/www/", import.meta.url);
const load = file => readFileSync(new URL(file, assets), "utf8");
const storage = new Map();
const window = {};
let writes = 0;
const requests = [];
const context = vm.createContext({
  window, AbortController, setTimeout, clearTimeout,
  localStorage: {
    getItem(key) { return storage.get(key); },
    setItem(key, value) { writes++; storage.set(key, value); }
  },
  fetch(url, options) {
    return new Promise(resolve => {
      requests.push({ url, signal: options.signal, finish(temp) {
        resolve({ ok: true, json: () => ({
          current: { temperature_2m: temp, weather_code: 0 }, daily: {}
        }) });
      } });
    });
  }
});
for (const file of ["settings.js", "calendar.js", "lunar.js", "metrics.js", "weather.js"]) {
  assert.ok(load("index.html").includes('src="' + file + '"'));
  vm.runInContext(load(file), context);
}
const key = "jingshi.settings.v1";
storage.set(key, "{broken");
assert.equal(window.ShiJingSettings.open(assert.fail).settings.clockStyle, "classic");
storage.set(key, JSON.stringify({
  clockStyle: "flip", shijiVariant: "orbit", overlay: 150, pcMonitoring: true,
  todos: [null, { id: "ok", title: "测试", due: 123 }], city: { name: 2, lat: 999 }
}));
const store = window.ShiJingSettings.open(assert.fail);
assert.equal(store.settings.clockStyle, "flip");
assert.equal(store.settings.shijiVariant, "orbit");
assert.equal(store.settings.pcMonitoring, true);
assert.equal(store.settings.city.name, "北京");
assert.equal(store.settings.overlay, 85);
assert.equal(store.settings.todos.length, 1);
for (let i = 0; i < 4; i++) { store.scheduleSave(); }
store.save();
store.save();
assert.equal(writes, 1);
assert.equal(JSON.parse(storage.get(key)).todos[0].id, "ok");
assert.equal(window.ShiJingCalendar.lunarInfo(new Date(2024, 1, 10)).festival, "春节");
assert.equal(window.ShiJingCalendar.lunarInfo(new Date(2024, 1, 9)).festival, "除夕");

const metrics = window.ShiJingMetrics;
const point = metrics.values({
  cpu: {percent: 0}, gpus: [null, {percent: 120}, {percent: 83}, {percent: 0}],
  network: [{receiveBytesPerSec: -1}, {sendBytesPerSec: 100}, {sendBytesPerSec: 80}],
  disks: [{readBytesPerSec: 0}], fps: {source: "presentmon", value: 87.2, trackId: 8}
});
assert.equal(point.cpu, 0);
assert.equal(point.gpu, 83);
assert.equal(point.memory, null);
assert.equal(point.receive, null);
assert.equal(point.send, 180);
assert.equal(point.read, 0);
assert.equal(point.fpsSeries, "presentmon:8");
assert.equal(metrics.formatFps(point.fps), "87.2 FPS");
assert.equal(metrics.values({fps:{value: NaN}}).fps, null);
for (const value of [0.8, 1.6, 2.5, 60]) {
  const unknown = metrics.values({fps: {source:"dwm", value}});
  assert.equal(unknown.fps, null);
  assert.equal(unknown.fpsTracking, "legacy");
  assert.equal(metrics.values({fps:{source:"presentmon", value}}).fps, value);
  assert.equal(metrics.values({fps:{source:"dwm", counter:"displayed", value}}).fps, value);
}
const denied = metrics.values({fpsTracking:"permission",fps:{source:"dwm",value:0.8}});
assert.equal(denied.fps, null);
assert.match(metrics.fpsTrackingHint(denied.fpsTracking), /权限/);
assert.equal(metrics.lowestBattery([{percent: 70}, {percent: -1}, {percent: 0}]).percent, 0);

const els = new Proxy({}, { get(obj, key) {
  return obj[key] ??= { classList: { toggle() {} }, addEventListener() {} };
}});
const weather = window.createShiJingWeather(els, store, assert.fail);
weather.setActive(true);
weather.refresh(false);
assert.equal(requests.length, 1);
store.settings.city = {name: "南京", lat: 32.06, lon: 118.79, source: "search"};
weather.sync();
assert.ok(requests[0].signal.aborted);
assert.equal(requests.length, 2);
requests[1].finish(19);
await new Promise(setImmediate);
requests[0].finish(3);
await new Promise(setImmediate);
assert.equal(els.weatherTemp.textContent, "19°");
assert.equal(els.weatherCity.textContent, "南京");
weather.refresh(true);
weather.setActive(false);
assert.ok(requests[2].signal.aborted);
requests[2].finish(50);
await new Promise(setImmediate);
weather.setActive(true);
assert.equal(requests.length, 3);
assert.equal(els.weatherTemp.textContent, "19°");
console.log("Settings, calendar fallback, metrics, weather races and cache passed.");
