using System;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;
using System.Windows.Forms;

namespace ShiJingClock.Windows
{
    internal sealed partial class DesktopClock
    {
        internal sealed partial class ClockWindow
        {
            private const int ExStyleIndex = -20, Layered = 0x80000;
            private bool alphaSurface;
            private Lettering lettering;
            private int paneOpacity = -1;
            // Explorer may composite the full child bitmap even with a rounded HWND
            // region. Paint the outside pixels with a reserved, fully transparent key.
            private static readonly Color CornerKey = Color.FromArgb(1, 2, 3);

            private bool SetWallpaperAlpha(byte alpha)
            {
                const uint ColorKey = 1, Alpha = 2;
                return SetLayeredWindowAttributes(Handle, (uint)ColorTranslator.ToWin32(CornerKey), alpha, ColorKey | Alpha);
            }

            private void MaskWallpaperCorners(Graphics g)
            {
                g.ResetTransform();
                g.SmoothingMode = SmoothingMode.None;
                using (var outline = Rounded(0, 0, Width, Height, Px(state.options.Glass ? 23 : 19)))
                using (var brush = new SolidBrush(CornerKey))
                {
                    outline.FillMode = FillMode.Alternate;
                    outline.AddRectangle(ClientRectangle);
                    g.FillPath(brush, outline);
                }
            }

            private byte GlassAlpha
            {
                get { return (byte)(255 * (100 - Math.Min(75, Math.Max(0, state.options.transparency))) / 100); }
            }

            // Explorer's compositor-only desktop can discard UpdateLayeredWindow images on
            // child windows. Keep both layers below desktop icons, with text above glass.
            private sealed class Lettering : Form
            {
                private readonly ClockWindow clock;
                internal Lettering(ClockWindow clock, IntPtr host)
                {
                    this.clock = clock;
                    FormBorderStyle = FormBorderStyle.None;
                    StartPosition = FormStartPosition.Manual;
                    ShowInTaskbar = false;
                    AutoScaleMode = AutoScaleMode.None;
                    DoubleBuffered = true;
                    SetWindowLong(Handle, -16, (GetWindowLong(Handle, -16) & Int32.MaxValue) | 0x40000000);
                    SetParent(Handle, host);
                }
                protected override bool ShowWithoutActivation { get { return true; } }
                protected override CreateParams CreateParams
                {
                    get
                    {
                        var cp = base.CreateParams;
                        cp.ExStyle |= Layered | WsExTransparent | 0x08000000 | 0x80;
                        return cp;
                    }
                }
                internal void Align(Point point, Size size, IntPtr after)
                {
                    SetWindowPos(Handle, after, point.X, point.Y, size.Width, size.Height, 0x10);
                }
                internal bool UpdateInk()
                {
                    var key = clock.state.options.light ? Color.FromArgb(222, 232, 245) : Color.FromArgb(19, 30, 46);
                    if (BackColor != key)
                    {
                        if (!SetLayeredWindowAttributes(Handle, (uint)ColorTranslator.ToWin32(key), 255, 1))
                            return false;
                        BackColor = key;
                    }
                    Invalidate();
                    return true;
                }
                protected override void OnPaint(PaintEventArgs e)
                {
                    clock.DrawClock(e.Graphics, true);
                }
            }

            // SetLayeredWindowAttributes and UpdateLayeredWindow cannot share a surface.
            // Select the rendering path after the final parent is known.
            private void StartSurface()
            {
                if (!state.options.Glass)
                {
                    if (pinned) Opacity = .96;
                    else SetWallpaperAlpha(255);
                    Refresh();
                    return;
                }
                int style = GetWindowLong(Handle, ExStyleIndex);
                if ((style & Layered) == 0) SetWindowLong(Handle, ExStyleIndex, style | Layered);
                if (desktop != IntPtr.Zero)
                {
                    alphaSurface = false;
                    var layer = new Lettering(this, desktop);
                    if (GetParent(layer.Handle) == desktop && layer.UpdateInk())
                    {
                        lettering = layer;
                        layer.Show();
                        MoveTo(ScreenPosition);
                        Redraw();
                    }
                    else
                    {
                        layer.Dispose();
                        UseOpaqueSurface();
                    }
                    return;
                }
                alphaSurface = true;
                Redraw();
            }

            private void Redraw(bool paneChanged = true)
            {
                if (IsDisposed || !IsHandleCreated || Width <= 0 || Height <= 0) return;
                if (lettering != null)
                {
                    if (!lettering.UpdateInk() || (paneOpacity != GlassAlpha &&
                        !SetWallpaperAlpha(GlassAlpha)))
                    {
                        lettering.Dispose();
                        lettering = null;
                        UseOpaqueSurface();
                        return;
                    }
                    paneOpacity = GlassAlpha;
                    if (paneChanged) Invalidate();
                    return;
                }
                if (!alphaSurface) { Invalidate(); return; }
                using (var frame = RenderFrame())
                    if (Present(frame)) return;
                UseOpaqueSurface();
            }

            private void UseOpaqueSurface()
            {
                alphaSurface = false;
                if (!pinned) SetWallpaperAlpha(255);
                else SetLayeredWindowAttributes(Handle, 0, 255, 2);
                BackColor = state.options.light ? Color.White : Color.FromArgb(7, 23, 38);
                if (pinned)
                    using (var path = Rounded(0, 0, Width, Height, Px(23))) Region = new Region(path);
                Refresh();
            }

            internal Bitmap RenderFrame()
            {
                var frame = new Bitmap(Width, Height, PixelFormat.Format32bppPArgb);
                using (var g = Graphics.FromImage(frame)) DrawClock(g);
                return frame;
            }

            [StructLayout(LayoutKind.Sequential)]
            private struct Blend { internal byte Operation, Flags, Alpha, HasAlpha; }
            [DllImport("user32.dll")] private static extern bool UpdateLayeredWindow(IntPtr hwnd,
                IntPtr destination, ref Point position, ref Size size, IntPtr source, ref Point origin,
                int colorKey, ref Blend blend, uint flags);
            [DllImport("gdi32.dll")] private static extern IntPtr CreateCompatibleDC(IntPtr dc);
            [DllImport("gdi32.dll")] private static extern IntPtr SelectObject(IntPtr dc, IntPtr bitmap);
            [DllImport("gdi32.dll")] private static extern bool DeleteObject(IntPtr bitmap);
            [DllImport("gdi32.dll")] private static extern bool DeleteDC(IntPtr dc);

            private bool Present(Bitmap frame)
            {
                IntPtr dc = CreateCompatibleDC(IntPtr.Zero);
                if (dc == IntPtr.Zero) return false;
                IntPtr bits = IntPtr.Zero, previous = IntPtr.Zero;
                try
                {
                    bits = frame.GetHbitmap(Color.FromArgb(0));
                    previous = SelectObject(dc, bits);
                    if (previous == IntPtr.Zero) return false;
                    var blend = new Blend { Alpha = 255, HasAlpha = 1 };
                    var origin = Point.Empty;
                    var size = frame.Size;
                    var position = ScreenPosition;
                    return UpdateLayeredWindow(Handle, IntPtr.Zero, ref position, ref size, dc, ref origin, 0, ref blend, 2);
                }
                finally
                {
                    if (previous != IntPtr.Zero) SelectObject(dc, previous);
                    if (bits != IntPtr.Zero) DeleteObject(bits);
                    DeleteDC(dc);
                }
            }

            private static Color Accent(string preset, bool light)
            {
                if (preset == "flip") return light ? Color.FromArgb(82, 52, 154) : Color.FromArgb(223, 207, 255);
                if (preset == "orbit") return light ? Color.FromArgb(135, 66, 22) : Color.FromArgb(255, 217, 160);
                return light ? Color.FromArgb(0, 95, 87) : Color.FromArgb(152, 255, 229);
            }

            private void DrawPane(Graphics g, Color accent, int alpha)
            {
                var opts = state.options;
                bool orbit = opts.preset == "orbit", flip = opts.preset == "flip";
                int height = Header + Row * rows.Count + (rows.Count == 0 ? 0 : 10);
                Color tint = opts.light ? (orbit ? Color.FromArgb(255, 247, 232) : flip ? Color.FromArgb(246, 241, 255) :
                    Color.FromArgb(228, 247, 255)) : (orbit ? Color.FromArgb(38, 25, 31) : flip ?
                    Color.FromArgb(23, 18, 45) : Color.FromArgb(7, 23, 38));
                // A translucent body, sloping specular highlights and a narrow double rim.
                using (var body = Rounded(1, 1, CardWidth - 2, height - 2, 23))
                using (var fill = new SolidBrush(Color.FromArgb(alpha, tint)))
                using (var gloss = new LinearGradientBrush(new Rectangle(0, 0, CardWidth, height),
                    Color.White, Color.Transparent, 62f))
                {
                    gloss.InterpolationColors = new ColorBlend {
                        Positions = new float[] { 0, .13f, .36f, .78f, 1 },
                        Colors = new[] { Color.FromArgb(102, Color.White), Color.FromArgb(30, Color.White),
                            Color.FromArgb(0, Color.White), Color.FromArgb(3, accent), Color.FromArgb(46, accent) }
                    };
                    g.FillPath(fill, body);
                    g.FillPath(gloss, body);
                    // Curved reflections follow the lip of the glass.
                    using (var shine = new GraphicsPath())
                    using (var sheen = new LinearGradientBrush(new Rectangle(0, 0, CardWidth, 62),
                        Color.FromArgb(50, Color.White), Color.FromArgb(0, Color.White), 86f))
                    {
                        shine.AddBezier(4, 23, 14, -8, 74, 11, 189, 4);
                        shine.AddBezier(189, 4, 101, 13, 14, 31, 4, 74);
                        shine.CloseFigure();
                        g.FillPath(sheen, shine);
                    }
                    using (var shine = new Pen(Color.FromArgb(85, Color.White), 1.6f))
                    {
                        g.DrawBezier(shine, 6, 25, 7, 6, 19, 5, 39, 5);
                        g.DrawBezier(shine, 268, height - 5, 304, height - 6, 325, height - 1, 326, height - 27);
                    }
                    using (var edge = new LinearGradientBrush(new Rectangle(0, 0, CardWidth, height),
                        Color.White, accent, 52f))
                    {
                        edge.InterpolationColors = new ColorBlend {
                            Positions = new float[] { 0, .28f, .57f, .86f, 1 },
                            Colors = new[] { Color.White, Color.FromArgb(90, Color.White), Color.FromArgb(36, Color.White),
                                Color.FromArgb(137, accent), Color.FromArgb(222, Color.White) }
                        };
                        using (var pen = new Pen(edge, 1.35f)) g.DrawPath(pen, body);
                    }
                    using (var inner = Rounded(3, 3, CardWidth - 6, height - 6, 21))
                    using (var rim = new Pen(Color.FromArgb(32, Color.White), 1)) g.DrawPath(rim, inner);
                }
                if (orbit)
                {
                    using (var face = new SolidBrush(Color.FromArgb(22, Color.White)))
                        g.FillEllipse(face, 16, 14, 104, 104);
                }
                if (flip) DrawTiles(g);
                if (rows.Count > 0)
                {
                    using (var panel = Rounded(8, Header, CardWidth - 16, Row * rows.Count, 16))
                    using (var wash = new SolidBrush(Color.FromArgb(43, tint)))
                    using (var pen = new Pen(Color.FromArgb(34, Color.White)))
                    {
                        g.FillPath(wash, panel);
                        g.DrawPath(pen, panel);
                    }
                }
            }

            private void DrawGlass(Graphics g, DateTime now, Color ink, Color muted, Color accent)
            {
                var opts = state.options;
                bool orbit = opts.preset == "orbit", flip = opts.preset == "flip";
                string date = now.ToString("M月d日") + "  星期" + "日一二三四五六"[(int)now.DayOfWeek];
                if (!state.use24) date += now.Hour < 12 ? "  上午" : "  下午";
                Label(g, date, muted, orbit ? 12 : 13, orbit ? 132 : 22, 11, orbit ? 151 : 222, 25, true);
                using (var dots = new SolidBrush(hover == "menu" ? accent : muted))
                    for (int i = 0; i < 3; i++) g.FillEllipse(dots, 290 + i * 7, 22, 3.5f, 3.5f);
                string time = now.ToString(state.use24 ? "HH':'mm" : "hh':'mm");
                if (orbit) DrawOrbit(g, now, time, ink, accent);
                else if (flip) DrawFlip(g, now, time, ink, accent);
                else
                {
                    int width = state.seconds ? 221 : CardWidth;
                    Label(g, time, ink, 70, state.seconds ? 4 : 0, 25, width, 92, false, true, "Segoe UI Semibold");
                    if (state.seconds)
                    {
                        using (var track = new Pen(Color.FromArgb(74, ink), 3))
                        using (var pen = new Pen(accent, 3) { StartCap = LineCap.Round, EndCap = LineCap.Round })
                        {
                            g.DrawEllipse(track, 242, 45, 59, 59);
                            if (now.Second > 0) g.DrawArc(pen, 242, 45, 59, 59, -90, now.Second * 6);
                        }
                        Label(g, now.Second.ToString("00"), accent, 23, 240, 51, 64, 44, true, true, "Segoe UI");
                    }
                }
            }

            private void DrawTiles(Graphics g)
            {
                int left = state.seconds ? 18 : 35, width = state.seconds ? 51 : 58;
                for (int i = 0; i < 4; i++)
                {
                    int x = left + (width + 5) * i + (i >= 2 ? 14 : 0);
                    using (var tile = Rounded(x, 42, width, 74, 11))
                    using (var fill = new LinearGradientBrush(new Rectangle(x, 42, width, 74),
                        Color.FromArgb(64, Color.White), Color.FromArgb(12, Color.White), 90f))
                    using (var edge = new Pen(Color.FromArgb(84, Color.White)))
                    {
                        g.FillPath(fill, tile);
                        g.DrawPath(edge, tile);
                    }
                }
            }

            private void DrawFlip(Graphics g, DateTime now, string time, Color ink, Color accent)
            {
                int left = state.seconds ? 18 : 35, width = state.seconds ? 51 : 58;
                string digits = time.Replace(":", "");
                using (var seam = new Pen(Color.FromArgb(98, 28, 22, 45), 1.4f))
                for (int i = 0; i < 4; i++)
                {
                    int x = left + (width + 5) * i + (i >= 2 ? 14 : 0);
                    Label(g, digits[i].ToString(), ink, 52, x, 40, width, 74, false, true, "Segoe UI Semibold");
                    g.DrawLine(seam, x, 79, x + width, 79);
                }
                using (var dot = new SolidBrush(accent))
                    for (int i = 0; i < 2; i++) g.FillEllipse(dot, left + 2 * width + 12, 67 + 17 * i, 5, 5);
                if (state.seconds)
                    Label(g, now.Second.ToString("00"), accent, 22, 259, 76, 55, 40, true, true, "Segoe UI");
            }

            private void DrawOrbit(Graphics g, DateTime now, string time, Color ink, Color accent)
            {
                var saved = g.Save();
                g.TranslateTransform(68, 66);
                using (var rim = new Pen(Color.FromArgb(150, accent), 1.2f))
                using (var major = new Pen(ink, 2))
                using (var minor = new Pen(Color.FromArgb(148, ink), 1))
                {
                    g.DrawEllipse(rim, -52, -52, 104, 104);
                    for (int i = 0; i < 60; i++)
                    {
                        g.DrawLine(i % 5 == 0 ? major : minor, 0, -46, 0, i % 5 == 0 ? -39 : -44);
                        g.RotateTransform(6);
                    }
                }
                Hand(g, now.Hour * 30 + now.Minute * .5f, 25, 4, ink);
                Hand(g, now.Minute * 6, 35, 2.7f, ink);
                if (state.seconds) Hand(g, now.Second * 6, 42, 1.4f, accent);
                using (var cap = new SolidBrush(accent)) g.FillEllipse(cap, -3, -3, 6, 6);
                g.Restore(saved);
                Label(g, time, ink, 54, 126, 30, 194, 71, false, false, "Segoe UI Semibold");
                using (var track = new Pen(Color.FromArgb(57, ink), 2))
                using (var progress = new Pen(accent, 2))
                {
                    g.DrawLine(track, 136, 107, 304, 107);
                    g.DrawLine(progress, 136, 107, 136 + 168 * now.Minute / 60f, 107);
                }
            }

            private static void Hand(Graphics g, float degrees, int length, float width, Color color)
            {
                var saved = g.Save();
                g.RotateTransform(degrees);
                using (var pen = new Pen(color, width) { StartCap = LineCap.Round, EndCap = LineCap.Round })
                    g.DrawLine(pen, 0, 5, 0, -length);
                g.Restore(saved);
            }
        }
    }
}
