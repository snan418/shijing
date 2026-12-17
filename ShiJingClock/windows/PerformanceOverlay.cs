using System;
using System.Collections;
using System.Collections.Generic;
using System.Drawing;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Windows.Forms;

namespace ShiJingClock.Windows
{
    internal sealed class PerformanceOverlay : IDisposable
    {
        private static readonly string[] Supported = { "fps", "cpu", "gpu", "memory", "network", "disk", "battery" };
        private readonly Form owner;
        private readonly Action openSettings;
        private readonly Action dismissed;
        private readonly string positionFile;
        private string[] metrics = { "fps", "cpu", "memory" };
        private PerformanceOverlayWindow window;
        private PcSnapshot last;

        internal PerformanceOverlay(Form owner, string folder, Action openSettings, Action dismissed)
        {
            this.owner = owner;
            this.openSettings = openSettings;
            this.dismissed = dismissed;
            positionFile = Path.Combine(folder, "performance-overlay-position.txt");
        }

        internal bool Enabled
        {
            get { return window != null; }
            set
            {
                if (value == Enabled) return;
                if (!value)
                {
                    CloseWindow();
                    return;
                }

                var form = new PerformanceOverlayWindow(openSettings, SavePosition);
                window = form;
                form.FormClosed += delegate
                {
                    if (window != form) return;
                    window = null;
                    last = null;
                    dismissed();
                };
                Update(null);
                form.Place(ReadPosition(), Screen.FromControl(owner).WorkingArea);
                form.Show();
            }
        }

        internal void SetMetrics(string csv)
        {
            if (csv == null || csv.Length > 160) return;
            string[] chosen = csv.Split(',');
            metrics = Supported.Where(key => chosen.Contains(key)).ToArray();
            if (Enabled) Update(last);
        }

        internal void Update(PcSnapshot snapshot)
        {
            last = snapshot;
            if (window == null) return;
            var data = snapshot == null ? null : snapshot.Sample;
            var readings = new List<Reading>();
            foreach (string metric in metrics)
            {
                switch (metric)
                {
                    case "fps":
                        object fps = Value(data, "fps");
                        double? number = Number(fps, "value");
                        string source = Value(fps, "source") as string;
                        string tracking = Value(data, "fpsTracking") as string;
                        string hint = FrameTrackingHint(tracking);
                        string heading = source == "dwm" || tracking == "off" ? "桌面合成帧率"
                            : source == "presentmon" || hint.Length != 0 ? "前台应用帧率" : "实时帧率";
                        string missing = tracking == "permission" ? "缺少权限" :
                            tracking == "self" ? "切换应用" : tracking == "waiting" ? "等待画面" :
                            tracking == "unavailable" ? "采集不可用" : "—";
                        readings.Add(new Reading(heading, number.HasValue
                            ? number.Value.ToString("0.#", CultureInfo.InvariantCulture) + " FPS" : missing, hint));
                        break;
                    case "cpu":
                        readings.Add(new Reading("CPU", Percent(Number(Value(data, "cpu"), "percent"))));
                        break;
                    case "gpu":
                        readings.Add(new Reading("GPU", Percent(Percentages(Value(data, "gpus")).Max())));
                        break;
                    case "memory":
                        readings.Add(new Reading("内存", Percent(Number(Value(data, "memory"), "percent"))));
                        break;
                    case "network":
                        readings.Add(new Reading("网络", Rate(Value(data, "network"), "receiveBytesPerSec", "sendBytesPerSec")));
                        break;
                    case "disk":
                        readings.Add(new Reading("磁盘", Rate(Value(data, "disks"), "readBytesPerSec", "writeBytesPerSec")));
                        break;
                    case "battery":
                        readings.Add(new Reading("最低外设电量", LowestBattery(Value(data, "wirelessDevices"))));
                        break;
                }
            }
            window.SetReadings(readings);
        }

        private static string FrameTrackingHint(string tracking)
        {
            switch (tracking)
            {
                case "waiting": return "等待前台应用提交画面。";
                case "self": return "请切换到要测量的游戏或应用。";
                case "off": return "仅显示 Windows 报告的桌面合成帧率。";
                case "permission": return "缺少性能日志采集权限，请在时静的性能检测页查看说明。";
                case "unavailable": return "前台应用帧率采集暂不可用。";
                case "active": return "正在读取前台应用提交的帧率。";
                default: return "";
            }
        }

        private Point? ReadPosition()
        {
            try
            {
                if (!File.Exists(positionFile) || new FileInfo(positionFile).Length > 32) return null;
                string[] parts = File.ReadAllText(positionFile).Split(',');
                int x, y;
                if (parts.Length == 2 && Int32.TryParse(parts[0], NumberStyles.Integer, CultureInfo.InvariantCulture, out x)
                    && Int32.TryParse(parts[1], NumberStyles.Integer, CultureInfo.InvariantCulture, out y))
                    return new Point(x, y);
            }
            catch (IOException) { }
            catch (UnauthorizedAccessException) { }
            return null;
        }

        private void SavePosition(Point position)
        {
            try
            {
                Directory.CreateDirectory(Path.GetDirectoryName(positionFile));
                File.WriteAllText(positionFile, position.X.ToString(CultureInfo.InvariantCulture) + ","
                    + position.Y.ToString(CultureInfo.InvariantCulture));
            }
            catch (IOException) { }
            catch (UnauthorizedAccessException) { }
        }

        private void CloseWindow()
        {
            var form = window;
            window = null;
            last = null;
            if (form != null) form.Close();
        }

        public void Dispose() { CloseWindow(); }

        private sealed class Reading
        {
            internal readonly string Heading, Value, Hint;

            internal Reading(string heading, string value, string hint = "")
            {
                Heading = heading;
                Value = value;
                Hint = hint;
            }
        }

        internal static string ClockSummary(PcSnapshot snapshot)
        {
            var data = snapshot == null ? null : snapshot.Sample;
            return "CPU  " + Percent(Number(Value(data, "cpu"), "percent")) +
                "     内存  " + Percent(Number(Value(data, "memory"), "percent"));
        }

        private static object Value(object source, string key)
        {
            var dict = source as IDictionary;
            return dict == null ? null : dict[key];
        }

        private static double? Number(object source, string key)
        {
            object value = Value(source, key);
            if (!(value is int || value is long || value is float || value is double || value is decimal)) return null;
            double number = Convert.ToDouble(value, CultureInfo.InvariantCulture);
            return !Double.IsNaN(number) && !Double.IsInfinity(number) && number >= 0 ? (double?)number : null;
        }

        private static IEnumerable<double?> Numbers(object rows, string field)
        {
            var array = rows as IEnumerable;
            if (array == null || rows is string) return Enumerable.Empty<double?>();
            return array.Cast<object>().Select(row => Number(row, field)).Where(number => number.HasValue);
        }

        private static IEnumerable<double?> Percentages(object rows)
        {
            return Numbers(rows, "percent").Where(number => number <= 100);
        }

        private static string Format(double value)
        {
            return value.ToString(value < 10 ? "0.#" : "0", CultureInfo.InvariantCulture);
        }

        private static string Percent(double? value)
        {
            return value.HasValue && value <= 100 ? Format(value.Value) + "%" : "—";
        }

        private static string LowestBattery(object rows)
        {
            var devices = rows as IEnumerable;
            if (devices == null || rows is string) return "—";
            double? lowest = null;
            bool charging = false;
            foreach (object device in devices)
            {
                double? level = Number(device, "percent");
                if (!level.HasValue || level > 100 || (lowest.HasValue && level >= lowest)) continue;
                lowest = level;
                charging = true.Equals(Value(device, "charging"));
            }
            return Percent(lowest) + (charging ? " · 充电中" : "");
        }

        private static string Rate(object rows, string first, string second)
        {
            var values = Numbers(rows, first).Concat(Numbers(rows, second)).ToArray();
            if (values.Length == 0) return "—";
            double amount = values.Sum().GetValueOrDefault();
            if (Double.IsInfinity(amount)) return "—";
            int unit = 0;
            string[] suffix = { "B/s", "KiB/s", "MiB/s", "GiB/s", "TiB/s" };
            while (amount >= 1024 && unit < suffix.Length - 1)
            {
                amount /= 1024;
                unit++;
            }
            return Format(amount) + " " + suffix[unit];
        }

        private sealed class PerformanceOverlayWindow : Form
        {
            private static readonly Color Surface = Color.FromArgb(19, 31, 47);
            private static readonly Color Foreground = Color.FromArgb(237, 246, 251);
            private static readonly Color Muted = Color.FromArgb(175, 195, 212);
            private readonly Font textFont = new Font("Microsoft YaHei UI", 9f);
            private readonly Font numberFont = new Font("Microsoft YaHei UI", 9f, FontStyle.Bold);
            private readonly ToolTip tips = new ToolTip { ShowAlways = true };
            private readonly Label title = new Label();
            private readonly Label empty = new Label();
            private readonly Button preferences;
            private readonly Button dismiss;
            private readonly Action<Point> savePosition;
            private readonly List<Label> headings = new List<Label>();
            private readonly List<Label> values = new List<Label>();
            private Point dragOrigin, dragLocation;
            private bool dragging;
            private int rowCount;

            internal PerformanceOverlayWindow(Action openSettings, Action<Point> savePosition)
            {
                this.savePosition = savePosition;
                Text = "时静性能";
                TopMost = true;
                ShowInTaskbar = false;
                StartPosition = FormStartPosition.Manual;
                FormBorderStyle = FormBorderStyle.None;
                AutoScaleMode = AutoScaleMode.None;
                BackColor = Surface;
                ForeColor = Foreground;
                DoubleBuffered = true;

                title.Text = Text;
                title.TextAlign = ContentAlignment.MiddleLeft;
                title.Font = numberFont;
                title.Cursor = Cursors.SizeAll;
                title.MouseDown += StartDrag;
                title.MouseMove += MoveDrag;
                title.MouseUp += EndDrag;
                title.MouseCaptureChanged += delegate
                {
                    if (!dragging || title.Capture) return;
                    dragging = false;
                    KeepOnScreen();
                    savePosition(Location);
                };
                empty.Text = "在设置中选择要显示的指标";
                empty.Font = textFont;
                empty.ForeColor = Muted;
                empty.TextAlign = ContentAlignment.MiddleLeft;
                preferences = ButtonFor("设置", "设置性能浮窗", openSettings);
                dismiss = ButtonFor("×", "关闭性能浮窗", Close);
                CancelButton = dismiss;
                Controls.AddRange(new Control[] { title, empty, preferences, dismiss });

                for (int i = 0; i < Supported.Length; i++)
                {
                    var heading = new Label { Font = textFont, ForeColor = Muted,
                        TextAlign = ContentAlignment.MiddleLeft, Visible = false };
                    var value = new Label { Font = numberFont,
                        TextAlign = ContentAlignment.MiddleRight, AutoEllipsis = true, Visible = false };
                    headings.Add(heading);
                    values.Add(value);
                    Controls.AddRange(new Control[] { heading, value });
                }
                LayoutRows();
            }

            private Button ButtonFor(string text, string label, Action action)
            {
                var button = new Button { Text = text, AccessibleName = label, Font = textFont,
                    BackColor = Surface, ForeColor = Muted, FlatStyle = FlatStyle.Flat, TabStop = false };
                button.FlatAppearance.BorderSize = 0;
                button.FlatAppearance.MouseOverBackColor = Color.FromArgb(43, 62, 82);
                button.Click += delegate { action(); };
                return button;
            }

            protected override bool ShowWithoutActivation { get { return true; } }

            protected override CreateParams CreateParams
            {
                get
                {
                    var parameters = base.CreateParams;
                    parameters.ExStyle |= 0x08000000 | 0x80; // WS_EX_NOACTIVATE | WS_EX_TOOLWINDOW
                    return parameters;
                }
            }

            protected override void OnShown(EventArgs args)
            {
                base.OnShown(args);
                LayoutRows();
                KeepOnScreen();
            }

            protected override void OnDpiChanged(DpiChangedEventArgs args)
            {
                base.OnDpiChanged(args);
                LayoutRows();
                if (!dragging) KeepOnScreen();
            }

            protected override void OnPaint(PaintEventArgs args)
            {
                base.OnPaint(args);
                using (var border = new Pen(Color.FromArgb(60, 81, 102)))
                {
                    args.Graphics.DrawRectangle(border, 0, 0, Width - 1, Height - 1);
                    args.Graphics.DrawLine(border, ScaleUnit(12), ScaleUnit(37), Width - ScaleUnit(12), ScaleUnit(37));
                }
            }

            internal void SetReadings(List<Reading> readings)
            {
                empty.Visible = readings.Count == 0;
                for (int i = 0; i < readings.Count; i++)
                {
                    Reading reading = readings[i];
                    Label heading = headings[i], value = values[i];
                    if (heading.Text != reading.Heading) heading.Text = reading.Heading;
                    if (value.Text != reading.Value) value.Text = reading.Value;
                    if (value.AccessibleDescription != reading.Hint)
                    {
                        value.AccessibleDescription = reading.Hint;
                        tips.SetToolTip(heading, reading.Hint);
                        tips.SetToolTip(value, reading.Hint);
                    }
                    heading.Visible = value.Visible = true;
                }
                for (int i = readings.Count; i < rowCount; i++) headings[i].Visible = values[i].Visible = false;
                if (rowCount == readings.Count) return;
                rowCount = readings.Count;
                LayoutRows();
                if (Visible && !dragging) KeepOnScreen();
            }

            internal void Place(Point? saved, Rectangle workingArea)
            {
                if (saved.HasValue) workingArea = Screen.FromPoint(saved.Value).WorkingArea;
                Point target = saved ?? new Point(workingArea.Right - Width - ScaleUnit(18), workingArea.Top + ScaleUnit(18));
                Location = Fit(target, workingArea);
            }

            private int ScaleUnit(int units) { return (int)Math.Round(units * DeviceDpi / 96.0); }

            private void LayoutRows()
            {
                SuspendLayout();
                ClientSize = new Size(ScaleUnit(236), ScaleUnit(48 + Math.Max(1, rowCount) * 24));
                title.SetBounds(ScaleUnit(12), ScaleUnit(1), ScaleUnit(132), ScaleUnit(36));
                preferences.SetBounds(ScaleUnit(147), ScaleUnit(5), ScaleUnit(50), ScaleUnit(27));
                dismiss.SetBounds(ScaleUnit(202), ScaleUnit(5), ScaleUnit(26), ScaleUnit(27));
                empty.SetBounds(ScaleUnit(12), ScaleUnit(42), ScaleUnit(212), ScaleUnit(24));
                for (int i = 0; i < headings.Count; i++)
                {
                    int y = ScaleUnit(42 + i * 24);
                    headings[i].SetBounds(ScaleUnit(12), y, ScaleUnit(95), ScaleUnit(23));
                    values[i].SetBounds(ScaleUnit(110), y, ScaleUnit(114), ScaleUnit(23));
                }
                ResumeLayout();
                Invalidate();
            }

            private Point Fit(Point point, Rectangle area)
            {
                return new Point(Math.Max(area.Left, Math.Min(point.X, area.Right - Width)),
                    Math.Max(area.Top, Math.Min(point.Y, area.Bottom - Height)));
            }

            private void KeepOnScreen()
            {
                Location = Fit(Location, Screen.FromControl(this).WorkingArea);
            }

            private void StartDrag(object sender, MouseEventArgs args)
            {
                if (args.Button != MouseButtons.Left) return;
                dragging = true;
                dragOrigin = Cursor.Position;
                dragLocation = Location;
                title.Capture = true;
            }

            private void MoveDrag(object sender, MouseEventArgs args)
            {
                if (!dragging) return;
                Point point = Cursor.Position;
                Location = new Point(dragLocation.X + point.X - dragOrigin.X, dragLocation.Y + point.Y - dragOrigin.Y);
            }

            private void EndDrag(object sender, MouseEventArgs args)
            {
                if (!dragging || args.Button != MouseButtons.Left) return;
                dragging = false;
                title.Capture = false;
                KeepOnScreen();
                savePosition(Location);
            }

            protected override void Dispose(bool disposing)
            {
                base.Dispose(disposing);
                if (!disposing) return;
                tips.Dispose();
                textFont.Dispose();
                numberFont.Dispose();
            }
        }
    }
}
