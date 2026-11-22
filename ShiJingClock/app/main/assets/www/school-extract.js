(function () {
  "use strict";
  var weekday = "一二三四五六日";
  var tables = [];
  function safeTables(doc, depth) {
    Array.prototype.push.apply(tables, Array.prototype.slice.call(doc.querySelectorAll("table"), 0, 40));
    if (depth > 1) { return; }
    Array.prototype.slice.call(doc.querySelectorAll("iframe,frame"), 0, 8).forEach(function (frame) {
      try { if (frame.contentDocument) { safeTables(frame.contentDocument, depth + 1); } }
      catch (error) { /* Cross-origin frames stay inside the browser origin boundary. */ }
    });
  }
  function plain(node) {
    return (node.innerText || node.textContent || "").replace(/\u00a0/g, " ").trim();
  }
  function day(label) {
    var matched = label.match(/^(?:(?:星期|周)([一二三四五六日天1-7])|([一二三四五六日天1-7]))(?:\s|$|[（(])/);
    if (!matched) { return 0; }
    var text = matched[1] || matched[2];
    return Number(text) || (text === "天" ? 7 : weekday.indexOf(text) + 1);
  }
  function normalized(text) { return text.replace(/[：]/g, ":").replace(/[～~－—–至]/g, "-"); }
  function times(text) {
    var matches = normalized(text).match(/\b(?:[01]?\d|2[0-3]):[0-5]\d\b/g) || [];
    return matches.slice(0, 2).map(function (time) { return time.length === 4 ? "0" + time : time; });
  }
  function periods(text) {
    var match = normalized(text).match(/第?\s*(\d{1,2})\s*(?:-\s*(\d{1,2}))?\s*节/);
    return match ? [Number(match[1]), Number(match[2] || match[1])] : [];
  }
  var schoolTimes = [
    ["08:10","08:55"], ["09:05","09:50"], ["10:20","11:05"], ["11:15","12:00"],
    ["14:00","14:45"], ["14:55","15:40"], ["16:10","16:55"], ["17:05","17:50"],
    ["19:00","19:45"], ["19:55","20:40"]
  ];
  var fieldLabel = /(周数|周次|上课地点|教室|地点|授课教师|教师|老师|教学班组成|教学班|考核方式|选课备注|课程学时组成|周学时|总学时|学分)\s*:/g;
  function courseName(text) {
    return text.replace(/^(?:课程(?:名称)?\s*:\s*)/, "").replace(/[★◆◇●○\s]+$/, "").trim();
  }
  function listCourses(cell, number, slots, clock) {
    var block = normalized(plain(cell).replace(/[\uE000-\uF8FF]/g, "")).slice(0, 16000);
    var names = cell.querySelectorAll(".title,.courseName,.kcmc,.kcname,[data-course-name],strong,b");
    var starts = [0];
    var next = 0;
    Array.prototype.forEach.call(names, function (node) {
      var name = normalized(plain(node).replace(/[\uE000-\uF8FF]/g, ""));
      var index = name && block.indexOf(name, next);
      if (name && index >= 0) {
        if (index > 0 && block.charAt(index - 1).trim() === "" && block.charAt(index + name.length) !== "：" &&
            block.charAt(index + name.length) !== ":") { starts.push(index); }
        next = index + name.length;
      }
    });
    starts.push(block.length);
    var result = [];
    starts.slice(0, -1).forEach(function (start, index) {
      var text = block.slice(start, starts[index + 1]).trim();
      var labels = Array.from(text.matchAll(fieldLabel));
      if (!labels.length) { return; }
      var name = courseName(text.slice(0, labels[0].index));
      var fields = {};
      labels.forEach(function (label, i) {
        fields[label[1]] = text.slice(label.index + label[0].length,
          labels[i + 1] ? labels[i + 1].index : text.length).replace(/\s+/g, " ").trim();
      });
      var weeks = fields["周数"] || fields["周次"];
      if (!name || name.length > 60 || !weeks) { return; }
      var time = times(text);
      if (time.length < 2) { time = clock; }
      Array.from(weeks.matchAll(/(\d{1,2})(?:\s*-\s*(\d{1,2}))?\s*周?\s*(?:[（(]\s*([单双])\s*周?\s*[）)]|([单双])周)?/g)).forEach(function (range) {
        var first = Number(range[1]), last = Number(range[2] || range[1]);
        if (first < 1 || last < first || last > 40) { return; }
        var parity = range[3] || range[4];
        result.push({name:name,day:number,start:time[0] || "",end:time[1] || "",
          first:first,last:last,parity:parity ? parity + "周" : "每周",
          teacher:fields["授课教师"] || fields["教师"] || fields["老师"] || "",
          room:fields["上课地点"] || fields["教室"] || fields["地点"] || "",
          periodStart:slots[0],periodEnd:slots[1]});
      });
    });
    return result;
  }
  function readSemester(table) {
    var columns, number = 0, slots = [], clock = [], occupied = {};
    var courses = [], untimed = [];
    var location = table.ownerDocument && table.ownerDocument.location;
    var njtech = location && /^(?:[a-z0-9-]+\.)*njtech\.edu\.cn$/i.test(location.hostname);
    Array.prototype.slice.call(table.rows, 0, 250).forEach(function (row, rowIndex) {
      var cells = indexCells(row, rowIndex, occupied);
      var labels = cells.map(function (item) { return plain(item.cell).replace(/\s/g, ""); });
      var weekdayColumn = labels.findIndex(function (label) { return /^(?:星期|星期几|周几)$/.test(label); });
      var periodColumn = labels.findIndex(function (label) { return /^(?:节次|节数|节次时间)$/.test(label); });
      var courseColumn = labels.findIndex(function (label) { return /^(?:课表信息|课程信息|课程名称|课程)$/.test(label); });
      if (weekdayColumn >= 0 && periodColumn >= 0 && courseColumn >= 0) {
        columns = [cells[weekdayColumn].column, cells[periodColumn].column, cells[courseColumn].column];
        return;
      }
      if (!columns) { return; }
      cells.forEach(function (item) {
        var value = normalized(plain(item.cell));
        if (/^(?:其他|其它)课程\s*:/.test(value)) {
          value.replace(/^(?:其他|其它)课程\s*:/, "").split(/[;；]/).forEach(function (line) {
            var info = line.match(/^\s*(.+?)[★◆]\s*(.*?)\s*(?:[（(]共\d+周[）)])?\s*\/\s*(\d{1,2})(?:\s*-\s*(\d{1,2}))?\s*周/);
            if (info) {
              untimed.push({kind:"untimed",name:courseName(info[1]),teacher:info[2].trim(),
                first:Number(info[3]),last:Number(info[4] || info[3])});
            }
          });
          return;
        }
        if (item.column === columns[0] && value) { number = day(value); slots = []; clock = []; }
        if (item.column === columns[1] && value) {
          slots = periods(value);
          clock = times(value);
          if (!slots.length) {
            var range = value.replace(/\s/g, "").match(/^(\d{1,2})(?:-(\d{1,2}))?$/);
            if (range) { slots = [Number(range[1]), Number(range[2] || range[1])]; }
          }
          if (njtech && clock.length < 2 && schoolTimes[slots[0] - 1] && schoolTimes[slots[1] - 1]) {
            clock = [schoolTimes[slots[0] - 1][0], schoolTimes[slots[1] - 1][1]];
          }
        }
        if (item.column === columns[2] && number && slots.length) {
          Array.prototype.push.apply(courses, listCourses(item.cell, number, slots, clock));
        }
      });
    });
    return courses.concat(untimed);
  }
  function entry(block, number, label) {
    var blockText = plain(block);
    if (!blockText || blockText.length > 1500) { return null; }
    var nameNode = block.querySelector(".title,.courseName,.kcmc,.kcname,[data-course-name]");
    var lines = blockText.split(/[\n\r]+/).map(function (line) { return line.trim(); }).filter(Boolean);
    var name = nameNode ? plain(nameNode) : lines[0].replace(/^(课程(?:名称)?)[：:]\s*/, "");
    if (!name || name.length > 60 || /^(?:\d+|[上中下晚]午|节次|时间|全部)$/.test(name) ||
        (!/[^\d:\s-]/.test(name))) { return null; }
    var info = normalized(blockText);
    var weeks = info.match(/(?:第\s*)?(\d{1,2})\s*(?:-\s*(\d{1,2}))?\s*周/);
    var time = times(info);
    if (time.length < 2) { time = times(label); }
    var slots = periods(info);
    if (!slots.length) { slots = periods(label); }
    var teacher = info.match(/(?:授课教师|教师|老师)\s*:\s*([^\n]+)/);
    var room = info.match(/(?:上课地点|教室|地点)\s*:\s*([^\n]+)/);
    if (!room) {
      var roomLine = lines.slice(1).find(function (line) { return /(?:教室|教学楼|实验楼|校区|[A-Z]-?\d{2,})/.test(line); });
      if (roomLine) { room = ["", roomLine]; }
    }
    return {name:name,day:number,start:time[0] || "",end:time[1] || "",
      first:weeks ? Number(weeks[1]) : 1,last:weeks ? Number(weeks[2] || weeks[1]) : null,
      parity:/单周|\(单\)|（单）/.test(info) ? "单周" : /双周|\(双\)|（双）/.test(info) ? "双周" : "每周",
      teacher:teacher ? teacher[1].trim().slice(0,40) : "",room:room ? room[1].trim().slice(0,60) : "",
      periodStart:slots[0] || 0,periodEnd:slots[1] || 0};
  }
  function indexCells(row, rowIndex, occupied) {
    var cursor = 0;
    return Array.prototype.slice.call(row.cells, 0, 35).map(function (cell) {
        while (occupied[cursor] > rowIndex) { cursor++; }
        var start = cursor;
        for (var i = 0; i < Math.min(cell.colSpan || 1, 35); i++) {
          occupied[cursor++] = rowIndex + Math.min(cell.rowSpan || 1, 250);
        }
        return {cell:cell,column:start};
    });
  }
  function read(table) {
    var labels = {};
    var occupied = {};
    var result = [];
    Array.prototype.slice.call(table.rows, 0, 70).forEach(function (row, rowIndex) {
      var cells = indexCells(row, rowIndex, occupied);
      var header = cells.map(function (item) { return day(plain(item.cell)); });
      if (header.filter(Boolean).length >= 3) {
        cells.forEach(function (item, i) { if (header[i]) { labels[item.column] = header[i]; } });
        return;
      }
      if (!Object.keys(labels).length) { return; }
      var label = cells.filter(function (item) { return !labels[item.column]; }).map(function (item) {
        return plain(item.cell);
      }).join(" ");
      cells.forEach(function (item) {
        var number = labels[item.column];
        if (!number || item.cell.querySelector("table")) { return; }
        var named = item.cell.querySelectorAll(".kbcontent,.course-item,.courseItem");
        var blocks = named.length ? Array.prototype.slice.call(named, 0, 10) : [item.cell];
        blocks.forEach(function (block) {
          var found = entry(block, number, label);
          if (found) { result.push(found); }
        });
      });
    });
    return result.slice(0,80);
  }
  safeTables(document, 0);
  var best = [], semester = [];
  tables.forEach(function (table) {
    var listed = readSemester(table);
    if (listed.length > semester.length) { semester = listed; }
    var candidate = read(table);
    if (candidate.length > best.length) { best = candidate; }
  });
  return semester.length ? semester : best;
})();
