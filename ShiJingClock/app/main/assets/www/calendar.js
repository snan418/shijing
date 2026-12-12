(function () {
  "use strict";

  function chineseDayName(day) {
    var digits = ["", "一", "二", "三", "四", "五", "六", "七", "八", "九", "十"];
    if (day <= 0 || day > 30) {
      return "";
    }
    if (day <= 10) {
      return day === 10 ? "初十" : "初" + digits[day];
    }
    if (day < 20) {
      return "十" + digits[day - 10];
    }
    if (day === 20) {
      return "二十";
    }
    if (day < 30) {
      return "廿" + digits[day - 20];
    }
    return "三十";
  }

  function chineseMonthName(month, isLeap) {
    var names = ["", "正", "二", "三", "四", "五", "六", "七", "八", "九", "十", "冬", "腊"];
    var name = month >= 1 && month <= 12 ? names[month] + "月" : "";
    return (isLeap ? "闰" : "") + name;
  }

  function parseMonthNumber(name) {
    var clean = String(name || "").replace(/^闰/, "");
    var map = {
      "正月": 1, "一月": 1,
      "二月": 2, "三月": 3, "四月": 4, "五月": 5, "六月": 6,
      "七月": 7, "八月": 8, "九月": 9, "十月": 10,
      "冬月": 11, "十一月": 11, "腊月": 12, "十二月": 12
    };
    if (map[clean]) {
      return map[clean];
    }
    var match = clean.match(/[0-9]+/);
    return match ? Number(match[0]) : 0;
  }

  function parseDayNumber(value) {
    if (typeof value === "number") {
      return value;
    }
    var text = String(value || "");
    if (/^\d+$/.test(text)) {
      return Number(text);
    }
    var map = {
      "初一": 1, "初二": 2, "初三": 3, "初四": 4, "初五": 5,
      "初六": 6, "初七": 7, "初八": 8, "初九": 9, "初十": 10,
      "十一": 11, "十二": 12, "十三": 13, "十四": 14, "十五": 15,
      "十六": 16, "十七": 17, "十八": 18, "十九": 19, "二十": 20,
      "廿一": 21, "廿二": 22, "廿三": 23, "廿四": 24, "廿五": 25,
      "廿六": 26, "廿七": 27, "廿八": 28, "廿九": 29, "三十": 30
    };
    return map[text] || 0;
  }

  function ganzhiForYear(year) {
    var stems = "甲乙丙丁戊己庚辛壬癸";
    var branches = "子丑寅卯辰巳午未申酉戌亥";
    var zodiacs = "鼠牛虎兔龙蛇马羊猴鸡狗猪";
    var stem = stems[((year - 4) % 10 + 10) % 10];
    var branch = branches[((year - 4) % 12 + 12) % 12];
    var zodiac = zodiacs[((year - 4) % 12 + 12) % 12];
    return { name: stem + branch, zodiac: zodiac };
  }

  function lunarFestival(month, day, date) {
    if (month === 1 && day === 1) { return "春节"; }
    if (month === 1 && day === 15) { return "元宵"; }
    if (month === 5 && day === 5) { return "端午"; }
    if (month === 7 && day === 7) { return "七夕"; }
    if (month === 8 && day === 15) { return "中秋"; }
    if (month === 9 && day === 9) { return "重阳"; }
    if (month === 12 && day === 8) { return "腊八"; }
    if (month === 12 && day >= 29) {
      var next = new Date(date.getTime() + 86400000);
      var nextLunar = getLunarInfo(next);
      if (nextLunar && nextLunar.month === 1 && nextLunar.day === 1) {
        return "除夕";
      }
    }
    return "";
  }

  function getLunarInfo(date) {
    var result = null;

    try {
      if (window.Intl && Intl.DateTimeFormat) {
        var formatter = new Intl.DateTimeFormat("zh-CN-u-ca-chinese", {
          year: "numeric",
          month: "long",
          day: "numeric"
        });
        var parts = formatter.formatToParts(date);
        var monthName = "";
        var dayValue = "";
        var yearName = "";
        parts.forEach(function (part) {
          if (part.type === "month") { monthName = part.value; }
          if (part.type === "day") { dayValue = part.value; }
          if (part.type === "yearName") { yearName = part.value; }
        });
        var day = parseDayNumber(dayValue);
        var month = parseMonthNumber(monthName);
        if (month && day) {
          result = {
            month: month,
            day: day,
            isLeap: String(monthName).indexOf("闰") === 0,
            monthName: monthName,
            dayName: chineseDayName(day),
            yearName: yearName
          };
        }
      }
    } catch (e) {
      result = null;
    }

    if (!result && window.JingshiLunar && window.JingshiLunar.solarToLunar) {
      var lunar = window.JingshiLunar.solarToLunar(
        date.getFullYear(),
        date.getMonth() + 1,
        date.getDate()
      );
      if (lunar) {
        result = {
          month: lunar.month,
          day: lunar.day,
          isLeap: lunar.isLeap,
          monthName: chineseMonthName(lunar.month, lunar.isLeap),
          dayName: chineseDayName(lunar.day),
          yearName: ""
        };
      }
    }

    if (!result) {
      return null;
    }

    if (!result.yearName) {
      result.yearName = "";
    }
    if (!result.monthName) {
      result.monthName = chineseMonthName(result.month, result.isLeap);
    }
    if (!result.dayName) {
      result.dayName = chineseDayName(result.day);
    }
    if (!result.yearName) {
      var lunarYear = date.getFullYear();
      var fallback = window.JingshiLunar && window.JingshiLunar.solarToLunar(
        date.getFullYear(), date.getMonth() + 1, date.getDate()
      );
      if (fallback) {
        lunarYear = fallback.year;
      }
      var gz = ganzhiForYear(lunarYear);
      result.yearName = gz.name;
      result.zodiac = gz.zodiac;
    } else {
      var branch = result.yearName.charAt(1);
      var branchIndex = "子丑寅卯辰巳午未申酉戌亥".indexOf(branch);
      result.zodiac = branchIndex >= 0 ? "鼠牛虎兔龙蛇马羊猴鸡狗猪".charAt(branchIndex) : "";
    }
    if (!result.isLeap) {
      result.festival = lunarFestival(result.month, result.day, date);
    } else {
      result.festival = "";
    }
    return result;
  }

  window.ShiJingCalendar = { lunarInfo: getLunarInfo };
})();
