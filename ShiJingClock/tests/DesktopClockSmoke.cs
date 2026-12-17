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
    [DllImport("user32.dll")] private static extern IntPtr ChildWindowFromPointEx(IntPtr parent, Point point, uint flags);
    [DllImport("user32.dll")] private static extern bool ScreenToClient(IntPtr hwnd, ref Point point);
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
            var area = new Rectangle(form.Width / 12, form.Width / 8, form.Width / 2, form.Width / 5);
            var origin = form.PointToScreen(area.Location);
            Check(WindowFromPoint(origin) == form.Handle, "Visible clock accepts clicks");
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
        if (restart)
        {
            await Task.Delay(600);
            Check(await core.ExecuteScriptAsync("document.getElementById('clock-preset-orbit').getAttribute('aria-pressed')==='true' && document.getElementById('desktopClock-transparency').value==='52'") == "true", "Restored preset and transparency");
            Check(!shell.Visible && Clock().TopMost && Math.Abs(Clock().Height - 132 * Clock().Width / 332f) < 2 &&
                await core.ExecuteScriptAsync("document.getElementById('desktopClock-solo').checked") == "true", "Restored settings");
            await core.ExecuteScriptAsync("desktopClockCommand('enabled')");
            await Task.Delay(300);
            Check(Clock() == null, "Close clock");
            return;
        }
        Check(Clock() == null, "Opt-in");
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
        await core.ExecuteScriptAsync("desktopClockCommand('preset:flow')");
        await Task.Delay(250);
        form = Clock();
        Check(form.PointToScreen(Point.Empty) == beforePreset, "Restored glass position");
        Check(form.GetType().GetField("course", BindingFlags.Instance | BindingFlags.NonPublic).GetValue(form).ToString().Contains("A203"), "Next course");
        await core.ExecuteScriptAsync("chrome.webview.postMessage('hideMain')");
        await Task.Delay(350);
        Check(!shell.Visible && form.Visible, "Hidden main window");
        IntPtr desktop = GetParent(form.Handle);
        Point p = form.PointToScreen(new Point(56,72));
        Console.WriteLine("Location " + p);
        if (desktop != IntPtr.Zero)
        {
            if ((GetWindowLong(desktop, -20) & NoRedirectionBitmap) != 0)
                Check((GetWindowLong(form.Handle, -20) & Layered) != 0, "Clock has an independent surface on Explorer");
            ScreenToClient(desktop, ref p);
            Check(ChildWindowFromPointEx(desktop, p, 7) == form.Handle, "Clock receives desktop clicks");
        }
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
