using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.IO;
using System.Runtime.InteropServices;
using System.Web.Script.Serialization;
using System.Windows.Forms;

namespace ShiJingClock.Windows
{
    internal sealed class DesktopCourseWidget : IDisposable
    {
        private readonly Form owner;
        private readonly Action openCourses;
        private readonly string settings;
        private readonly Timer timer = new Timer { Interval = 15000 };
        private string title = "时静课表";
        private List<Course> rows = new List<Course>();
        private WidgetWindow window;

        internal sealed class Course
        {
            public string name { get; set; }
            public string room { get; set; }
            public long start { get; set; }
            public long end { get; set; }
        }

        internal sealed class Timetable
        {
            public string name { get; set; }
            public List<Course> rows { get; set; }
        }

        internal int Transparency { get; private set; }

        internal string NextCourse(DateTimeOffset now)
        {
            long stamp = now.ToUnixTimeMilliseconds();
            foreach (var item in rows)
            {
                if (item == null || String.IsNullOrWhiteSpace(item.name) || item.end <= stamp ||
                    item.start < 0 || item.start > 253402300799999) continue;
                DateTime start = DateTimeOffset.FromUnixTimeMilliseconds(item.start).LocalDateTime;
                string when = item.start <= stamp ? "上课中" :
                    start.ToString(start.Date == now.LocalDateTime.Date ? "HH:mm" : "M/d HH:mm");
                return when + "  " + item.name + (String.IsNullOrWhiteSpace(item.room) ? "" : " · " + item.room);
            }
            return "暂无后续课程";
        }

        internal DesktopCourseWidget(Form owner, string folder, Action openCourses)
        {
            this.owner = owner;
            this.openCourses = openCourses;
            settings = Path.Combine(folder, "widget-opacity.txt");
            Transparency = 50;
            try
            {
                int amount;
                if (File.Exists(settings) && new FileInfo(settings).Length < 16
                    && Int32.TryParse(File.ReadAllText(settings), out amount))
                    Transparency = Math.Min(100, Math.Max(0, amount));
            }
            catch (IOException) { }
            catch (UnauthorizedAccessException) { }
            timer.Tick += delegate { Render(); };
        }

        internal void SetTransparency(int amount)
        {
            Transparency = Math.Min(100, Math.Max(0, amount));
            try
            {
                Directory.CreateDirectory(Path.GetDirectoryName(settings));
                File.WriteAllText(settings, Transparency.ToString());
            }
            catch (IOException) { }
            catch (UnauthorizedAccessException) { }
            Render();
        }

        internal void Update(string data)
        {
            if (data == null || data.Length > 20000) return;
            try
            {
                var table = new JavaScriptSerializer { MaxJsonLength = 20000, RecursionLimit = 12 }
                    .Deserialize<Timetable>(data);
                if (table == null) return;
                title = String.IsNullOrWhiteSpace(table.name) ? "时静课表" : table.name;
                rows = table.rows ?? new List<Course>();
                Render();
            }
            catch (ArgumentException) { }
            catch (InvalidOperationException) { }
        }

        internal void ShowWidget()
        {
            if (window == null || window.IsDisposed)
            {
                window = new WidgetWindow(ActivateCourses);
                Rectangle work = Screen.FromControl(owner).WorkingArea;
                window.Location = new Point(work.Right - window.Width - 24, work.Bottom - window.Height - 24);
                window.FormClosed += delegate { timer.Stop(); };
                window.Show();
            }
            timer.Start();
            Render();
        }

        private void ActivateCourses()
        {
            owner.Show();
            if (owner.WindowState == FormWindowState.Minimized) owner.WindowState = FormWindowState.Normal;
            owner.Activate();
            openCourses();
        }

        private void Render()
        {
            if (window == null || window.IsDisposed) return;
            long now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
            string name = "暂无后续课程";
            string detail = "点按打开课表 · 右键关闭";
            foreach (var item in rows)
            {
                if (item == null || String.IsNullOrWhiteSpace(item.name) || item.end <= now ||
                    item.start < 0 || item.start > 253402300799999) continue;
                name = item.name;
                var starts = DateTimeOffset.FromUnixTimeMilliseconds(item.start).LocalDateTime;
                detail = (item.start <= now ? "正在上课" : starts.ToString("M月d日 HH:mm")) +
                    (String.IsNullOrWhiteSpace(item.room) ? "" : " · " + item.room);
                break;
            }
            window.Draw(title, name, detail, Transparency);
        }

        public void Dispose()
        {
            timer.Dispose();
            if (window != null && !window.IsDisposed) window.Close();
        }

        private sealed class WidgetWindow : Form
        {
            private readonly Action openCourses;
            private Point mouseDown;
            private bool dragging;
            private bool moved;

            internal WidgetWindow(Action openCourses)
            {
                this.openCourses = openCourses;
                TopMost = true;
                ShowInTaskbar = false;
                StartPosition = FormStartPosition.Manual;
                FormBorderStyle = FormBorderStyle.None;
                AutoScaleMode = AutoScaleMode.None;
                ClientSize = new Size(332, 116);
                ContextMenuStrip = new ContextMenuStrip();
                ContextMenuStrip.Items.Add("打开课表", null, (sender, args) => this.openCourses());
                ContextMenuStrip.Items.Add("关闭课表浮窗", null, (sender, args) => Close());
            }

            protected override bool ShowWithoutActivation { get { return true; } }

            protected override CreateParams CreateParams
            {
                get
                {
                    CreateParams settings = base.CreateParams;
                    settings.ExStyle |= 0x80000 | 0x80;
                    return settings;
                }
            }

            protected override void OnMouseDown(MouseEventArgs args)
            {
                if (args.Button == MouseButtons.Left)
                {
                    mouseDown = args.Location;
                    dragging = true;
                    moved = false;
                    Capture = true;
                }
                base.OnMouseDown(args);
            }

            protected override void OnMouseMove(MouseEventArgs args)
            {
                if (dragging && (moved || Math.Abs(args.X - mouseDown.X) > 4 || Math.Abs(args.Y - mouseDown.Y) > 4))
                {
                    moved = true;
                    Location = new Point(Cursor.Position.X - mouseDown.X, Cursor.Position.Y - mouseDown.Y);
                }
                base.OnMouseMove(args);
            }

            protected override void OnMouseUp(MouseEventArgs args)
            {
                bool click = dragging && !moved && args.Button == MouseButtons.Left;
                dragging = false;
                Capture = false;
                if (click) openCourses();
                base.OnMouseUp(args);
            }

            internal void Draw(string title, string course, string detail, int transparency)
            {
                using (var bitmap = new Bitmap(Width, Height, PixelFormat.Format32bppPArgb))
                {
                    using (var surface = Graphics.FromImage(bitmap))
                    using (var background = new SolidBrush(Color.FromArgb((100 - transparency) * 255 / 100, 20, 38, 57)))
                    using (var format = new StringFormat { Trimming = StringTrimming.EllipsisCharacter, FormatFlags = StringFormatFlags.NoWrap })
                    using (var label = new Font("Microsoft YaHei UI", 10f))
                    using (var heading = new Font("Microsoft YaHei UI", 15f, FontStyle.Bold))
                    using (var muted = new SolidBrush(Color.FromArgb(215, 240, 252)))
                    {
                        surface.SmoothingMode = SmoothingMode.AntiAlias;
                        surface.TextRenderingHint = System.Drawing.Text.TextRenderingHint.AntiAliasGridFit;
                        surface.FillRectangle(background, 0, 0, Width, Height);
                        surface.DrawString(title, label, muted, new RectangleF(15, 9, Width - 30, 22), format);
                        surface.DrawString(course, heading, Brushes.White, new RectangleF(14, 36, Width - 28, 36), format);
                        surface.DrawString(detail, label, muted, new RectangleF(15, 83, Width - 30, 23), format);
                    }
                    IntPtr screen = GetDC(IntPtr.Zero);
                    IntPtr memory = CreateCompatibleDC(screen);
                    IntPtr image = bitmap.GetHbitmap(Color.FromArgb(0));
                    IntPtr previous = SelectObject(memory, image);
                    try
                    {
                        Point position = Location, origin = Point.Empty;
                        Size size = bitmap.Size;
                        var blend = new Blend { Alpha = 255, HasAlpha = 1 };
                        UpdateLayeredWindow(Handle, screen, ref position, ref size, memory, ref origin, 0, ref blend, 2);
                    }
                    finally
                    {
                        SelectObject(memory, previous);
                        DeleteObject(image);
                        DeleteDC(memory);
                        ReleaseDC(IntPtr.Zero, screen);
                    }
                }
            }

            protected override void Dispose(bool disposing)
            {
                if (disposing && ContextMenuStrip != null) ContextMenuStrip.Dispose();
                base.Dispose(disposing);
            }

            [StructLayout(LayoutKind.Sequential)]
            private struct Blend { internal byte Operation, Flags, Alpha, HasAlpha; }
            [DllImport("user32.dll")] private static extern IntPtr GetDC(IntPtr window);
            [DllImport("user32.dll")] private static extern int ReleaseDC(IntPtr window, IntPtr dc);
            [DllImport("gdi32.dll")] private static extern IntPtr CreateCompatibleDC(IntPtr dc);
            [DllImport("gdi32.dll")] private static extern bool DeleteDC(IntPtr dc);
            [DllImport("gdi32.dll")] private static extern IntPtr SelectObject(IntPtr dc, IntPtr item);
            [DllImport("gdi32.dll")] private static extern bool DeleteObject(IntPtr item);
            [DllImport("user32.dll")]
            private static extern bool UpdateLayeredWindow(IntPtr window, IntPtr screen, ref Point position,
                ref Size size, IntPtr source, ref Point origin, int colorKey, ref Blend blend, int flags);
        }
    }
}
