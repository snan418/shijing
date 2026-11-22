(function () {
  "use strict";
  var KEY = "jingshi.courses.v1";
  var DAYS = ["一", "二", "三", "四", "五", "六", "日"];
  var COLORS = ["mint", "blue", "amber", "rose"];
  var LEADS = [-1, 0, 5, 10, 15, 30];
  var DAY_MS = 86400000;
  var COURSE_LIMIT = 250;
  var model, els, confirmAction, week, editing, onlyWeek, editingTable;
  var todayView = false;
  var termView = false;
  var followCurrentWeek = true;
  var schoolRows = [], schoolUntimed = [], generatedPreview = "", previewSource = "";

  function id() {
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
  }

  function localDate(value) {
    return value.getFullYear() + "-" + String(value.getMonth() + 1).padStart(2, "0") +
      "-" + String(value.getDate()).padStart(2, "0");
  }

  function dateNumber(value) {
    if (!/^20\d{2}-\d{2}-\d{2}$/.test(value)) { return NaN; }
    var date = new Date(value + "T00:00:00Z");
    return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
      ? date.getTime() / DAY_MS : NaN;
  }

  function weekStart(value) {
    var ordinal = dateNumber(value);
    // 1970-01-01 is a Thursday.
    return ordinal - ((ordinal + 3) % 7 + 7) % 7;
  }

  function dayString(ordinal) {
    return new Date(ordinal * DAY_MS).toISOString().slice(0, 10);
  }

  function currentWeek(table) {
    return Math.floor((dateNumber(localDate(new Date())) - weekStart(table.start)) / 7) + 1;
  }

  function showCurrentWeek() {
    todayView = false;
    termView = false;
    followCurrentWeek = true;
    week = currentWeek(activeTable());
    render();
  }

  function activeTable() {
    return model.tables.find(function (entry) { return entry.id === model.active; }) || model.tables[0];
  }

  function bounded(value, min, max) {
    return Number.isInteger(value) && value >= min && value <= max;
  }

  function tidy(value, length) {
    return typeof value === "string" ? value.trim().slice(0, length) : "";
  }

  function slot(value) {
    if (!bounded(value.day, 1, 7) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(value.start) ||
        !/^([01]\d|2[0-3]):[0-5]\d$/.test(value.end) || value.end <= value.start) {
      throw new Error("请核对上课星期和起止时间");
    }
    return {day: value.day, start: value.start, end: value.end, room: tidy(value.room, 60)};
  }

  function cleanCourse(value, weeks) {
    var course = slot(value);
    course.name = tidy(value.name, 60);
    if (!course.name || !bounded(value.first, 1, weeks) || !bounded(value.last, value.first, weeks)) {
      throw new Error("请填写课程名称和有效的起止周");
    }
    course.id = /^[A-Za-z0-9_-]{1,64}$/.test(value.id) ? value.id : id();
    course.first = value.first;
    course.last = value.last;
    course.parity = ["all", "odd", "even"].indexOf(value.parity) >= 0 ? value.parity : "all";
    if (course.first === course.last && !inWeek(course, course.first)) {
      throw new Error("起止周与单双周设置不匹配");
    }
    course.teacher = tidy(value.teacher, 40);
    course.note = tidy(value.note, 600);
    course.color = COLORS.indexOf(value.color) >= 0 ? value.color : COLORS[0];
    course.lead = LEADS.indexOf(value.lead) >= 0 ? value.lead : -1;
    course.changes = {};
    for (var n = course.first; n <= course.last; n++) {
      var change = value.changes && value.changes[n];
      if (change && inWeek(course, n)) {
        course.changes[n] = change.cancelled === true ? {cancelled: true} : slot(change);
      }
    }
    return course;
  }

  function cleanTable(value) {
    if (!value || !tidy(value.name, 40) || !Number.isFinite(dateNumber(value.start)) ||
        !bounded(value.weeks, 1, 40) || !Array.isArray(value.courses) || value.courses.length > COURSE_LIMIT) {
      throw new Error("课表设置或课程数量无效");
    }
    var seen = Object.create(null);
    var courses = value.courses.map(function (entry) {
      var course = cleanCourse(entry, value.weeks);
      if (seen[course.id]) { course.id = id(); }
      seen[course.id] = true;
      return course;
    });
    return { id: /^[A-Za-z0-9_-]{1,64}$/.test(value.id) ? value.id : id(),
      name: tidy(value.name, 40), start: value.start, weeks: value.weeks, courses: courses,
      untimed: Array.isArray(value.untimed) ? value.untimed.slice(0, 80).filter(function (item) {
        return item && tidy(item.name, 60) && bounded(item.first, 1, value.weeks) &&
          bounded(item.last, item.first, value.weeks);
      }).map(function (item) {
        return {name:tidy(item.name, 60), teacher:tidy(item.teacher, 40), first:item.first, last:item.last};
      }) : [] };
  }

  function newTable() {
    return { id: id(), name: "我的课表", start: dayString(weekStart(localDate(new Date()))), weeks: 20, courses: [] };
  }

  function load() {
    try {
      var data = JSON.parse(localStorage.getItem(KEY));
      if (data && Array.isArray(data.tables) && data.tables.length && data.tables.length <= 12) {
        return {tables: data.tables.map(cleanTable), active: data.active};
      }
    } catch (error) { /* Keep the default page usable if local storage is unreadable. */ }
    var initial = newTable();
    return {tables: [initial], active: initial.id};
  }

  function save(next) {
    try {
      localStorage.setItem(KEY, JSON.stringify(next));
    } catch (error) {
      status("本机存储写入失败，请检查设备空间");
      return false;
    }
    model = next;
    return true;
  }

  function inWeek(course, number) {
    return number >= course.first && number <= course.last &&
      (course.parity === "all" || number % 2 === (course.parity === "odd" ? 1 : 0));
  }

  function occurrences(table, number) {
    var monday = weekStart(table.start) + (number - 1) * 7;
    return table.courses.filter(function (course) { return inWeek(course, number); })
      .map(function (course) {
        var change = course.changes[number];
        var placement = change && !change.cancelled ? change : course;
        var date = dayString(monday + placement.day - 1);
        return Object.assign({}, placement, {
          course: course, date: date, cancelled: !!(change && change.cancelled),
          timestamp: new Date(date + "T" + placement.start + ":00").getTime()
        });
      }).filter(function (item) { return item.date >= table.start; })
      .sort(function (a, b) { return a.timestamp - b.timestamp; });
  }

  function reminderQueue(table, now) {
    var queue = [];
    for (var n = Math.max(1, currentWeek(table)); n <= table.weeks; n++) {
      occurrences(table, n).forEach(function (item) {
        var course = item.course;
        var due = item.timestamp - course.lead * 60000;
        if (!item.cancelled && course.lead >= 0 && due > now) {
          queue.push({at: due, start: item.timestamp, text: course.name + " · " +
            item.start + (item.room ? " · " + item.room : "")});
        }
      });
    }
    return queue.sort(function (a, b) { return a.at - b.at; });
  }

  function syncReminders() {
    var bridge = window.Android;
    if (!bridge || !bridge.setCourseReminders) { return ""; }
    try {
      var table = activeTable(), now = Date.now();
      if (bridge.updateCourseWidget) {
        var rows = [];
        for (var number = Math.max(1, currentWeek(table)); number <= table.weeks && rows.length < 48; number++) {
          occurrences(table, number).forEach(function (item) {
            var end = new Date(item.date + "T" + item.end + ":00").getTime();
            if (!item.cancelled && end > now && rows.length < 48) {
              rows.push({name:item.course.name, room:item.room, start:item.timestamp, end:end});
            }
          });
        }
        bridge.updateCourseWidget(JSON.stringify({name:table.name,rows:rows}));
      }
      return bridge.setCourseReminders(JSON.stringify(reminderQueue(table, now)));
    } catch (error) {
      return "failed";
    }
  }

  function status(text) { els.courseStatus.textContent = text; }

  function el(tag, text, className) {
    var node = document.createElement(tag);
    if (text) { node.textContent = text; }
    if (className) { node.className = className; }
    return node;
  }

  function renderUpcoming() {
    var table = activeTable();
    var now = Date.now();
    var realWeek = currentWeek(table);
    var current = Math.max(1, realWeek);
    while (current <= table.weeks) {
      var next = occurrences(table, current).find(function (item) {
        return !item.cancelled && item.timestamp >= now;
      });
      if (next) {
        var minutes = Math.ceil((next.timestamp - now) / 60000);
        var countdown = minutes < 60 ? " · " + minutes + " 分钟后" : "";
        var date = next.date === localDate(new Date()) ? "今天" : next.date.slice(5);
        els.courseUpcoming.textContent = "下一节 " + next.course.name + " · " + date + " " +
          next.start + (next.room ? " · " + next.room : "") + countdown;
        return;
      }
      current++;
    }
    els.courseUpcoming.textContent = realWeek > table.weeks ? "本学期已结束" : "暂无下一节课";
  }

  function courseCard(item, compact) {
    var course = item.course;
    var button = el("button", "", "course-card course-" + course.color);
    button.type = "button";
    button.appendChild(el("small", item.cancelled ? "本周停课" : item.start + "–" + item.end));
    button.appendChild(el("b", course.name));
    if (item.weeks) { button.appendChild(el("small", "第 " + weekRanges(item.weeks) + " 周")); }
    if (item.room) { button.appendChild(el("span", item.room)); }
    if (course.teacher) { button.appendChild(el("small", course.teacher)); }
    if (item.cancelled) { button.classList.add("course-cancelled"); }
    button.addEventListener("click", function () {
      if (item.weeks) {
        week = item.weeks[0];
      } else if (!compact) {
        week = currentWeek(activeTable());
      }
      openCourse(course, false);
    });
    return button;
  }

  function weekRanges(weeks) {
    var ranges = [];
    var start = weeks[0], end = start;
    weeks.slice(1).forEach(function (value) {
      if (value === end + 1) { end = value; return; }
      ranges.push(start === end ? String(start) : start + "–" + end);
      start = end = value;
    });
    ranges.push(start === end ? String(start) : start + "–" + end);
    return ranges.join("、");
  }

  function termOccurrences(table) {
    var entries = new Map();
    for (var number = 1; number <= table.weeks; number++) {
      occurrences(table, number).forEach(function (item) {
        if (item.cancelled) { return; }
        var key = JSON.stringify([item.course.id, item.day, item.start, item.end, item.room]);
        if (!entries.has(key)) { entries.set(key, Object.assign({}, item, {weeks:[]})); }
        entries.get(key).weeks.push(number);
      });
    }
    return Array.from(entries.values());
  }

  function toMinutes(time) {
    var digits = time.split(":");
    return Number(digits[0]) * 60 + Number(digits[1]);
  }

  function renderTimeline(list, monday, today) {
    var times = Array.from(new Set(list.reduce(function (values, item) {
      values.push(item.start, item.end);
      return values;
    }, []))).sort();
    var grid = els.courseGrid;
    grid.innerHTML = "";
    var rows = times.slice(1).map(function (time, index) {
      var minutes = toMinutes(time) - toMinutes(times[index]);
      return Math.max(25, Math.min(72, minutes * 1.12)) + "px";
    }).join(" ");
    grid.style.setProperty("--course-rows", rows || "78px");
    var axis = el("div", "", "course-day course-axis");
    axis.appendChild(el("strong", "时间"));
    var axisBody = el("div", "", "course-lanes");
    times.slice(0,-1).forEach(function (time, index) {
      var label = el("small", time);
      label.style.gridRow = String(index + 1);
      axisBody.appendChild(label);
    });
    axis.appendChild(axisBody);
    grid.appendChild(axis);
    DAYS.forEach(function (label, index) {
      var date = dayString(monday + index);
      var column = el("div", "", "course-day" + (!termView && date === today ? " course-current" : ""));
      var title = el("strong", "周" + label);
      if (!termView) { title.appendChild(el("small", date.slice(5))); }
      column.appendChild(title);
      var laneBox = el("div", "", "course-lanes");
      var ends = [];
      list.filter(function (item) { return item.day === index + 1; })
        .sort(function (left, right) { return left.start.localeCompare(right.start); })
        .forEach(function (item) {
          var lane = ends.findIndex(function (end) { return end <= item.start; });
          if (lane < 0) { lane = ends.length; }
          ends[lane] = item.end;
          var card = courseCard(item, true);
          card.style.gridRow = (times.indexOf(item.start) + 1) + " / " + (times.indexOf(item.end) + 1);
          card.style.gridColumn = String(lane + 1);
          laneBox.appendChild(card);
        });
      laneBox.style.gridTemplateColumns = "repeat(" + Math.max(1, ends.length) + ", minmax(93px, 1fr))";
      column.appendChild(laneBox);
      grid.appendChild(column);
    });
  }

  function renderToday(table, today) {
    els.courseDayView.textContent = "今日";
    els.courseDayView.setAttribute("aria-pressed", String(todayView));
    els.courseWeekView.hidden = todayView;
    els.courseDayList.hidden = !todayView;
    if (!todayView) { return; }
    var number = currentWeek(table);
    els.courseDayList.innerHTML = "";
    var entries = number >= 1 && number <= table.weeks ? occurrences(table, number).filter(function (item) {
      return item.date === today;
    }) : [];
    entries.forEach(function (item) { els.courseDayList.appendChild(courseCard(item, false)); });
    if (!entries.length) { els.courseDayList.appendChild(el("p", "今天没有课程", "hint")); }
  }

  function render() {
    var table = activeTable();
    if (followCurrentWeek) { week = currentWeek(table); }
    var withinTerm = bounded(week, 1, table.weeks);
    els.courseTable.innerHTML = "";
    model.tables.forEach(function (entry) {
      var option = el("option", entry.name);
      option.value = entry.id;
      els.courseTable.appendChild(option);
    });
    els.courseTable.value = table.id;
    var monday = weekStart(table.start) + (week - 1) * 7;
    var dateRange = dayString(monday).slice(5) + " 至 " + dayString(monday + 6).slice(5);
    els.courseWeek.textContent = termView ? "全学期 · 第 1–" + table.weeks + " 周" :
      (withinTerm ? "第 " + week + " 周" : week < 1 ? "学期尚未开始" : "学期已结束") + " · " + dateRange;
    els.courseTermView.setAttribute("aria-pressed", String(termView));
    els.courseWeekPicker.innerHTML = "";
    var choose = el("option", "跳到周次");
    choose.value = "";
    els.courseWeekPicker.appendChild(choose);
    for (var number = 1; number <= table.weeks; number++) {
      var option = el("option", "第 " + number + " 周");
      option.value = String(number);
      els.courseWeekPicker.appendChild(option);
    }
    els.courseWeekPicker.value = termView || todayView || !withinTerm ? "" : String(week);
    els.coursePrev.disabled = !termView && week <= 1;
    els.courseNext.disabled = !termView && week >= table.weeks;
    var today = localDate(new Date());
    if (!todayView) {
      renderTimeline(termView ? termOccurrences(table) : withinTerm ? occurrences(table, week) : [], monday, today);
    }
    renderToday(table, today);
    var untimed = (table.untimed || []).filter(function (item) {
      return termView || (item.first <= week && week <= item.last);
    });
    els.courseUntimed.hidden = todayView || !untimed.length;
    els.courseUntimed.innerHTML = "";
    if (!els.courseUntimed.hidden) {
      els.courseUntimed.appendChild(el("strong", "未指定上课时间"));
      untimed.forEach(function (item) {
        els.courseUntimed.appendChild(el("div", item.name + " · 第 " + item.first + "–" + item.last +
          " 周" + (item.teacher ? " · " + item.teacher : ""), "hint"));
      });
    }
    renderUpcoming();
    if (!table.courses.length && !(table.untimed || []).length) { status("还没有课程，点「＋ 课程」添加"); }
  }

  function closeEditor() {
    if (els.courseForm.hidden && els.courseTableForm.hidden && els.courseSchoolForm.hidden) { return false; }
    els.courseForm.hidden = els.courseTableForm.hidden = els.courseSchoolForm.hidden = true;
    return true;
  }

  function setFields(form, entry, fields) {
    fields.forEach(function (field) { form.elements.namedItem(field).value = entry[field]; });
  }

  function value(form, name) { return form.elements.namedItem(name).value; }

  function openCourse(course, single) {
    closeEditor();
    var table = activeTable();
    editing = course ? course.id : "";
    onlyWeek = single;
    var change = course && course.changes[week];
    var entry = course || {name: "", teacher: "", color: "mint",
      first: termView || !bounded(week, 1, table.weeks) ? 1 : week, last: table.weeks,
      parity: "all", lead: -1, note: "", day: new Date().getDay() || 7, room: "", start: "08:00", end: "09:00"};
    var fields = Object.assign({}, entry, single && change && !change.cancelled ? change : {});
    setFields(els.courseForm, fields, ["name","teacher","color","first","last","parity","lead","note","day","room","start","end"]);
    els.courseSeriesFields.hidden = single;
    els.courseFormTitle.textContent = single ? "第 " + week + " 周调课" : (course ? "编辑课程" : "新课程");
    els.courseDelete.hidden = !course || single;
    var canMove = !termView && course && inWeek(course, week);
    els.courseMove.hidden = !canMove || single;
    els.courseSkip.hidden = !canMove || single || !!(change && change.cancelled);
    els.courseResetMove.hidden = termView || !change || single;
    els.courseEditStatus.textContent = "";
    els.courseForm.hidden = false;
    els.courseForm.scrollIntoView({block:"nearest"});
  }

  function saveTables(table, message) {
    var tables = model.tables.slice();
    var index = tables.findIndex(function (item) { return item.id === table.id; });
    if (index < 0) { tables.push(table); } else { tables[index] = table; }
    if (!save({tables:tables,active:table.id})) { return false; }
    closeEditor();
    render();
    var result = syncReminders();
    status(message + (result === "notifications" ? "。开启通知权限后才会收到课前提醒" :
      result ? "。课前提醒暂未更新" : ""));
    return true;
  }

  function changeOccurrence(change) {
    var table = activeTable();
    var courses = table.courses.map(function (item) {
      if (item.id !== editing) { return item; }
      var changes = Object.assign({}, item.changes);
      if (change) { changes[week] = change; } else { delete changes[week]; }
      return Object.assign({}, item, {changes:changes});
    });
    saveTables(Object.assign({}, table, {courses:courses}), "本周课程已更新");
  }

  function submitCourse(event) {
    event.preventDefault();
    var table = activeTable(), form = els.courseForm;
    var course = table.courses.find(function (item) { return item.id === editing; });
    try {
      var timing = slot({day:Number(value(form,"day")), start:value(form,"start"),
        end:value(form,"end"), room:value(form,"room")});
      if (onlyWeek && course) { changeOccurrence(timing); return; }
      if (!course && table.courses.length >= COURSE_LIMIT) { throw new Error("每张课表最多添加 " + COURSE_LIMIT + " 条课程安排"); }
      var entry = cleanCourse(Object.assign(timing, {
        id:editing || id(), name:value(form,"name"), teacher:value(form,"teacher"), color:value(form,"color"),
        first:Number(value(form,"first")), last:Number(value(form,"last")), parity:value(form,"parity"),
        lead:Number(value(form,"lead")), note:value(form,"note"), changes:course && course.changes
      }), table.weeks);
      var courses = course ? table.courses.map(function (item) { return item.id === editing ? entry : item; })
        : table.courses.concat(entry);
      saveTables(Object.assign({}, table, {courses:courses}), "课程已保存");
    } catch (error) {
      els.courseEditStatus.textContent = error.message;
    }
  }

  function openTable(create) {
    if (create && model.tables.length >= 12) { status("最多保存 12 张课表"); return; }
    closeEditor();
    var entry = create ? Object.assign(newTable(), {name:""}) : activeTable();
    editingTable = entry;
    els.courseTableFormTitle.textContent = create ? "新课表" : "课表设置";
    els.courseTableDelete.hidden = create;
    setFields(els.courseTableForm, entry, ["name","start","weeks"]);
    els.courseTableForm.hidden = false;
    els.courseTableForm.scrollIntoView({block:"nearest"});
  }

  function submitTable(event) {
    event.preventDefault();
    var form = els.courseTableForm;
    try {
      var table = cleanTable(Object.assign({}, editingTable, {name:value(form,"name"),
        start:value(form,"start"), weeks:Number(value(form,"weeks"))}));
      week = currentWeek(table);
      saveTables(table, "课表已保存");
    } catch (error) {
      status(error.message + "，学期周数须覆盖已录入课程");
    }
  }

  function csvTable(text, untimed) {
    var rows = [], row = [], cell = "", quoted = false;
    for (var i = 0; i < text.length; i++) {
      var character = text[i];
      if (character === '"') {
        if (quoted && text[i + 1] === '"') { cell += '"'; i++; }
        else if (quoted || !cell.length) { quoted = !quoted; }
        else { throw new Error("CSV 引号格式无效"); }
      } else if (character === "," && !quoted) {
        row.push(cell); cell = "";
      } else if ((character === "\n" || character === "\r") && !quoted) {
        if (character === "\r" && text[i + 1] === "\n") { i++; }
        row.push(cell);
        if (row.some(function (value) { return value.trim(); })) { rows.push(row); }
        row = []; cell = "";
      } else {
        cell += character;
      }
    }
    if (quoted) { throw new Error("CSV 存在未闭合的引号"); }
    row.push(cell);
    if (row.some(function (value) { return value.trim(); })) { rows.push(row); }
    if (rows.length < (untimed.length ? 1 : 2) || rows.length > COURSE_LIMIT + 1 ||
        rows[0].map(function (header) { return header.trim(); }).join(",") !== "课程,星期,开始,结束,教室,老师,起始周,结束周,周次") {
      throw new Error("请核对 CSV 列名和课程行数");
    }
    var table = newTable();
    table.name = "导入课表";
    table.start = activeTable().start;
    table.weeks = activeTable().weeks;
    table.untimed = untimed;
    untimed.forEach(function (item) { table.weeks = Math.max(table.weeks, item.last); });
    table.courses = rows.slice(1).map(function (line, index) {
      if (line.length !== 9) { throw new Error("CSV 第 " + (index + 2) + " 行列数有误"); }
      var parity = {"每周":"all", "单周":"odd", "双周":"even"}[line[8].trim()];
      if (line[8].trim() && !parity) { throw new Error("CSV 第 " + (index + 2) + " 行周次无效"); }
      var last = Number(line[7]) || table.weeks;
      table.weeks = Math.max(table.weeks, last);
      return {name:line[0],day:Number(line[1]),start:line[2].trim(),end:line[3].trim(),
        room:line[4],teacher:line[5],first:Number(line[6]) || 1,last:last,parity:parity};
    });
    return table;
  }

  function importTables(text, termStart, importedName, untimed) {
    text = text.replace(/^\uFEFF/, "").trim();
    var incoming;
    if (text[0] === "{") {
      var data = JSON.parse(text);
      if (!data || data.format !== "shijing-timetable" || data.version !== 1 || !Array.isArray(data.tables)) {
        throw new Error("时静备份格式无效");
      }
      incoming = data.tables;
    } else {
      incoming = [csvTable(text, untimed || [])];
      if (termStart) { incoming[0].start = termStart; incoming[0].name = importedName || "教务课表"; }
    }
    var current = localStorage.getItem(KEY) ? model.tables : [];
    if (!incoming.length || incoming.length + current.length > 12) {
      throw new Error("导入后最多保留 12 张课表");
    }
    var tables = incoming.map(function (value) {
      return Object.assign(cleanTable(value), {id:id()});
    });
    if (save({tables:current.concat(tables), active:tables[0].id})) {
      closeEditor();
      showCurrentWeek();
      syncReminders();
      status("已导入 " + tables.length + " 张课表");
      return true;
    }
    return false;
  }

  function init(confirm) {
    confirmAction = confirm;
    els = {};
    document.querySelectorAll(".course-page [id]").forEach(function (node) { els[node.id] = node; });
    model = load();
    week = currentWeek(activeTable());
    els.courseTable.addEventListener("change", function () {
      if (!save({tables:model.tables, active:els.courseTable.value})) { return; }
      closeEditor();
      status("");
      showCurrentWeek();
      syncReminders();
    });
    function selectWeek(number) {
      closeEditor();
      todayView = termView = followCurrentWeek = false;
      week = Math.max(1, Math.min(activeTable().weeks, number));
      render();
    }
    els.coursePrev.onclick = function () { selectWeek(week - 1); };
    els.courseNext.onclick = function () { selectWeek(week + 1); };
    els.courseToday.onclick = function () { closeEditor(); showCurrentWeek(); };
    els.courseDayView.onclick = function () {
      closeEditor();
      if (todayView) { showCurrentWeek(); return; }
      todayView = true;
      termView = false;
      followCurrentWeek = true;
      render();
    };
    els.courseWeekPicker.onchange = function () {
      var selected = Number(els.courseWeekPicker.value);
      if (!bounded(selected, 1, activeTable().weeks)) { return; }
      selectWeek(selected);
    };
    els.courseTermView.onclick = function () { closeEditor(); todayView = false; termView = true; render(); };
    els.courseAdd.onclick = function () { openCourse(null, false); };
    els.courseMove.onclick = function () {
      openCourse(activeTable().courses.find(function (course) { return course.id === editing; }), true);
    };
    els.courseSkip.onclick = function () { changeOccurrence({cancelled:true}); };
    els.courseResetMove.onclick = function () { changeOccurrence(null); };
    els.courseDelete.onclick = function () {
      confirmAction("删除课程", "删除这门课程及其调课记录和提醒？", function () {
        var table = activeTable();
        saveTables(Object.assign({},table,{courses:table.courses.filter(function (course) {
          return course.id !== editing;
        })}), "课程已删除");
      });
    };
    els.courseTableAdd.onclick = function () { openTable(true); };
    els.courseTableEdit.onclick = function () { openTable(false); };
    els.courseTableDelete.onclick = function () {
      confirmAction("删除课表", "删除这张课表及其全部课程？", function () {
        var tables = model.tables.filter(function (table) { return table.id !== editingTable.id; });
        if (!tables.length) { tables.push(newTable()); }
        if (save({tables:tables,active:tables[0].id})) {
          closeEditor();
          showCurrentWeek();
          syncReminders();
          status("课表已删除");
        }
      });
    };
    document.querySelectorAll("[data-course-close]").forEach(function (button) { button.onclick = closeEditor; });
    els.courseForm.addEventListener("submit", submitCourse);
    els.courseTableForm.addEventListener("submit", submitTable);
    els.courseNotice.onclick = function () {
      if (window.Android && window.Android.requestCourseReminderAccess) {
        window.Android.requestCourseReminderAccess();
      } else { status("课前提醒可在安卓应用中使用"); }
    };
    els.courseSchool.onclick = function () {
      if (window.Android && window.Android.openSchoolImport) { window.Android.openSchoolImport(); }
      else { status("请在安卓应用中打开教务网站"); }
    };
    var transparency = window.Android && window.Android.courseWidgetTransparency
      ? window.Android.courseWidgetTransparency() : 50;
    els.courseWidgetTransparency.value = String(transparency);
    els.courseWidgetTransparencyValue.textContent = transparency + "%";
    els.courseWidgetTransparency.oninput = function () {
      els.courseWidgetTransparencyValue.textContent = els.courseWidgetTransparency.value + "%";
    };
    els.courseWidgetTransparency.onchange = function () {
      if (window.Android && window.Android.setCourseWidgetTransparency) {
        window.Android.setCourseWidgetTransparency(Number(els.courseWidgetTransparency.value));
      }
    };
    function previewSchoolRows(periodTimes) {
      var unknown = 0;
      function field(value) { return '"' + String(value == null ? "" : value).replace(/"/g, '""') + '"'; }
      var lines = schoolRows.map(function (row) {
        var from = row.start || (periodTimes[row.periodStart] || [])[0] || "";
        var to = row.end || (periodTimes[row.periodEnd] || [])[1] || "";
        if (!from || !to) { unknown++; }
        return [row.name,row.day,from,to,row.room,row.teacher,row.first || 1,
          row.last || activeTable().weeks,row.parity || "每周"].map(field).join(",");
      });
      generatedPreview = "课程,星期,开始,结束,教室,老师,起始周,结束周,周次\n" + lines.join("\n");
      els.courseSchoolPreview.value = generatedPreview;
      var summary = "读到 " + lines.length + " 条课程安排";
      if (schoolUntimed.length) { summary += "，另有 " + schoolUntimed.length + " 门无固定时间的课程"; }
      els.courseSchoolStatus.textContent = summary + "。" + (unknown
        ? unknown + " 条安排缺少实际时间。请按节次填写，或直接编辑课程表格。"
        : "请核对开学日期、周次、时间和教室。");
    }
    window.onSchoolCourseRows = function (json, source) {
      try {
        var rows = JSON.parse(json);
        if (!Array.isArray(rows) || !rows.length) { throw new Error("页面没有可用课程"); }
        schoolRows = rows.filter(function (row) { return row && row.kind !== "untimed"; });
        schoolUntimed = rows.filter(function (row) {
          return row && row.kind === "untimed" && tidy(row.name, 60) && bounded(row.first, 1, 40) &&
            bounded(row.last, row.first, 40);
        });
        if (schoolRows.length > COURSE_LIMIT || schoolUntimed.length > 80) {
          status("课程数量超过单张课表的容量，无法完整导入");
          return;
        }
        previewSource = source === "pdf" ? "PDF 课表" : "教务课表";
        els.coursePreviewTitle.textContent = "核对" + previewSource;
        closeEditor();
        els.courseSchoolStart.value = activeTable().start;
        previewSchoolRows({});
        els.courseSchoolForm.hidden = false;
        els.courseSchoolForm.scrollIntoView({block:"nearest"});
      } catch (error) { status("无法读取该网页的课表，请尝试导入学校提供的 CSV"); }
    };
    els.courseSchoolFill.onclick = function () {
      if (els.courseSchoolPreview.value !== generatedPreview) {
        els.courseSchoolStatus.textContent = "你已修改表格，请直接在表格中补齐时间。";
        return;
      }
      var times = {};
      var lines = els.courseSchoolPeriods.value.trim().split(/\r?\n/);
      try {
        lines.forEach(function (line) {
          if (!line.trim()) { return; }
          var match = line.trim().match(/^(\d{1,2})\s*=\s*([0-2]\d:[0-5]\d)\s*-\s*([0-2]\d:[0-5]\d)$/);
          if (!match || !bounded(Number(match[1]), 1, 30)) { throw new Error("节次格式有误"); }
          var range = slot({day:1,start:match[2],end:match[3]});
          times[Number(match[1])] = [range.start, range.end];
        });
        previewSchoolRows(times);
      } catch (error) {
        els.courseSchoolStatus.textContent = "请按 1=08:00-08:45 的格式输入有效的时间。";
      }
    };
    els.courseSchoolForm.addEventListener("submit", function (event) {
      event.preventDefault();
      try {
        importTables(els.courseSchoolPreview.value, els.courseSchoolStart.value, previewSource, schoolUntimed);
      } catch (error) {
        els.courseSchoolStatus.textContent = "无法导入：" + error.message;
      }
    });
    els.coursePdf.onclick = function () {
      if (!window.Android || !window.Android.pickCoursePdf) {
        status("请在安卓应用中选择 PDF");
        return;
      }
      confirmAction("导入 PDF 课表", "最多 6 页。选中文件后，页面图像会发送至你在日程中配置的视觉 AI 接口。", function () {
        els.coursePdf.disabled = true;
        status("请选择课表 PDF");
        window.Android.pickCoursePdf();
      });
    };
    window.onCoursePdfProgress = function (message) { status(message); };
    window.onCoursePdf = function (json, error) {
      els.coursePdf.disabled = false;
      status(error || "");
      if (json) { window.onSchoolCourseRows(json, "pdf"); }
    };
    els.courseImport.onclick = function () {
      if (window.Android && window.Android.pickCourseBackup) { window.Android.pickCourseBackup(); }
      else { status("请在安卓应用中选择备份文件"); }
    };
    els.courseExport.onclick = function () {
      if (window.Android && window.Android.exportCourseBackup) {
        window.Android.exportCourseBackup(JSON.stringify({format:"shijing-timetable",version:1,tables:model.tables}));
      } else { status("请在安卓应用中导出备份"); }
    };
    window.onCourseBackup = function (text, message) {
      if (message) { status(message); }
      if (text) {
        try { importTables(text); } catch (error) { status("无法导入备份：" + error.message); }
      }
    };
    render();
    syncReminders();
    setInterval(function () {
      if (document.querySelector('[data-page="courses"].active')) {
        if (followCurrentWeek && week !== currentWeek(activeTable())) { render(); }
        else { renderUpcoming(); }
      }
    }, 30000);
  }

  window.ShiJingCourses = {
    init: init, refresh: showCurrentWeek, closeEditor: closeEditor,
    resume: function () { if (model) { syncReminders(); render(); } }
  };
})();
