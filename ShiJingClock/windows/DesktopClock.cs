using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.IO;
using System.Runtime.InteropServices;
using System.Web.Script.Serialization;
using System.Windows.Forms;

namespace ShiJingClock.Windows
{
    // The WebView owns preferences and tasks. The native timer keeps running when it is hidden.
    internal sealed partial class DesktopClock : IDisposable
    {
        internal sealed class Options
        {
            public string preset { get; set; }
            public int transparency { get; set; }
            internal bool Glass { get { return preset == "flow" || preset == "flip" || preset == "orbit"; } }
            public bool enabled { get; set; }
            public bool solo { get; set; }
            public bool pinned { get; set; }
            public bool locked { get; set; }
            public bool light { get; set; }
            public bool large { get; set; }
            public bool schedule { get; set; }
            public bool todos { get; set; }
            public bool courses { get; set; }
            public bool performance { get; set; }
            public bool ai { get; set; }
        }

        internal sealed class State
        {
            public Options options { get; set; }
            public bool seconds { get; set; }
            public bool use24 { get; set; }
            public bool aiReady { get; set; }
            public string schedule { get; set; }
            public string todos { get; set; }
        }

        private readonly WebShellForm owner;
        private readonly Func<DateTimeOffset, string> nextCourse;
        private readonly Action<string> command;
        private readonly Timer timer = new Timer();
        private readonly string positionFile;
        private Point? position;
        private State state;
        private ClockWindow window;
        private DateTime lastTick;
        private string metrics = PerformanceOverlay.ClockSummary(null);

        internal DesktopClock(WebShellForm owner, string folder, Func<DateTimeOffset, string> nextCourse, Action<string> command)
        {
            this.owner = owner;
            this.nextCourse = nextCourse;
            this.command = command;
            positionFile = Path.Combine(folder, "desktop-clock-position.txt");
            try
            {
                if (File.Exists(positionFile) && new FileInfo(positionFile).Length < 40)
                {
                    string[] parts = File.ReadAllText(positionFile).Split(',');
                    int x, y;
                    if (parts.Length == 2 && int.TryParse(parts[0], out x) && int.TryParse(parts[1], out y))
                        position = new Point(x, y);
                }
            }
            catch (IOException) { }
            catch (UnauthorizedAccessException) { }
            timer.Tick += delegate { Tick(); };
        }

        internal bool NeedsMetrics { get { return state != null && state.options.enabled && state.options.performance; } }

        internal void Configure(string json)
        {
            if (String.IsNullOrEmpty(json) || json.Length > 8192) return;
            State next;
            try { next = new JavaScriptSerializer { RecursionLimit = 5 }.Deserialize<State>(json); }
            catch (ArgumentException) { return; }
            catch (InvalidOperationException) { return; }
            if (next == null || next.options == null) return;
            if (window != null && (!next.options.enabled || next.options.pinned != state.options.pinned ||
                next.options.Glass != state.options.Glass))
            {
                position = window.ScreenPosition;
                CloseWindow();
            }
            bool first = state == null;
            state = next;
            if (!NeedsMetrics) metrics = PerformanceOverlay.ClockSummary(null);
            if (next.options.enabled) Tick();
            else timer.Stop();
            owner.ClockEnabled(next.options.enabled, first && next.options.solo, next.options.pinned);
        }

        private void Tick()
        {
            var now = DateTime.Now;
            bool newMinute = lastTick.Ticks / TimeSpan.TicksPerMinute != now.Ticks / TimeSpan.TicksPerMinute;
            if (newMinute && lastTick != DateTime.MinValue) command("refresh");
            lastTick = now;
            if (newMinute && window != null && !window.IsDisposed && window.IsHandleCreated &&
                !window.HasCurrentDesktop()) CloseWindow();
            if (window == null || window.IsDisposed || !window.IsHandleCreated)
            {
                CloseWindow();
                window = new ClockWindow(state.options.pinned, owner.OpenClockTarget, command, SavePosition, ResetPosition);
                window.UpdateContent(state, metrics, nextCourse(DateTimeOffset.Now));
                window.Place(position, Screen.FromControl(owner).WorkingArea);
                window.Show();
                window.Attach();
            }
            else
            {
                window.UpdateContent(state, metrics, nextCourse(DateTimeOffset.Now));
                if (newMinute) window.CheckDesktop();
            }
            timer.Interval = (state.seconds ? 1000 : 60000 - now.Second * 1000) - now.Millisecond + 15;
            timer.Start();
        }

        internal void RefreshCourse()
        {
            if (window != null && !window.IsDisposed && state.options.courses)
                window.UpdateContent(state, metrics, nextCourse(DateTimeOffset.Now));
        }

        internal void SetMetrics(PcSnapshot snapshot)
        {
            metrics = PerformanceOverlay.ClockSummary(snapshot);
            if (window != null && !window.IsDisposed) window.SetMetrics(metrics);
        }

        private void SavePosition(Point value)
        {
            position = value;
            try
            {
                Directory.CreateDirectory(Path.GetDirectoryName(positionFile));
                File.WriteAllText(positionFile, value.X + "," + value.Y);
            }
            catch (IOException) { }
            catch (UnauthorizedAccessException) { }
        }

        internal void ResetPosition()
        {
            if (window == null || window.IsDisposed) return;
            window.Place(null, Screen.FromControl(owner).WorkingArea);
            SavePosition(window.ScreenPosition);
        }

        private void CloseWindow()
        {
            if (window != null) window.Dispose();
            window = null;
        }

        public void Dispose()
        {
            timer.Dispose();
            CloseWindow();
        }

        internal sealed partial class ClockWindow : Form
        {
            private const int CardWidth = 332, Header = 132, Row = 42;
            private readonly Action<string> open;
            private readonly Action<Point> save;
            private readonly bool pinned;
            private readonly ToolStripMenuItem lockItem, themeItem;
            private readonly ToolStripMenuItem modules = new ToolStripMenuItem("快捷信息");
            private readonly ToolStripMenuItem presets = new ToolStripMenuItem("时钟预设");
            private readonly List<string> rows = new List<string>();
            private State state;
            private string metrics, course, hover;
            private float scale;
            private Point down, initial;
            private bool pressed, moved;
            private IntPtr desktop;
            private const int WsExTransparent = 0x20;
            private static readonly IntPtr HwndBottom = new IntPtr(1);
            internal Point ScreenPosition { get; private set; }

            internal ClockWindow(bool pinned, Action<string> open, Action<string> command, Action<Point> save, Action reset)
            {
                this.open = open;
                this.save = save;
                this.pinned = pinned;
                Text = "时静 · 桌面时钟";
                ShowInTaskbar = false;
                StartPosition = FormStartPosition.Manual;
                AutoScaleMode = AutoScaleMode.None;
                FormBorderStyle = FormBorderStyle.None;
                DoubleBuffered = true;
                TopMost = pinned;
                ContextMenuStrip = new ContextMenuStrip();
                var menu = ContextMenuStrip.Items;
                menu.Add("桌面时钟设置", null, delegate { open("display"); });
                menu.Add("新建待办", null, delegate { open("add"); });
                menu.Add(new ToolStripSeparator());
                menu.Add(pinned ? "跟随桌面" : "始终置顶", null, delegate { command("pinned"); });
                lockItem = (ToolStripMenuItem)menu.Add("锁定位置", null, delegate { command("locked"); });
                themeItem = (ToolStripMenuItem)menu.Add("浅色背景", null, delegate { command("light"); });
                menu.Add(presets);
                foreach (var item in new[] { "flow:流光", "flip:翻页", "orbit:星轨", "classic:山岚" })
                {
                    string[] parts = item.Split(':');
                    presets.DropDownItems.Add(parts[1], null, delegate { command("preset:" + parts[0]); }).Name = parts[0];
                }
                menu.Add(modules);
                foreach (var item in new[] { "schedule:日程", "todos:待办", "courses:课表", "performance:性能", "ai:AI 问答" })
                {
                    string[] parts = item.Split(':');
                    modules.DropDownItems.Add(parts[1], null, delegate { command(parts[0]); }).Name = parts[0];
                }
                menu.Add("回到右下角", null, delegate { reset(); });
                menu.Add("关闭桌面时钟", null, delegate { command("enabled"); });
            }

            protected override bool ShowWithoutActivation { get { return true; } }
            protected override CreateParams CreateParams
            {
                get
                {
                    var cp = base.CreateParams;
                    cp.ExStyle |= 0x08000000 | 0x80; // No activation, tool window.
                    if (!pinned) cp.ExStyle |= Layered | WsExTransparent;
                    else if (state != null && state.options.Glass) cp.ExStyle |= Layered;
                    return cp;
                }
            }

            [DllImport("user32.dll", CharSet = CharSet.Unicode)]
            private static extern IntPtr FindWindowEx(IntPtr parent, IntPtr after, string className, string title);
            [DllImport("user32.dll")] private static extern IntPtr SetParent(IntPtr child, IntPtr parent);
            [DllImport("user32.dll")] private static extern IntPtr GetParent(IntPtr window);
            [DllImport("user32.dll")] private static extern int GetWindowLong(IntPtr window, int index);
            [DllImport("user32.dll")] private static extern int SetWindowLong(IntPtr window, int index, int value);
            [DllImport("user32.dll")] private static extern bool SetLayeredWindowAttributes(IntPtr window,
                uint colorKey, byte alpha, uint flags);
            [DllImport("user32.dll")] private static extern bool ScreenToClient(IntPtr window, ref Point location);
            [DllImport("user32.dll")] private static extern bool SetWindowPos(IntPtr window, IntPtr after,
                int x, int y, int width, int height, uint flags);
            [DllImport("user32.dll")] private static extern IntPtr SendMessageTimeout(IntPtr window,
                uint message, IntPtr wParam, IntPtr lParam, uint flags, uint timeout, out IntPtr result);

            private static IntPtr WallpaperHost()
            {
                IntPtr shell = FindWindowEx(IntPtr.Zero, IntPtr.Zero, "Progman", null);
                if (shell == IntPtr.Zero) return IntPtr.Zero;
                // Explorer initially paints wallpaper inside the icon view. Request its
                // separate wallpaper layer, then discover the resulting window hierarchy.
                if (FindWindowEx(shell, IntPtr.Zero, "WorkerW", null) == IntPtr.Zero &&
                    FindWindowEx(shell, IntPtr.Zero, "SHELLDLL_DefView", null) != IntPtr.Zero)
                {
                    IntPtr result;
                    SendMessageTimeout(shell, 0x052C, new IntPtr(0xD), new IntPtr(1), 2, 750, out result);
                }
                if (FindWindowEx(shell, IntPtr.Zero, "SHELLDLL_DefView", null) != IntPtr.Zero)
                    return shell;
                // Older desktops have separate top-level workers for icons and wallpaper.
                IntPtr host = IntPtr.Zero;
                while ((host = FindWindowEx(IntPtr.Zero, host, "WorkerW", null)) != IntPtr.Zero)
                {
                    if (FindWindowEx(host, IntPtr.Zero, "SHELLDLL_DefView", null) == IntPtr.Zero) continue;
                    return FindWindowEx(IntPtr.Zero, host, "WorkerW", null);
                }
                return IntPtr.Zero;
            }

            internal void Attach()
            {
                if (pinned) { StartSurface(); return; }
                if (desktop != IntPtr.Zero) return;
                IntPtr host = WallpaperHost();
                if (host != IntPtr.Zero && AttachTo(host)) return;
                // Non-Explorer desktops can still show the clock below regular windows.
                SetWindowPos(Handle, HwndBottom, 0, 0, 0, 0, 0x13);
                StartSurface();
            }

            internal bool AttachTo(IntPtr host)
            {
                const int GwlStyle = -16, WsChild = 0x40000000;
                int style = GetWindowLong(Handle, GwlStyle);
                SetWindowLong(Handle, GwlStyle, (style & Int32.MaxValue) | WsChild);
                SetParent(Handle, host);
                if (GetParent(Handle) != host)
                {
                    SetWindowLong(Handle, GwlStyle, style);
                    return false;
                }

                desktop = host;
                MoveTo(ScreenPosition);
                StartSurface();
                return true;
            }

            internal void CheckDesktop()
            {
                if (!pinned && desktop == IntPtr.Zero) Attach();
                if (!pressed) Place(ScreenPosition, Screen.PrimaryScreen.WorkingArea);
            }

            private void MoveTo(Point point)
            {
                ScreenPosition = point;
                if (desktop == IntPtr.Zero) { Location = point; return; }
                ScreenToClient(desktop, ref point);
                // Re-resolve the icon view on moves and periodic checks. Explorer may
                // replace it, and HWND_TOP would put the clock over the icons again.
                IntPtr after = FindWindowEx(desktop, IntPtr.Zero, "SHELLDLL_DefView", null);
                if (lettering != null)
                {
                    lettering.Align(point, Size, after);
                    after = lettering.Handle;
                }
                SetWindowPos(Handle, after, point.X, point.Y, Width, Height, 0x10);
            }

            internal bool HasCurrentDesktop()
            {
                if (pinned) return true;
                // Changing wallpaper or restarting Explorer can replace either host.
                IntPtr current = WallpaperHost();
                return current == desktop && (desktop == IntPtr.Zero || GetParent(Handle) == desktop) &&
                    (lettering == null || !lettering.IsDisposed && lettering.IsHandleCreated && GetParent(lettering.Handle) == desktop);
            }

            internal void Place(Point? point, Rectangle fallback)
            {
                Rectangle area = fallback;
                if (point.HasValue)
                {
                    foreach (Screen screen in Screen.AllScreens)
                        if (screen.WorkingArea.IntersectsWith(new Rectangle(point.Value, Size)))
                        { area = screen.WorkingArea; break; }
                }
                Point target = point ?? new Point(area.Right - Width - 24, area.Bottom - Height - 24);
                if (!area.IntersectsWith(new Rectangle(target, Size)))
                    target = new Point(area.Right - Width - 24, area.Bottom - Height - 24);
                MoveTo(new Point(Math.Max(area.Left, Math.Min(target.X, area.Right - Width)),
                    Math.Max(area.Top, Math.Min(target.Y, area.Bottom - Height))));
            }

            internal void UpdateContent(State value, string performance, string nextCourse)
            {
                bool layoutChanged = state != value;
                state = value;
                metrics = performance;
                course = nextCourse;
                if (!layoutChanged) { Redraw(false); return; }
                var opts = state.options;
                foreach (ToolStripMenuItem item in presets.DropDownItems)
                    item.Checked = item.Name == (opts.Glass ? opts.preset : "classic");
                lockItem.Checked = opts.locked;
                themeItem.Checked = opts.light;
                rows.Clear();
                if (opts.schedule) rows.Add("schedule");
                if (opts.todos) rows.Add("todos");
                if (opts.courses) rows.Add("courses");
                if (opts.performance) rows.Add("performance");
                if (opts.ai) rows.Add("ai");
                foreach (ToolStripMenuItem item in modules.DropDownItems) item.Checked = rows.Contains(item.Name);
                SizeForDpi(DeviceDpi);
                Redraw();
            }

            protected override void OnDpiChanged(DpiChangedEventArgs e)
            {
                base.OnDpiChanged(e);
                if (state != null) { SizeForDpi(e.DeviceDpiNew); Redraw(); }
            }

            private void SizeForDpi(int dpi)
            {
                scale = Math.Max(1, dpi / 96f) * (state.options.large ? 1.25f : 1);
                var size = new Size(Px(CardWidth), Px(Header + Row * rows.Count + (rows.Count > 0 ? 10 : 0)));
                if (Size != size)
                {
                    Size = size;
                    if (pinned && !state.options.Glass)
                        using (var path = Rounded(0, 0, Width, Height, Px(19))) Region = new Region(path);
                    if (Visible) Place(ScreenPosition, Screen.PrimaryScreen.WorkingArea);
                }
            }

            private int Px(int value) { return (int)Math.Round(value * scale); }

            internal void SetMetrics(string summary)
            {
                if (summary == metrics) return;
                metrics = summary;
                int index = rows.IndexOf("performance");
                if (index >= 0) Redraw(false);
            }

            private string Target(Point point)
            {
                float x = point.X / scale, y = point.Y / scale;
                if (state.options.preset == "orbit" && x < 127 && y < Header) return "pomodoro";
                if (y < 43) return x > 282 ? "menu" : "schedule";
                if (y < Header) return "pomodoro";
                int index = (int)(y - Header) / Row;
                if (index >= rows.Count) return "";
                return rows[index] == "todos" && x >= 282 ? "add" : rows[index];
            }

            protected override void OnMouseDown(MouseEventArgs e)
            {
                base.OnMouseDown(e);
                if (e.Button != MouseButtons.Left) return;
                initial = ScreenPosition;
                down = Cursor.Position;
                pressed = Capture = true;
                moved = false;
            }

            protected override void OnMouseMove(MouseEventArgs e)
            {
                base.OnMouseMove(e);
                if (pressed && Capture)
                {
                    var p = Cursor.Position;
                    moved |= Math.Abs(p.X - down.X) > 4 || Math.Abs(p.Y - down.Y) > 4;
                    if (moved && !state.options.locked)
                    {
                        Cursor = Cursors.SizeAll;
                        MoveTo(new Point(initial.X + p.X - down.X, initial.Y + p.Y - down.Y));
                    }
                    return;
                }
                string hit = Target(e.Location);
                if (hover != hit) { hover = hit; Redraw(); }
                Cursor = hit == "" ? Cursors.Default : Cursors.Hand;
            }

            protected override void OnMouseLeave(EventArgs e)
            {
                hover = null;
                Redraw();
                base.OnMouseLeave(e);
            }

            protected override void OnMouseUp(MouseEventArgs e)
            {
                base.OnMouseUp(e);
                if (!pressed || e.Button != MouseButtons.Left) return;
                pressed = Capture = false;
                if (moved)
                {
                    if (!state.options.locked)
                    {
                        Place(ScreenPosition, Screen.FromPoint(Cursor.Position).WorkingArea);
                        save(ScreenPosition);
                    }
                    return;
                }
                string hit = Target(e.Location);
                if (hit == "menu") ContextMenuStrip.Show(this, e.Location);
                else if (hit != "") open(hit == "todos" ? "schedule" : hit);
            }

            protected override void Dispose(bool disposing)
            {
                if (disposing && lettering != null) { lettering.Dispose(); lettering = null; }
                if (disposing && ContextMenuStrip != null) ContextMenuStrip.Dispose();
                base.Dispose(disposing);
            }

            private static GraphicsPath Rounded(int x, int y, int w, int h, int r)
            {
                var path = new GraphicsPath();
                int d = 2 * r;
                path.AddArc(x, y, d, d, 180, 90);
                path.AddArc(x + w - d, y, d, d, 270, 90);
                path.AddArc(x + w - d, y + h - d, d, d, 0, 90);
                path.AddArc(x, y + h - d, d, d, 90, 90);
                path.CloseFigure();
                return path;
            }

            private static void Label(Graphics g, string text, Color color, float size, float x, float y,
                float width, float height, bool bold = false, bool center = false, string family = "Microsoft YaHei UI")
            {
                using (var brush = new SolidBrush(color))
                using (var font = new Font(family, size, bold ? FontStyle.Bold : FontStyle.Regular, GraphicsUnit.Pixel))
                using (var format = new StringFormat {
                    FormatFlags = StringFormatFlags.NoWrap, Trimming = StringTrimming.EllipsisCharacter,
                    Alignment = center ? StringAlignment.Center : StringAlignment.Near, LineAlignment = StringAlignment.Center })
                    g.DrawString(text, font, brush, new RectangleF(x, y, width, height), format);
            }

            protected override void OnPaint(PaintEventArgs e)
            {
                if (state == null) return;
                DrawClock(e.Graphics, false, lettering == null);
                if (!pinned && !alphaSurface) MaskWallpaperCorners(e.Graphics);
            }

            private void DrawClock(Graphics g, bool textOnly = false, bool showText = true)
            {
                g.ScaleTransform(scale, scale);
                g.SmoothingMode = SmoothingMode.AntiAlias;
                g.TextRenderingHint = System.Drawing.Text.TextRenderingHint.AntiAliasGridFit;
                var now = DateTime.Now;
                bool light = state.options.light;
                var white = light ? Color.FromArgb(20, 49, 66) : Color.FromArgb(242, 248, 253);
                var muted = light ? Color.FromArgb(57, 86, 106) : Color.FromArgb(181, 207, 227);
                var jade = light ? Color.FromArgb(13, 104, 98) : Color.FromArgb(153, 237, 216);
                var surface = light ? Color.FromArgb(240, 247, 249) : Color.FromArgb(14, 29, 45);
                if (state.options.Glass)
                {
                    jade = Accent(state.options.preset, light);
                    white = light ? Color.FromArgb(15, 28, 46) : Color.White;
                    muted = light ? Color.FromArgb(27, 44, 61) : Color.FromArgb(231, 241, 249);
                    if (!showText) g.Clear(surface);
                    if (!textOnly) DrawPane(g, jade, showText ? GlassAlpha : 255);
                    if (!showText) return;
                    DrawGlass(g, now, white, muted, jade);
                }
                else DrawClassic(g, now, light, white, muted, jade, surface);
                DrawRows(g, white, muted, jade);
            }

            private void DrawClassic(Graphics g, DateTime now, bool light, Color white, Color muted, Color jade, Color surface)
            {
                g.Clear(surface);
                using (var sky = new LinearGradientBrush(new Rectangle(0, 0, CardWidth, Header),
                    light ? Color.FromArgb(201, 230, 246) : Color.FromArgb(39, 70, 106), surface, 75f))
                    g.FillRectangle(sky, 0, 0, CardWidth, Header);
                using (var ridge = new SolidBrush(Color.FromArgb(20, jade)))
                    g.FillPolygon(ridge, new[] {new Point(0,102),new Point(42,112),new Point(87,105),new Point(102,108),
                        new Point(144,100),new Point(204,111),new Point(237,105),new Point(269,112),
                        new Point(315,94),new Point(332,96),new Point(332,132),new Point(0,132)});
                using (var hill = new SolidBrush(Color.FromArgb(155, surface)))
                    g.FillPolygon(hill, new[] {new Point(0,116),new Point(30,107),new Point(105,120),new Point(125,116),
                        new Point(173,120),new Point(227,109),new Point(249,112),new Point(300,103),
                        new Point(332,108),new Point(332,133),new Point(0,133)});
                string day = now.ToString("M月d日") + "   星期" + "日一二三四五六"[(int)now.DayOfWeek];
                if (!state.use24) day += now.Hour < 12 ? "   上午" : "   下午";
                Label(g, day, muted, 14, 21, 12, 248, 25);
                using (var dots = new SolidBrush(hover == "menu" ? jade : muted))
                    for (int i = 0; i < 3; i++) g.FillEllipse(dots, 288 + i * 7, 23, 3.5f, 3.5f);
                string time = now.ToString(state.use24 ? "HH':'mm" : "hh':'mm");
                Label(g, time, white, 71, state.seconds ? 4 : 0, 26, state.seconds ? 216 : CardWidth, 92,
                    false, true, "Segoe UI Semibold");
                if (state.seconds)
                {
                    using (var track = new Pen(Color.FromArgb(45, jade), 3))
                    using (var arc = new Pen(jade, 3) { StartCap = LineCap.Round, EndCap = LineCap.Round })
                    {
                        g.DrawEllipse(track, 243, 46, 58, 58);
                        g.DrawArc(arc, 243, 46, 58, 58, -90, now.Second * 6);
                    }
                    Label(g, now.Second.ToString("00"), jade, 23, 240, 52, 64, 44, true, true, "Segoe UI");
                }
            }

            private void DrawRows(Graphics g, Color white, Color muted, Color jade)
            {
                for (int i = 0; i < rows.Count; i++)
                {
                    int y = Header + Row * i;
                    string key = rows[i], name, value;
                    bool selected = hover == key || (key == "todos" && hover == "add");
                    if (selected)
                    {
                        using (var brush = new SolidBrush(Color.FromArgb(24, jade)))
                        using (var path = Rounded(9, y + 1, CardWidth - 18, Row - 2, 10)) g.FillPath(brush, path);
                    }
                    else if (i > 0)
                        using (var line = new Pen(Color.FromArgb(20, muted))) g.DrawLine(line, 21, y, 311, y);
                    switch (key)
                    {
                        case "schedule": name = "日程"; value = state.schedule ?? "暂无安排"; break;
                        case "todos": name = "待办"; value = state.todos ?? "暂无待办"; break;
                        case "courses": name = "课表"; value = course; break;
                        case "performance": name = "性能"; value = metrics; break;
                        default: name = "AI"; value = state.aiReady ? "开始问答" : "问答 · 未配置接口"; break;
                    }
                    IconFor(g, key, y + 21, jade);
                    Label(g, name, muted, 13, 44, y, 45, Row, true);
                    Label(g, value, white, 14, 89, y, 195, Row);
                    using (var pen = new Pen(key == "todos" || selected ? jade : muted, 1.6f))
                    {
                        if (key == "todos")
                        {
                            g.DrawLine(pen, 296, y+21, 308, y+21);
                            g.DrawLine(pen, 302, y+15, 302, y+27);
                        }
                        else g.DrawLines(pen, new[] {new Point(300,y+17), new Point(304,y+21), new Point(300,y+25)});
                    }
                }
            }

            private static void IconFor(Graphics g, string key, int y, Color color)
            {
                using (var pen = new Pen(color, 1.55f) { LineJoin = LineJoin.Round, StartCap = LineCap.Round, EndCap = LineCap.Round })
                {
                    if (key == "todos")
                    {
                        g.DrawEllipse(pen, 21, y-7, 14, 14);
                        g.DrawLines(pen, new[] { new Point(25,y), new Point(27,y+2), new Point(31,y-2) });
                    }
                    else if (key == "performance")
                        g.DrawLines(pen, new[] { new Point(20,y+1),new Point(24,y+1),new Point(27,y-6),
                            new Point(30,y+6),new Point(33,y-1),new Point(36,y-1) });
                    else if (key == "ai")
                    {
                        g.DrawPolygon(pen, new[] {new Point(27,y-7), new Point(29,y-2), new Point(34,y),
                            new Point(29,y+2),new Point(27,y+7),new Point(25,y+2),new Point(20,y),new Point(25,y-2)});
                        g.DrawLine(pen, 34, y-8, 34, y-4);
                        g.DrawLine(pen, 32, y-6, 36, y-6);
                    }
                    else
                    {
                        using (var box = Rounded(21, y-6, 14, 13, 2)) g.DrawPath(pen, box);
                        if (key == "courses") g.DrawLine(pen, 28, y-6, 28, y+7);
                        else
                        {
                            g.DrawLine(pen, 25, y-8, 25, y-4);
                            g.DrawLine(pen, 31, y-8, 31, y-4);
                        }
                        g.DrawLine(pen, 21, y-1, 35, y-1);
                    }
                }
            }
        }
    }
}
