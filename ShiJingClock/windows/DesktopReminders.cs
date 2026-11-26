using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Media;
using System.Text;
using System.Text.RegularExpressions;
using System.Web.Script.Serialization;
using System.Windows.Forms;

namespace ShiJingClock.Windows
{
    internal sealed class DesktopReminders : IDisposable
    {
        private const int MaximumQueueLength = 3200;
        private const int MaximumJsonLength = 1000000;
        private const long DayMilliseconds = 86400000;
        private const long MaximumDate = 253402300799999;
        private static readonly Regex TaskId = new Regex(@"\A[A-Za-z0-9_-]{1,64}\z");
        private readonly Form owner;
        private readonly Action<string, string> callWeb;
        private readonly string path;
        private readonly object gate = new object();
        private readonly JavaScriptSerializer json = new JavaScriptSerializer { MaxJsonLength = 4 * MaximumJsonLength };
        private readonly Timer timer;
        private readonly NotifyIcon notification;
        private Dictionary<string, Reminder> tasks = new Dictionary<string, Reminder>(StringComparer.Ordinal);
        private List<Course> courses = new List<Course>();
        private bool disposed;
        private bool courseNotification;
        private long hideNotificationAt;
        private AlarmWindow alarm;

        internal DesktopReminders(Form owner, Action<string, string> callWeb)
            : this(owner, callWeb, Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                "ShiJingClock", "reminders.json")) { }

        internal DesktopReminders(Form owner, Action<string, string> callWeb, string path)
        {
            this.owner = owner;
            this.callWeb = callWeb;
            this.path = path;
            Restore();
            notification = new NotifyIcon { Icon = SystemIcons.Information, Text = "时静提醒", Visible = false };
            notification.BalloonTipClicked += (sender, args) =>
            {
                if (owner.IsDisposed) return;
                owner.Show();
                if (owner.WindowState == FormWindowState.Minimized) owner.WindowState = FormWindowState.Normal;
                owner.Activate();
                if (courseNotification) callWeb("openCoursePanel", "");
            };
            timer = new Timer { Interval = 800 };
            timer.Tick += (sender, args) => ProcessDue();
            timer.Start();
        }

        internal string UpdateReminder(string id, string title, long due, string mode)
        {
            if (id == null || !TaskId.IsMatch(id)) return "failed";
            if (mode == "system_alarm") mode = "alarm";
            bool cancel = mode == "none";
            if (!cancel && ((mode != "notification" && mode != "alarm") || string.IsNullOrWhiteSpace(title) ||
                title.Length > 180 || due <= Now() || due > MaximumDate)) return "failed";
            lock (gate)
            {
                if (disposed) return "failed";
                if (cancel && !tasks.ContainsKey(id)) return "";
                if (!cancel && tasks.Count >= 1024 && !tasks.ContainsKey(id)) return "failed";
                var next = new Dictionary<string, Reminder>(tasks, StringComparer.Ordinal);
                if (cancel) next.Remove(id);
                else next[id] = new Reminder { title = title.Trim(), due = due, mode = mode };
                if (!Save(next, courses)) return "failed";
                tasks = next;
                return "";
            }
        }

        internal string SetCourseReminders(string queue)
        {
            if (queue == null || queue.Length > MaximumJsonLength) return "failed";
            lock (gate)
            {
                if (disposed) return "failed";
                try
                {
                    List<Course> next = json.Deserialize<List<Course>>(queue);
                    if (!ValidCourses(next)) return "failed";
                    if (courses.Count == next.Count && courses.Zip(next, SameCourse).All(same => same)) return "";
                    if (!Save(tasks, next)) return "failed";
                    courses = next;
                    return "";
                }
                catch (ArgumentException) { return "failed"; }
                catch (InvalidOperationException) { return "failed"; }
            }
        }

        internal bool CanUseSystemClock(long due) { return due > Now() && due <= MaximumDate; }

        internal void OpenSystemClock(string title, long due) { OpenSettings("ms-clock:"); }
        internal void RequestReminderAccess(string reason, string mode) { OpenSettings("ms-settings:notifications"); }

        internal void RequestCourseReminderAccess()
        {
            callWeb("onCourseBackup", "null,\"课前提醒使用 Windows 通知，保持时静在系统托盘运行。\"");
            OpenSettings("ms-settings:notifications");
        }

        private static void OpenSettings(string uri)
        {
            try { Process.Start(new ProcessStartInfo(uri) { UseShellExecute = true }); }
            catch (System.ComponentModel.Win32Exception) { }
            catch (InvalidOperationException) { }
        }

        private static bool ValidCourses(List<Course> entries)
        {
            if (entries == null || entries.Count > MaximumQueueLength) return false;
            long previous = 0;
            foreach (Course entry in entries)
            {
                if (entry == null || entry.at <= 0 || entry.at < previous || entry.start < entry.at ||
                    entry.start > MaximumDate || string.IsNullOrWhiteSpace(entry.text) || entry.text.Length > 180)
                    return false;
                previous = entry.at;
            }
            return true;
        }

        private static bool SameCourse(Course left, Course right)
        {
            return left.at == right.at && left.start == right.start && left.text == right.text;
        }

        private void Restore()
        {
            try
            {
                var file = new FileInfo(path);
                if (!file.Exists || file.Length > 4 * MaximumJsonLength) return;
                ReminderState saved = json.Deserialize<ReminderState>(File.ReadAllText(path, Encoding.UTF8));
                if (saved == null) return;
                if (ValidCourses(saved.courses)) courses = saved.courses;
                if (saved.tasks == null || saved.tasks.Count > 1024) return;
                foreach (KeyValuePair<string, Reminder> pair in saved.tasks)
                {
                    Reminder entry = pair.Value;
                    if (TaskId.IsMatch(pair.Key) && entry != null && entry.due > 0 && entry.due <= MaximumDate &&
                        !string.IsNullOrWhiteSpace(entry.title) && entry.title.Length <= 180 &&
                        (entry.mode == "notification" || entry.mode == "alarm"))
                        tasks.Add(pair.Key, entry);
                }
            }
            catch (IOException) { }
            catch (UnauthorizedAccessException) { }
            catch (ArgumentException) { }
            catch (InvalidOperationException) { }
        }

        private bool Save(Dictionary<string, Reminder> taskEntries, List<Course> courseEntries)
        {
            string temporary = path + ".tmp";
            try
            {
                Directory.CreateDirectory(Path.GetDirectoryName(path));
                File.WriteAllText(temporary, json.Serialize(new ReminderState
                {
                    tasks = taskEntries, courses = courseEntries
                }), new UTF8Encoding(false));
                if (File.Exists(path)) File.Replace(temporary, path, null);
                else File.Move(temporary, path);
                return true;
            }
            catch (IOException) { return false; }
            catch (UnauthorizedAccessException) { return false; }
            catch (InvalidOperationException) { return false; }
        }

        private void ProcessDue()
        {
            long now = Now();
            if (hideNotificationAt != 0 && now >= hideNotificationAt)
            {
                notification.Visible = false;
                hideNotificationAt = 0;
            }
            List<Reminder> pendingTasks;
            List<Course> pendingCourses;
            lock (gate)
            {
                if (disposed) return;
                var due = tasks.Where(item => item.Value.due <= now).ToList();
                int courseCount = courses.TakeWhile(item => item.at <= now).Count();
                if (due.Count == 0 && courseCount == 0) return;
                var nextTasks = new Dictionary<string, Reminder>(tasks, StringComparer.Ordinal);
                foreach (var item in due) nextTasks.Remove(item.Key);
                var nextCourses = courses.Skip(courseCount).ToList();
                if (!Save(nextTasks, nextCourses)) return;
                pendingTasks = due.Select(item => item.Value).Where(item => now - item.due <= DayMilliseconds)
                    .OrderBy(item => item.due).ToList();
                pendingCourses = courses.Take(courseCount).Where(item => now - item.start <= 120000).ToList();
                tasks = nextTasks;
                courses = nextCourses;
            }

            var alert = pendingTasks.Where(item => item.mode == "alarm").Select(item => item.title).ToList();
            if (alert.Count > 0)
            {
                if (alarm == null || alarm.IsDisposed)
                {
                    alarm = new AlarmWindow(alert);
                    alarm.Show();
                }
                else alarm.Add(alert);
            }
            var notices = pendingTasks.Where(item => item.mode == "notification").Select(item => item.title)
                .Concat(pendingCourses.Select(item => item.text)).ToList();
            if (notices.Count == 0) return;
            courseNotification = pendingCourses.Count > 0;
            string body = string.Join(Environment.NewLine, notices.Take(3));
            if (notices.Count > 3) body += Environment.NewLine + "另有 " + (notices.Count - 3) + " 条提醒";
            notification.Visible = true;
            notification.ShowBalloonTip(9000, courseNotification ? "时静课前提醒" : "时静日程提醒", body, ToolTipIcon.Info);
            hideNotificationAt = now + 30000;
        }

        private static long Now() { return DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(); }

        public void Dispose()
        {
            lock (gate)
            {
                if (disposed) return;
                disposed = true;
            }
            timer.Dispose();
            notification.Visible = false;
            notification.Dispose();
            if (alarm != null && !alarm.IsDisposed) alarm.Close();
        }

        public sealed class Reminder
        {
            public string title { get; set; }
            public long due { get; set; }
            public string mode { get; set; }
        }

        public sealed class Course
        {
            public long at { get; set; }
            public long start { get; set; }
            public string text { get; set; }
        }

        public sealed class ReminderState
        {
            public Dictionary<string, Reminder> tasks { get; set; }
            public List<Course> courses { get; set; }
        }

        private sealed class AlarmWindow : Form
        {
            private readonly Label content;
            private SoundPlayer sound;
            private Timer beep;

            internal AlarmWindow(IEnumerable<string> titles)
            {
                Text = "时静闹钟";
                ClientSize = new Size(410, 210);
                FormBorderStyle = FormBorderStyle.FixedDialog;
                StartPosition = FormStartPosition.CenterScreen;
                ShowIcon = false;
                TopMost = true;
                MaximizeBox = false;
                MinimizeBox = false;
                BackColor = Color.FromArgb(20, 30, 45);
                ForeColor = Color.White;
                Padding = new Padding(20);
                content = new Label { Dock = DockStyle.Fill, Font = new Font(Font.FontFamily, 14f) };
                var dismiss = new Button { Text = "关闭闹钟", Dock = DockStyle.Bottom, Height = 40, ForeColor = Color.Black };
                dismiss.Click += (sender, args) => Close();
                Controls.Add(content);
                Controls.Add(dismiss);
                AcceptButton = dismiss;
                Add(titles);
                Shown += (sender, args) => Ring();
            }

            internal void Add(IEnumerable<string> titles)
            {
                string next = content.Text + (content.Text.Length == 0 ? "" : Environment.NewLine)
                    + string.Join(Environment.NewLine, titles);
                content.Text = next.Length > 500 ? next.Substring(next.Length - 500) : next;
                if (Visible) Activate();
            }

            private void Ring()
            {
                string media = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Windows), "Media", "Alarm01.wav");
                if (File.Exists(media))
                {
                    try
                    {
                        sound = new SoundPlayer(media);
                        sound.PlayLooping();
                        return;
                    }
                    catch (InvalidOperationException) { }
                    catch (FileNotFoundException) { }
                    catch (TimeoutException) { }
                }
                SystemSounds.Exclamation.Play();
                beep = new Timer { Interval = 2200 };
                beep.Tick += (sender, args) => SystemSounds.Exclamation.Play();
                beep.Start();
            }

            protected override void Dispose(bool disposing)
            {
                if (disposing)
                {
                    if (sound != null) { sound.Stop(); sound.Dispose(); }
                    if (beep != null) beep.Dispose();
                }
                base.Dispose(disposing);
            }
        }
    }
}
