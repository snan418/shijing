window.createShiJingWeather = function (els, store, toast) {
  "use strict";

  var settings = store.settings;
  var WEATHER_KEY = "jingshi.weather.v1";
  var weather = null;
  var currentRequest = null;
  var locationId = 0;
  var searchId = 0;
  var active = false;
  var weatherRequestId = 0;
  var placeRequestId = 0;
  var locatingPlace = null;
  var lastWeatherFetch = -Infinity;
  var lastKey = "";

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
    store.save();
    renderCity();
  };

  function renderCity() {
    var city = settings.city;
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
    if (!active || !settings.showWeather || !settings.city) {
      return;
    }
    var key = cityKey(settings.city);
    if (!force && weather && weather.key === key && Date.now() - (weather.ts || 0) < 15 * 60 * 1000) {
      renderWeather();
      return;
    }
    if (!force && key === lastKey && Date.now() - lastWeatherFetch < 30000) {
      return;
    }

    cancelRequest();
    lastKey = key;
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
      controller = currentRequest = new AbortController();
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
        if (requestId === weatherRequestId) { currentRequest = null; }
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
    var id = ++searchId;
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
        if (id !== searchId) { return; }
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
            locationId++;
            finishLocation();
            settings.city = {
              name: item.name,
              lat: Number(item.latitude),
              lon: Number(item.longitude),
              admin1: item.admin1 || "",
              source: "search"
            };
            store.save();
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
        if (id !== searchId) { return; }
        els.cityResults.innerHTML = '<div class="city-result-empty">搜索失败，请检查网络</div>';
      })
      .finally(function () {
        if (id !== searchId) { return; }
        els.citySearchBtn.disabled = false;
        els.citySearchBtn.textContent = "搜索";
      });
  }

  function useCurrentLocation() {
    if (!navigator.geolocation) {
      toast("此设备不支持定位，请手动搜索城市");
      return;
    }
    var id = ++locationId;
    els.locBtn.disabled = true;
    els.locBtn.textContent = "定位中…";
    navigator.geolocation.getCurrentPosition(function (position) {
      if (id !== locationId) { return; }
      settings.city = {
        name: "当前位置",
        lat: Number(position.coords.latitude),
        lon: Number(position.coords.longitude),
        admin1: "",
        source: "geo"
      };
      store.save();
      renderCity();
      fetchWeather(true);
      finishLocation();
      resolveWeatherPlace(settings.city, true);
      toast("已使用当前位置");
    }, function (error) {
      if (id !== locationId) { return; }
      finishLocation();
      var message = error && error.code === 1 ? "定位权限未开启，请在系统设置中允许" : "定位失败，请手动搜索城市";
      toast(message);
    }, { enableHighAccuracy: false, timeout: 12000, maximumAge: 600000 });
  }

  function finishLocation() {
    els.locBtn.disabled = false;
    els.locBtn.textContent = "使用当前位置";
  }

  function cancelRequest() {
    weatherRequestId++;
    if (currentRequest) { currentRequest.abort(); }
    currentRequest = null;
    lastKey = "";
  }

  function sync() {
    renderCity();
    els.weatherBlock.classList.toggle("off", !settings.showWeather);
    if (!settings.showWeather || !active) {
      cancelRequest();
      return;
    }
    if (!weather || weather.key !== cityKey(settings.city)) { loadWeatherCache(); }
    fetchWeather(false);
  }

  els.citySearchBtn.addEventListener("click", searchCities);
  els.citySearch.addEventListener("keydown", function (event) {
    if (event.key === "Enter") {
      event.preventDefault();
      searchCities();
    }
  });
  els.locBtn.addEventListener("click", useCurrentLocation);

  if (settings.city.source === "geo" && settings.city.name === "当前位置") {
    resolveWeatherPlace(settings.city);
  }
  return {
    sync: sync, refresh: fetchWeather,
    setActive: function (next) { active = next; sync(); }
  };
};
