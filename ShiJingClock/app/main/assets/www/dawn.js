// Interaction patterns inspired by DawnUI's Elastic and Essentials collections.
// Built for the existing ShiJing form controls and offline WebViews.
(function () {
  "use strict";
  var find = function (id) { return document.getElementById(id); };
  var reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
  var marks = {
    look:'M12 3a9 9 0 1 0 0 18h1a2 2 0 0 0 2-2c0-1-1-1.5-1-3a2 2 0 0 1 2-2h2a3 3 0 0 0 3-3c0-4-4-8-9-8ZM7 11h.3M10 7.5h.3M15 8h.3',
    shiji:'M21 12a9 9 0 1 1-9-9M12 7a5 5 0 1 0 5 5M12 12l7-8M16 4h3v3',
    display:'M5 4h14q2 0 2 2v9q0 2-2 2H5q-2 0-2-2V6q0-2 2-2M12 17v3m-4 0h8',
    schedule:'M9 5h10q1 0 1 2v12q0 2-2 2H6q-2 0-2-2V7q0-2 2-2h3m0-2h6v4H9ZM8 14l2.5 2.5L16 11',
    pomodoro:'M20 14a8 8 0 1 1-16 0 8 8 0 1 1 16 0M10 2h4m-2 0v3m6 3 2-2m-8 8 3-4',
    courses:'M3 5h18v16H3ZM3 10h18M9 10v11m6-11v11M3 15.5h18M8 3v4m8-4v4',
    performance:'M2 12h5l3-8 4 16 3-8h5',
    about:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 11v5m0-9v.3',
    ai:'M11 3c.8 6 2 8.2 9 9-7 1-8.2 3-9 10-1-7-2-9-9-10 7-1 8-3 9-9ZM19 2v5m-2.5-2.5h5',
    add:'M5 12h14M12 5v14',
    done:'m4 12 5 5L20 6',
    usb:'M12 21V3m-3 3 3-3 3 3M12 17l-6-5V9m6 5 6-5V6M5 9h2M17 5h2v2h-2Z',
    wifi:'M2 9q10-10 20 0M5.5 12.5q6.5-6.5 13 0M9 16q3-3 6 0M12 20v-.2',
    list:'M5 5h14v14H5zM9 3v4m6-4v4M5 10h14m-9 4 1.5 1.5L15 12'
  };
  function icon(key) {
    return '<svg class="sj-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+marks[key]+'"/></svg>';
  }

  // Use the actual selected button bounds, including after DPI or text layout changes.
  function indicate(group, animate) {
    var selected = group.querySelector(group.classList.contains("pomodoro-phases")
      ? "button[aria-pressed=true]" : "button.active");
    if (!selected || !selected.offsetWidth) return;
    var cursor = group.querySelector(".sj-cursor");
    var first = !cursor;
    if (first) {
      cursor = document.createElement("span");
      cursor.className = "sj-cursor";
      cursor.setAttribute("aria-hidden","true");
      group.prepend(cursor);
    }
    var start = cursor.getBoundingClientRect();
    if (cursor.getAnimations) cursor.getAnimations().forEach(function (a) { a.cancel(); });
    cursor.style.left = selected.offsetLeft + "px";
    cursor.style.top = selected.offsetTop + "px";
    cursor.style.width = selected.offsetWidth + "px";
    cursor.style.height = selected.offsetHeight + "px";
    group.classList.add("sj-tracked");
    if (first || !animate || !cursor.animate || reduced.matches) return;
    var end = cursor.getBoundingClientRect();
    var dx = start.left - end.left, dy = start.top - end.top;
    if (Math.abs(dx) + Math.abs(dy) < 1) return;
    var stretch = Math.min(0.28, Math.abs(dx) / 400);
    cursor.animate([
      {transform:"translate("+dx+"px,"+dy+"px) scaleX("+(start.width/end.width)+")"},
      {transform:"translate("+dx*.32+"px,"+dy*.32+"px) scale("+(1+stretch)+","+(dy?1.16:.94)+")",offset:.46},
      {transform:"translate(0,0) scale(1)"}
    ], {duration:330,easing:"cubic-bezier(.22,.74,.22,1)"});
  }

  function ranges() {
    document.querySelectorAll('input[type="range"]').forEach(function (r) {
      var value = (Number(r.value) - Number(r.min)) / (Number(r.max || 100) - Number(r.min));
      r.style.setProperty("--filled", 100 * value + "%");
      if (r.id === "brightRange") {
        find("sjSun").querySelectorAll("line").forEach(function (ray, i) {
          ray.setAttribute("y2",String(6 - Math.max(0,Math.min(1,value * 9-i))*4));
        });
      }
    });
  }

  function sync(animate) {
    document.querySelectorAll(".tabs,.tab-page.active .segmented,.tab-page.active .pomodoro-phases").forEach(function (group) {
      indicate(group, animate);
      group.querySelectorAll("button").forEach(function (button) {
        if (group.classList.contains("pomodoro-phases")) return;
        button.setAttribute("aria-pressed",String(button.classList.contains("active")));
      });
    });
    ranges();
  }

  function attach() {
    document.querySelectorAll(".tab").forEach(function (tab) {
      tab.insertAdjacentHTML("afterbegin", icon(tab.dataset.tab));
    });
    [["courseShortcut","courses"],["todoAiBtn","ai"],["todoAddBtn","add"]].forEach(function (entry) {
      var button = find(entry[0]);
      button.innerHTML = icon(entry[1]);
      button.title = button.getAttribute("aria-label");
    });
    document.querySelectorAll("[data-quick]").forEach(function (b) {
      b.insertAdjacentHTML("afterbegin",icon(b.dataset.quick));
    });
    document.querySelectorAll(".pc-share-option").forEach(function (button,i) {
      button.insertAdjacentHTML("afterbegin",icon(i===0 ? "usb":"wifi"));
    });
    var rays = "";
    for (var i=0; i<8; i++) {
      rays += '<line x1="12" y1="6" x2="12" y2="3" transform="rotate('+45*i+' 12 12)"/>';
    }
    var label = find("brightRange").parentElement.querySelector(".field-top span");
    label.insertAdjacentHTML("afterbegin",'<svg class="sj-icon" id="sjSun" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/>'+rays+'</svg>');

    function timerRing() {
      var progress = find("pomodoroProgress");
      find("pomodoroTime").style.setProperty("--elapsed", 360 * progress.position + "deg");
    }
    new MutationObserver(timerRing).observe(find("pomodoroProgress"),{attributes:true,attributeFilter:["value"]});
    timerRing();
    var pending;
    function layout() {
      cancelAnimationFrame(pending);
      pending = requestAnimationFrame(function () { sync(false); });
    }
    document.addEventListener("click",function (event) {
      if (!event.target.closest(".tab, [data-quick], #settingsBtn, #courseShortcut, #pcSummary, #pomodoroClock") && event.target.closest(".panel, .modal")) sync(true);
    });
    document.addEventListener("input",function (event) {
      if (event.target.type === "range") ranges();
      if (event.target.matches('.switch-row input[type="checkbox"]')) {
        var knob = event.target.nextElementSibling;
        if (!knob || reduced.matches || !knob.animate) return;
        knob.animate([{transform:"scale(1)"},{transform:"scale(1.065,.93)"},{transform:"scale(1)"}],
          {duration:250, easing:"ease-out"});
      }
    });
    document.addEventListener("keydown",function (event) {
      var current = event.target.closest(".tab");
      if (!current || !["ArrowLeft","ArrowRight","ArrowUp","ArrowDown"].includes(event.key)) return;
      event.preventDefault();
      var all = Array.from(document.querySelectorAll(".tab"));
      var cols = all[0].offsetTop === all[1].offsetTop ? 4 : 1;
      var step = {ArrowLeft:-1, ArrowRight:1, ArrowUp:-cols, ArrowDown:cols}[event.key];
      var next = all[(all.indexOf(current)+all.length+step)%all.length];
      next.focus();
      next.click();
    });
    window.addEventListener("resize",layout);
    if (document.fonts) document.fonts.ready.then(layout);
    if (window.ResizeObserver) {
      var observer = new ResizeObserver(layout);
      observer.observe(find("panel"));
    }
    sync(false);
  }
  window.ShiJingUI = { sync: sync };
  document.addEventListener("DOMContentLoaded",attach,{ once:true });
})();
