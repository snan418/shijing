window.createShiJingDial = function (els, store, toast) {
  "use strict";

  var settings = store.settings;
  var active = false;
  var shijiTimer = null;
  var shijiParts = null;
  // The face and both sets of tracks live for the lifetime of this view.
  var mix = 0;
  var motion = null;
  var placement = null;
  var needsLayout = true;
  var observer = null;
  var reduced = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)");
  var switchMs = 300;
  var SHIJI_COLORS = [
    "#f4f1e9", "#52d6a0", "#e7b86d",
    "#9bd7ff", "#ff9eb5", "#c4a7ff", "#ff5a5f"
  ];

  function applyShiji() {
    document.body.classList.toggle("shiji-on", !!settings.shijiEnabled);
    document.documentElement.style.setProperty("--shiji-second-color", settings.shijiSecondColor);
    document.documentElement.style.setProperty("--shiji-minute-color", settings.shijiMinuteColor);
    document.documentElement.style.setProperty("--shiji-accent-color", settings.shijiAccentColor);
    document.documentElement.style.setProperty("--shiji-scale", String(settings.shijiSize / 100));
    if (els.shijiSizeRange) {
      els.shijiSizeRange.value = String(settings.shijiSize);
      els.shijiSizeVal.textContent = settings.shijiSize + "%";
    }
    renderShijiSwatches();
    if (settings.shijiEnabled) {
      buildShiji();
      applyShijiOptions();
      needsLayout = true;
      startShiji();
    } else {
      stopShiji();
    }
    applyShijiVariant(false);
  }

  function applyShijiOptions() {
    if (!shijiParts) {
      return;
    }
    shijiParts.digital.style.display = settings.shijiShowDigital ? "" : "none";
    shijiParts.secondHand.style.display = settings.showSeconds && settings.shijiShowSecondHand ? "" : "none";
    shijiParts.tracks.forEach(function (track) {
      track.second.group.style.display = settings.showSeconds ? "" : "none";
      track.minute.numbers.style.display = track.second.numbers.style.display =
        settings.shijiShowNumbers ? "" : "none";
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
          store.scheduleSave();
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
    var target = settings.shijiVariant === "orbit" ? 1 : 0;
    document.body.classList.toggle("shiji-orbit", !!target);
    syncShijiStyle();
    if (animate && active && settings.shijiEnabled && shijiParts &&
        !(reduced && reduced.matches) && Math.abs(target - mix) > 0.001) {
      // Reverse from the last frame actually shown, even on repeated taps.
      motion = {
        from: mix, to: target, start: performance.now(),
        duration: switchMs * Math.sqrt(Math.abs(target - mix))
      };
    } else {
      motion = null;
      mix = target;
      if (settings.shijiEnabled && shijiParts) {
        positionFace();
        updateShiji(new Date());
      }
    }
  }

  function selectVariant(variant) {
    if (settings.shijiVariant === variant) { return; }
    settings.shijiVariant = variant;
    applyShijiVariant(true);
    store.scheduleSave(switchMs + 40);
    toast(variant === "orbit" ? "时迹：环绕双盘" : "时迹：同心双环");
  }

  function invalidateLayout() { needsLayout = true; }

  function measureFace() {
    // Read the grid slot in layout coordinates, independent of panel zoom and burn-in drift.
    var stage = els.clockStage;
    var slot = els.shijiClock;
    var span = Math.min(stage.clientWidth, stage.clientHeight);
    if (!span || !slot.offsetWidth || !slot.offsetHeight) {
      // Wait for a resize or resume instead of forcing layout while minimized.
      needsLayout = false;
      return;
    }
    var x = slot.offsetWidth / 2, y = slot.offsetHeight / 2;
    for (var el = slot; el && el !== stage; el = el.offsetParent) {
      x += el.offsetLeft;
      y += el.offsetTop;
    }
    // When the Windows charts occupy the lower rows, keep the tap target above them.
    var detailed = stage.classList.contains("pc-home-detailed");
    var slotScale = Math.min(slot.offsetWidth, slot.offsetHeight) / span;
    placement = {
      dx: (x - stage.clientWidth / 2) * 400 / span,
      dy: (y - stage.clientHeight / 2) * 400 / span,
      rings: slotScale,
      orbitY: detailed ? (y - stage.clientHeight / 2) * 400 / span : 0,
      orbit: detailed ? slotScale : (400 / 560) * settings.shijiSize / 100
    };
    needsLayout = false;
  }

  function positionFace() {
    if (needsLayout) { measureFace(); }
    if (!placement) { return; }
    var p = placement, rings = 1 - mix;
    var size = p.rings * rings + p.orbit * mix;
    shijiParts.face.setAttribute("transform", "translate(" + (200 + p.dx * rings) + " " +
      (200 + p.dy * rings + p.orbitY * mix) + ") scale(" + size + ") translate(-200 -200)");
    shijiParts.minuteHand.setAttribute("y2", 200 - (113 * rings + 136 * mix));
    shijiParts.secondHand.setAttribute("y2", 200 - (161 * rings + 172 * mix));
    shijiParts.tracks.forEach(function (track, index) {
      var opacity = index ? mix : rings;
      // Keep glyph layout cached when a track is hidden. Only visible tracks tick.
      if (track.visible !== (opacity > 0)) {
        track.visible = opacity > 0;
        track.group.style.visibility = track.visible ? "" : "hidden";
      }
      track.group.setAttribute("opacity", opacity);
    });
  }

  function advanceMotion(timestamp) {
    var t = Math.max(0, (timestamp - motion.start) / motion.duration);
    if (t >= 1 || (reduced && reduced.matches)) {
      mix = motion.to;
      motion = null;
    } else {
      var eased = 1 - Math.pow(1 - t, 3);
      mix = motion.from + (motion.to - motion.from) * eased;
    }
    positionFace();
  }

  function buildShiji() {
    if (shijiParts) { return; }
    var NS = "http://www.w3.org/2000/svg";
    var center = 200;

    function node(tag, attrs) {
      var element = document.createElementNS(NS, tag);
      Object.keys(attrs || {}).forEach(function (key) {
        element.setAttribute(key, attrs[key]);
      });
      return element;
    }

    function scale(radius, labelRadius, color, fontSize, interval, orbit) {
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
        x1: center, y1: center, x2: center, y2: center - 113,
        stroke: "#f4f1e9", "stroke-width": 3.6, "stroke-linecap": "round"
      });
      var secondHand = node("line", {
        x1: center, y1: center + 22, x2: center, y2: center - 161,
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

    function tracks(orbit) {
      var group = node("g", {"class": orbit ? "shiji-track-orbit" : "shiji-track-rings"});
      var minuteRadius = orbit ? 760 : 113;
      var secondRadius = orbit ? 850 : 161;
      var minute = scale(minuteRadius, minuteRadius - (orbit ? 25 : 19),
        "minute", orbit ? 24 : 11, orbit ? 1 : 5, orbit);
      var second = scale(secondRadius, secondRadius - (orbit ? 26 : 20),
        "second", orbit ? 25 : 15, orbit ? 1 : 5, orbit);
      group.appendChild(minute.group);
      group.appendChild(second.group);
      return {
        group: group, minute: minute, second: second,
        minuteOffset: orbit ? minuteRadius - 136 : 0,
        secondOffset: orbit ? secondRadius - 172 : 0
      };
    }

    var dial = centralDial();
    dial.face = node("g");
    dial.tracks = [tracks(false), tracks(true)];
    dial.tracks.forEach(function (track) { dial.face.appendChild(track.group); });
    dial.face.appendChild(dial.group);
    dial.hit.addEventListener("click", function (event) {
      event.stopPropagation();
      selectVariant(settings.shijiVariant === "orbit" ? "rings" : "orbit");
    });
    shijiParts = dial;
    els.shijiSvg.appendChild(dial.face);
    window.addEventListener("resize", invalidateLayout);
    if (window.ResizeObserver) {
      observer = new ResizeObserver(invalidateLayout);
      [els.shijiClock, els.clockStage, els.todoPanel, els.shijiClock.closest(".hero"),
        els.clockStage.querySelector(".topbar"), els.clockStage.querySelector(".footer"),
        document.getElementById("pcHomePerformance")]
        .forEach(function (el) { if (el) { observer.observe(el); } });
    }
  }

  function moveScale(group, angle, offset) {
    var radians = angle * Math.PI / 180;
    var x = 200 - Math.sin(radians) * offset;
    var y = 200 + Math.cos(radians) * offset;
    group.setAttribute("transform", "translate(" + x + " " + y + ") rotate(" + (2 * angle) + ")");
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
    for (var i = 0; i < shijiParts.tracks.length; i++) {
      var track = shijiParts.tracks[i];
      if (!track.visible) { continue; }
      moveScale(track.minute.group, minuteAngle, track.minuteOffset);
      if (settings.showSeconds) { moveScale(track.second.group, secondAngle, track.secondOffset); }
    }
    shijiParts.hourHand.setAttribute("transform", "rotate(" + hourAngle + " 200 200)");
    shijiParts.minuteHand.setAttribute("transform", "rotate(" + minuteAngle + " 200 200)");
    if (settings.showSeconds && settings.shijiShowSecondHand) {
      shijiParts.secondHand.setAttribute("transform", "rotate(" + secondAngle + " 200 200)");
    }
    var digitalTime = displayHour + ":" + (m < 10 ? "0" : "") + m;
    if (shijiParts.digital.textContent !== digitalTime) {
      shijiParts.digital.textContent = digitalTime;
    }
  }

  function startShiji() {
    if (!active || !settings.shijiEnabled || shijiTimer !== null) { return; }
    var lastFrame = -Infinity;
    function frame(timestamp) {
      // Follow display refresh during a switch, and use the existing low-power cadence at rest.
      if (motion || needsLayout || timestamp - lastFrame >= 30) {
        if (motion) { advanceMotion(timestamp); }
        else if (needsLayout) { positionFace(); }
        updateShiji(new Date());
        lastFrame = timestamp;
      }
      shijiTimer = requestAnimationFrame(frame);
    }
    shijiTimer = requestAnimationFrame(frame);
  }

  function stopShiji() {
    if (motion) {
      mix = motion.to;
      motion = null;
      positionFace();
      updateShiji(new Date());
    }
    if (shijiTimer !== null) {
      cancelAnimationFrame(shijiTimer);
      shijiTimer = null;
    }
  }

  return {
    apply: applyShiji, syncOptions: applyShijiOptions, selectVariant: selectVariant, invalidateLayout: invalidateLayout,
    setActive: function (next) {
      active = next;
      if (active) { invalidateLayout(); startShiji(); } else { stopShiji(); }
    }
  };
};
