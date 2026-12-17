using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Threading.Tasks;
using System.Windows.Forms;
using ShiJingClock.Windows;

// Compile with the Windows sources, /main:DesktopClockSmoke and the packaged WebView2 assemblies.
internal static class DesktopClockSmoke
{
    [DllImport("user32.dll")] private static extern IntPtr GetParent(IntPtr hwnd);
    [DllImport("user32.dll")] private static extern int GetWindowLong(IntPtr hwnd, int index);
    [DllImport("user32.dll")] private static extern IntPtr WindowFromPoint(Point point);
    [DllImport("user32.dll")] private static extern IntPtr GetDC(IntPtr hwnd);
    [DllImport("user32.dll")] private static extern int ReleaseDC(IntPtr hwnd, IntPtr dc);
    [DllImport("gdi32.dll")] private static extern bool BitBlt(IntPtr destination, int x, int y,
        int width, int height, IntPtr source, int sx, int sy, int flags);
    private const int NoRedirectionBitmap = 0x00200000, Layered = 0x00080000;
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern IntPtr FindWindowEx(IntPtr parent, IntPtr after, string name, string title);
    [DllImport("user32.dll")] private static extern IntPtr GetWindow(IntPtr hwnd, int command);
    private static void CheckWallpaper(Form form)
    {
        var clock = (DesktopClock.ClockWindow)form;
        clock.CheckDesktop();
        const int passThrough = Layered | 0x20;
        Check(!form.TopMost && (GetWindowLong(form.Handle, -20) & passThrough) == passThrough,
            "Wallpaper clock passes mouse input through");
        var parent = GetParent(form.Handle);
        Check(parent != IntPtr.Zero && clock.HasCurrentDesktop(), "Attached to Explorer wallpaper host");
        var view = FindWindowEx(parent, IntPtr.Zero, "SHELLDLL_DefView", null);
        if (view == IntPtr.Zero) return; // Separate WorkerW on older Windows.
        var previous = GetWindow(form.Handle, 3); // GW_HWNDPREV
        if (previous != view)
        {
            Check((GetWindowLong(previous, -20) & passThrough) == passThrough, "Text passes clicks through");
            previous = GetWindow(previous, 3);
        }
        Check(previous == view, "Icons above clock after desktop refresh");
    }
    private static void Click(Form form, int x, int y)
    {
        x = x * form.Width / 332;
        y = y * form.Width / 332;
        var flags = BindingFlags.NonPublic | BindingFlags.Instance;
        foreach (string method in new[] { "OnMouseDown", "OnMouseUp" })
            form.GetType().GetMethod(method, flags).Invoke(form, new object[] { new MouseEventArgs(MouseButtons.Left, 1, x, y, 0) });
    }
    private static string folder;
    private static WebShellForm shell;
    private static Form Clock()
    {
        return Application.OpenForms.Cast<Form>().FirstOrDefault(form => form.Text == "时静 · 桌面时钟");
    }
    private static void Check(bool success, string message)
    {
        if (!success) throw new InvalidOperationException(message);
        Console.WriteLine("OK " + message);
    }
    // Reproduce Explorer's compositor-only desktop even when other apps cover the real desktop.
    private sealed class DesktopHost : Form
    {
        protected override bool ShowWithoutActivation { get { return true; } }
        protected override CreateParams CreateParams
        {
            get
            {
                var cp = base.CreateParams;
                cp.ExStyle |= NoRedirectionBitmap;
                return cp;
            }
        }
    }
    private static void CheckRoundedCorners(Form form, Color backdrop, bool glass)
    {
        // Sample the composited window, since a rounded region alone can still show square corners.
        int radius = (int)Math.Round(form.Width * (glass ? 23 : 19) / 332.0);
        int errors = 0;
        using (var corner = new Bitmap(radius, radius))
        using (var g = Graphics.FromImage(corner))
        {
            foreach (bool right in new[] { false, true })
            foreach (bool bottom in new[] { false, true })
            {
                var point = form.PointToScreen(new Point(right ? form.Width - radius : 0, bottom ? form.Height - radius : 0));
                g.CopyFromScreen(point, Point.Empty, corner.Size);
                for (int i = 1; i < radius; i++)
                {
                    var color = corner.GetPixel(right ? radius - 1 - i : i, bottom ? radius - 1 - i : i);
                    bool transparent = Math.Abs(color.R - backdrop.R) + Math.Abs(color.G - backdrop.G) +
                        Math.Abs(color.B - backdrop.B) < 9;
                    if ((i <= radius / 6 && !transparent) || (i >= radius / 2 && transparent)) errors++;
                }
            }
        }
        Check(errors == 0, "All four corners expose wallpaper and keep the inner surface");
    }

    private static async Task CheckCompositedClock(bool glass)
    {
        using (var backdrop = new Form { FormBorderStyle = FormBorderStyle.None, BackColor = Color.FromArgb(40, 92, 114),
            StartPosition = FormStartPosition.Manual, TopMost = true, ShowInTaskbar = false })
        using (var host = new DesktopHost { FormBorderStyle = FormBorderStyle.None,
            StartPosition = FormStartPosition.Manual, TopMost = true, ShowInTaskbar = false })
        using (var form = new DesktopClock.ClockWindow(false, _ => {}, _ => {}, _ => {}, () => {}))
        {
            var options = new DesktopClock.Options { enabled = true, schedule = true, todos = true,
                courses = true, ai = true, preset = glass ? "flow" : "classic", transparency = 38 };
            form.UpdateContent(new DesktopClock.State { options = options, seconds = true, use24 = true }, "", "暂无课程");
            form.Place(null, Screen.PrimaryScreen.WorkingArea);
            host.Bounds = form.Bounds;
            backdrop.Bounds = form.Bounds;
            backdrop.Show();
            host.Show();
            form.Show();
            Check(form.AttachTo(host.Handle), "Attach to compositor-only desktop");
            await Task.Delay(450);
            CheckRoundedCorners(form, backdrop.BackColor, glass);
            var area = new Rectangle(form.Width / 12, form.Width / 8, form.Width / 2, form.Width / 5);
            var origin = form.PointToScreen(area.Location);
            Check(WindowFromPoint(origin) != form.Handle, "Visible clock leaves clicks to desktop");
            // DrawToBitmap alone succeeds even when the compositor displays a black rectangle.
            using (var expected = form.RenderFrame())
            using (var actual = new Bitmap(area.Width, area.Height))
            {
                if (glass) CheckGlass(form, expected);
                using (var g = Graphics.FromImage(actual))
                {
                    var screenDC = GetDC(IntPtr.Zero);
                    var dc = g.GetHdc();
                    try { BitBlt(dc, 0, 0, area.Width, area.Height, screenDC, origin.X, origin.Y, 0x40CC0020); }
                    finally { g.ReleaseHdc(dc); ReleaseDC(IntPtr.Zero, screenDC); }
                }
                int digits = 0, visible = 0, background = 0, matched = 0;
                for (int x = 0; x < area.Width; x += 2)
                    for (int y = 0; y < area.Height; y += 2)
                    {
                        var pixel = expected.GetPixel(area.X + x, area.Y + y);
                        var screen = actual.GetPixel(x, y);
                        if (pixel.R >= 200 && pixel.A > 240)
                        {
                            digits++;
                            if (screen.R >= 180) visible++;
                        }
                        else if (pixel.R < 60)
                        {
                            background++;
                            if (Math.Abs(screen.B - (pixel.B * pixel.A + 114 * (255 - pixel.A)) / 255) < 15) matched++;
                        }
                    }
                Console.WriteLine("Digits " + visible + "/" + digits + " background " + matched + "/" + background);
                expected.Save(Path.Combine(folder, glass ? "glass.png" : "classic.png"));
                Check(digits > 100 && visible > digits * .9, "Clock digits visible on screen");
                Check(background > 100 && matched > background * .9, "Clock background visible on screen");
            }
            var large = new DesktopClock.Options { enabled = true, preset = options.preset,
                large = true, light = true, transparency = 65 };
            form.UpdateContent(new DesktopClock.State { options = large, use24 = true }, "", "");
            host.Bounds = new Rectangle(form.ScreenPosition, form.Size);
            backdrop.Bounds = host.Bounds;
            form.CheckDesktop();
            await Task.Delay(350);
            CheckRoundedCorners(form, backdrop.BackColor, glass);
        }
    }
    private static void CheckGlass(Form form, Bitmap frame)
    {
        Check((GetWindowLong(form.Handle, -20) & Layered) != 0, "Layered surface active");
        int alpha = frame.GetPixel(frame.Width / 2, frame.Height - 9).A;
        Check(frame.GetPixel(0, 0).A == 0 && alpha > 0 && alpha < 255, "Transparent corners and translucent body");
    }
    private static async Task Run(bool restart)
    {
        var watch = Stopwatch.StartNew();
        while (shell.WebCore == null || shell.WebCore.Source != WebShellForm.AppPage ||
            await shell.WebCore.ExecuteScriptAsync("!!document.getElementById('desktopClock-enabled')") != "true")
        {
            if (watch.ElapsedMilliseconds > 12000) throw new TimeoutException("WebView2 initialization " +
                shell.Visible + " clock " + (Clock() != null) + " " + (shell.WebCore == null ? "null" : shell.WebCore.Source)
                + " " + shell.Controls.OfType<Label>().First().Text);
            await Task.Delay(200);
        }
        var core = shell.WebCore;
        var startup = new WindowsStartup(Path.Combine(folder, "Startup"), Application.ExecutablePath);
        const string startupSwitch = "document.getElementById('desktopClock-startup')";
        Check(await core.ExecuteScriptAsync("Android.getVersion()==='2.1.0' && document.querySelector('.version').textContent.includes('2.1.0')") == "true", "Windows and shared UI version");
        if (restart)
        {
            await Task.Delay(600);
            Check(startup.State() == "on" && await core.ExecuteScriptAsync(startupSwitch + ".checked") == "true", "Startup restored from shortcut");
            await core.ExecuteScriptAsync(startupSwitch + ".click()");
            Check(startup.State() == "off" && Directory.GetFiles(Path.Combine(folder, "Startup")).Length == 0, "Startup shortcut removed");
            Check(await core.ExecuteScriptAsync("document.getElementById('clock-preset-orbit').getAttribute('aria-pressed')==='true' && document.getElementById('desktopClock-transparency').value==='52'") == "true", "Restored preset and transparency");
            Check(!shell.Visible && Clock().TopMost && Math.Abs(Clock().Height - 132 * Clock().Width / 332f) < 2 &&
                await core.ExecuteScriptAsync("document.getElementById('desktopClock-solo').checked") == "true", "Restored settings");
            await core.ExecuteScriptAsync("desktopClockCommand('enabled')");
            await Task.Delay(300);
            Check(Clock() == null, "Close clock");
            return;
        }
        Check(Clock() == null, "Opt-in");
        Check(startup.State() == "off" && await core.ExecuteScriptAsync(startupSwitch + ".checked") == "false", "Windows startup off by default");
        await core.ExecuteScriptAsync(startupSwitch + ".click()");
        Check(startup.State() == "on" && Clock() == null, "Startup enabled independently of desktop clock");
        var other = new WindowsStartup(Path.Combine(folder, "Startup"), Path.Combine(folder, "新版本 文件夹", "Smoke.exe"));
        Check(other.State() == "moved" && other.Set(true) == "on" && startup.State() == "moved" &&
            startup.Set(true) == "on" && Directory.GetFiles(Path.Combine(folder, "Startup")).Length == 1, "Moving versions retargets a single shortcut");
        await CheckCompositedClock(false);
        await CheckCompositedClock(true);
        await core.ExecuteScriptAsync("openDesktopTarget('display');document.getElementById('desktopClock-enabled').click();" +
            "openDesktopTarget('add');taskTitle.value='归还图书';taskSave.click();addTaskBtn.click();" +
            "taskTitle.value='项目讨论';taskSave.click();document.getElementById('desktopClock-performance').click();");
        await Task.Delay(1600);
        await core.ExecuteScriptAsync(
            "Android.updateCourseWidget(JSON.stringify({rows:[{name:'高等数学',room:'A203',start:Date.now()+3600000,end:Date.now()+7200000}]}))");
        await Task.Delay(300);
        var form = Clock();
        Check(form != null && form.Visible && !form.TopMost && Math.Abs(form.Height - 352 * form.Width / 332f) < 2, "Five desktop rows");
        int standard = form.Width;
        CheckWallpaper(form);
        Console.WriteLine("Explorer parent: " + GetParent(form.Handle));
        var model = (DesktopClock.State)form.GetType().GetField("state", BindingFlags.Instance | BindingFlags.NonPublic).GetValue(form);
        Check(model.todos.Contains("归还图书") && model.schedule.Contains("项目讨论"), "Task and schedule synchronized");
        Capture(form, "clock");
        Check(model.options.preset == "flow" && model.options.transparency == 38, "Default glass preset");
        Check(await core.ExecuteScriptAsync("getComputedStyle(document.querySelector('.clock-presets')).display==='grid' && document.querySelectorAll('.clock-presets button').length===4 && document.getElementById('desktopClock-transparency').clientWidth>30") == "true", "Preset cards and slider visible");
        var beforePreset = form.PointToScreen(Point.Empty);
        await core.ExecuteScriptAsync("document.getElementById('clock-preset-flip').click();");
        await Task.Delay(250);
        Capture(Clock(), "flip");
        await core.ExecuteScriptAsync("desktopClockCommand('preset:classic')");
        await Task.Delay(250);
        Check(await core.ExecuteScriptAsync("document.querySelector('.clock-transparency').hidden") == "true" &&
            Clock().PointToScreen(Point.Empty) == beforePreset, "Classic surface at same position, no glass slider");
        CheckWallpaper(Clock());
        await core.ExecuteScriptAsync("desktopClockCommand('preset:flow')");
        await Task.Delay(250);
        form = Clock();
        Check(form.PointToScreen(Point.Empty) == beforePreset, "Restored glass position");
        Check(form.GetType().GetField("course", BindingFlags.Instance | BindingFlags.NonPublic).GetValue(form).ToString().Contains("A203"), "Next course");
        await core.ExecuteScriptAsync("chrome.webview.postMessage('hideMain')");
        await Task.Delay(350);
        Check(!shell.Visible && form.Visible, "Hidden main window");
        var mode = (ToolStripMenuItem)typeof(WebShellForm).GetField("clockMode", BindingFlags.Instance | BindingFlags.NonPublic).GetValue(shell);
        mode.PerformClick();
        await Task.Delay(400);
        form = Clock();
        Check(form.TopMost && GetParent(form.Handle) == IntPtr.Zero &&
            WindowFromPoint(form.PointToScreen(new Point(56,72))) == form.Handle, "Tray enables interactive pinned clock");
        Click(form, 60, 68);
        await Task.Delay(300);
        Check(shell.Visible && await core.ExecuteScriptAsync("document.querySelector('.tab-page.active').dataset.page") == "\"pomodoro\"", "Clock opens focus timer");
        Click(form, 60, 238);
        await Task.Delay(300);
        Check(await core.ExecuteScriptAsync("document.querySelector('.tab-page.active').dataset.page") == "\"courses\"", "Courses shortcut");
        Click(form, 60, 275);
        await Task.Delay(300);
        Check(await core.ExecuteScriptAsync("document.querySelector('.tab-page.active').dataset.page") == "\"performance\"", "Performance shortcut");
        Click(form, 60, 316);
        await Task.Delay(300);
        Check(await core.ExecuteScriptAsync("!aiChat.hidden") == "true", "AI shortcut");
        await core.ExecuteScriptAsync("aiChatClose.click()");
        Click(form, 302, 192);
        await Task.Delay(300);
        Check(await core.ExecuteScriptAsync("taskModal.classList.contains('show')&&!taskDate.value&&!taskTime.value") == "true", "Quick add");
        await core.ExecuteScriptAsync("taskCancel.click()");
        Click(form, 60, 26);
        await Task.Delay(300);
        Check(await core.ExecuteScriptAsync("document.querySelector('.tab-page.active').dataset.page") == "\"schedule\"", "Date opens schedule");
        form.ContextMenuStrip.Items[0].PerformClick();
        await Task.Delay(450);
        Check(shell.Visible && await core.ExecuteScriptAsync("document.querySelector('.tab-page.active').dataset.page") == "\"display\"", "Reopen display");
        form.ContextMenuStrip.Items[3].PerformClick();
        await Task.Delay(400);
        CheckWallpaper(Clock());
        Check(Clock().PointToScreen(Point.Empty) == beforePreset, "Return to wallpaper at same location");
        mode.PerformClick();
        await Task.Delay(400);
        form = Clock();
        Check(form.TopMost && GetParent(form.Handle) == IntPtr.Zero, "Pinned window");
        form.ContextMenuStrip.Items.OfType<ToolStripMenuItem>().First(item => item.Text == "时钟预设").DropDownItems["orbit"].PerformClick();
        await Task.Delay(350);
        await core.ExecuteScriptAsync("(()=>{const slider=document.getElementById('desktopClock-transparency');slider.value=52;['input','change'].forEach(e=>slider.dispatchEvent(new Event(e)));})()");
        await Task.Delay(300);
        Capture(form, "orbit");
        await core.ExecuteScriptAsync("desktopClockCommand('light');desktopClockCommand('large');" +
            "document.querySelector('[data-setting=showSeconds]').click();document.querySelector('[data-format=\"12\"]').click();");
        await Task.Delay(400);
        form = Clock();
        Check(Math.Abs(form.Width - standard * 1.25) < 2 && Math.Abs(form.Height - 352 * form.Width / 332f) < 2, "Larger window");
        Capture(form, "light");
        await core.ExecuteScriptAsync("['schedule','todos','performance','courses','ai'].forEach(desktopClockCommand)");
        await Task.Delay(300);
        Check(Math.Abs(Clock().Height - 132 * Clock().Width / 332f) < 2, "Clock only");
        await core.ExecuteScriptAsync("desktopClockCommand('solo')");
        await Task.Delay(250);
    }
    private static void Capture(Form form, string name)
    {
        using (var image = ((DesktopClock.ClockWindow)form).RenderFrame())
        {
            CheckGlass(form, image);
            image.Save(Path.Combine(folder, name + ".png"), System.Drawing.Imaging.ImageFormat.Png);
        }
    }
    [STAThread]
    private static void Main(string[] args)
    {
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        folder = Path.GetFullPath(args[0]);
        Directory.CreateDirectory(folder);
        Console.WriteLine(folder);
        Launch(args.Length > 1 && args[1] == "restart");
    }
    private static void Launch(bool restart)
    {
        shell = new WebShellForm(null, Path.Combine(folder, "Profile"), folder);
        shell.Shown += async delegate
        {
            try { await Run(restart); }
            catch (Exception e) { Console.Error.WriteLine(e); Environment.ExitCode = 1; }
            finally { shell.Quit(); }
        };
        Application.Run(shell);
    }
}
