using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace ShiJingClock.Windows
{
    internal sealed class WebShellForm : Form
    {
        internal const string AppHost = "shijing.windows";
        internal const string AppOrigin = "https://" + AppHost;
        internal const string AppPage = AppOrigin + "/index.html";
        private static readonly Regex JavascriptName = new Regex(@"\A[A-Za-z_$][A-Za-z0-9_$]*\z");

        private readonly WebView2 view;
        private readonly Label loading;
        private readonly NotifyIcon tray;
        private readonly ContextMenuStrip trayMenu;
        private readonly ToolStripMenuItem desktopClock;
        private readonly ToolStripMenuItem clockMode;
        private readonly DesktopBridge bridge;
        private readonly string assets;
        private readonly string profile;
        private bool initialized;
        private bool startWithClock;
        private bool willQuit;
        private bool applicationVisible;
        private bool fullscreen;
        private bool alwaysOnTop;
        private Rectangle previousBounds;
        private FormWindowState previousState;

        internal WebShellForm(string webAssets = null, string userDataFolder = null, string storageFolder = null)
        {
            assets = webAssets ?? Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "www");
            profile = userDataFolder ?? Path.Combine(AppStorage.Root, "WebView2");
            Text = "时静";
            StartPosition = FormStartPosition.CenterScreen;
            MinimumSize = new Size(360, 410);
            ClientSize = new Size(1010, 630);
            AutoScaleMode = AutoScaleMode.Dpi;
            BackColor = Color.FromArgb(13, 21, 36);

            view = new WebView2 { Dock = DockStyle.Fill, DefaultBackgroundColor = BackColor };
            loading = new Label
            {
                Dock = DockStyle.Fill,
                ForeColor = Color.White,
                TextAlign = ContentAlignment.MiddleCenter,
                Text = "时静 · 正在加载"
            };
            Controls.Add(view);
            Controls.Add(loading);
            loading.BringToFront();

            Icon appIcon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
            if (appIcon != null) Icon = appIcon;
            trayMenu = new ContextMenuStrip();
            trayMenu.Items.Add("打开时静", null, delegate { RestoreWindow(); });
            desktopClock = new ToolStripMenuItem("桌面时钟", null, delegate { CallWeb("desktopClockCommand", "\"enabled\""); });
            trayMenu.Items.Add(desktopClock);
            clockMode = new ToolStripMenuItem("桌面时钟置顶", null, delegate { CallWeb("desktopClockCommand", "\"pinned\""); });
            clockMode.Visible = false;
            trayMenu.Items.Add(clockMode);
            trayMenu.Items.Add("桌面时钟设置", null, delegate { OpenClockTarget("display"); });
            trayMenu.Items.Add("切换全屏", null, delegate { RestoreWindow(); SetFullscreen(!fullscreen); });
            trayMenu.Items.Add("退出时静", null, delegate { Quit(); });
            tray = new NotifyIcon { Text = "时静", Icon = appIcon ?? SystemIcons.Application, ContextMenuStrip = trayMenu };
            tray.DoubleClick += delegate { RestoreWindow(); };
            bridge = new DesktopBridge(this, CallWeb, assets, storageFolder);

            Shown += async delegate { await InitializeAsync(); };
            VisibleChanged += delegate { UpdateVisibility(); };
            Resize += delegate { UpdateVisibility(); };
        }

        internal CoreWebView2 WebCore { get { return view.CoreWebView2; } }

        private async Task InitializeAsync()
        {
            try
            {
                if (!File.Exists(Path.Combine(assets, "index.html")))
                    throw new FileNotFoundException("请完整解压时静 Windows 版，保留程序旁的 www 文件夹。");
                var environment = await CoreWebView2Environment.CreateAsync(null, profile);
                if (IsDisposed || willQuit) return;
                await view.EnsureCoreWebView2Async(environment);
                if (IsDisposed || willQuit) return;
                var core = view.CoreWebView2;
                core.Settings.AreDefaultContextMenusEnabled = false;
                core.Settings.AreDevToolsEnabled = false;
                core.Settings.AreBrowserAcceleratorKeysEnabled = false;
                core.Settings.IsStatusBarEnabled = false;
                core.Settings.IsZoomControlEnabled = false;
                core.Settings.IsBuiltInErrorPageEnabled = false;
                core.Settings.IsPasswordAutosaveEnabled = false;
                core.Settings.IsGeneralAutofillEnabled = false;
                core.Settings.IsWebMessageEnabled = true;
                core.SetVirtualHostNameToFolderMapping(AppHost, assets, CoreWebView2HostResourceAccessKind.Deny);
                core.NavigationStarting += KeepLocalPage;
                core.FrameNavigationStarting += delegate(object sender, CoreWebView2NavigationStartingEventArgs args)
                {
                    args.Cancel = true;
                };
                core.NewWindowRequested += delegate(object sender, CoreWebView2NewWindowRequestedEventArgs args)
                {
                    args.Handled = true;
                    if (args.IsUserInitiated) OpenExternal(args.Uri);
                };
                core.PermissionRequested += OnPermissionRequested;
                core.WebMessageReceived += OnWebMessage;
                core.NavigationCompleted += OnNavigationCompleted;

                core.AddHostObjectToScript("ShiJingNative", bridge);
                string platformScript = Path.Combine(assets, "windows.js");
                string chartsScript = Path.Combine(assets, "desktop-performance.js");
                if (!File.Exists(platformScript) || !File.Exists(chartsScript))
                    throw new FileNotFoundException("缺少 Windows 界面资源。请重新解压 Windows 版。");
                string script = BridgeScript() + "\n;(function(){if(window!==window.top||location.origin!=='" +
                    AppOrigin + "')return;\n" + File.ReadAllText(chartsScript) + "\n" +
                    File.ReadAllText(platformScript) + "\n})();";
                await core.AddScriptToExecuteOnDocumentCreatedAsync(script);
                if (!IsDisposed && !willQuit) core.Navigate(AppPage);
            }
            catch (Exception error)
            {
                if (IsDisposed || willQuit) return;
                loading.Text = error is WebView2RuntimeNotFoundException
                    ? "缺少 Microsoft Edge WebView2 Runtime。安装后请重新打开时静。"
                    : "时静界面加载失败。请重新解压后再试。\n\n" + error.Message;
                if (error is WebView2RuntimeNotFoundException)
                {
                    var getRuntime = new LinkLabel
                    {
                        Text = "获取 Microsoft Edge WebView2 Runtime",
                        Dock = DockStyle.Bottom,
                        Height = 48,
                        LinkColor = Color.LightSkyBlue,
                        TextAlign = ContentAlignment.MiddleCenter
                    };
                    getRuntime.Click += delegate { OpenExternal("https://developer.microsoft.com/microsoft-edge/webview2/"); };
                    Controls.Add(getRuntime);
                    getRuntime.BringToFront();
                }
            }
        }

        internal static string BridgeScript()
        {
            var names = typeof(DesktopBridge).GetMethods(BindingFlags.DeclaredOnly | BindingFlags.Public | BindingFlags.Instance)
                .Where(method => !method.IsSpecialName && method.Name != "Dispose")
                .Select(method => method.Name).Distinct().ToArray();
            string json = new JavaScriptSerializer().Serialize(names);
            return "(function(){'use strict';if(window!==window.top||location.origin!==" +
                new JavaScriptSerializer().Serialize(AppOrigin) + ")return;" +
                "const backend=chrome.webview.hostObjects.sync.ShiJingNative;" +
                "const exposed=Object.create(null);" +
                "for(const name of " + json + "){exposed[name]=(...args)=>backend[name](...args);}" +
                "if(typeof exposed.canReadCoursePdf==='function'){" +
                "exposed.pickCoursePdf=()=>{if(exposed.canReadCoursePdf())window.onDesktopPdfPicker();};}" +
                "Object.defineProperty(window,'Android',{value:Object.freeze(exposed)});" +
                "window.addEventListener('keydown',function(event){if(event.key==='F11'){" +
                "event.preventDefault();if(!event.repeat)chrome.webview.postMessage('fullscreen');}" +
                "else if(event.key==='Escape'&&!document.querySelector('dialog[open]')){" +
                "if(typeof window.handleAndroidBack==='function'&&window.handleAndroidBack()){" +
                "event.preventDefault();event.stopImmediatePropagation();return;}" +
                "chrome.webview.postMessage('leaveFullscreen');}},true);" +
                "})();";
        }

        private void OnNavigationCompleted(object sender, CoreWebView2NavigationCompletedEventArgs args)
        {
            if (!args.IsSuccess)
            {
                loading.Text = "时静界面加载失败，请重新打开时静。";
                loading.Visible = true;
                loading.BringToFront();
                return;
            }
            initialized = true;
            applicationVisible = false;
            loading.Visible = false;
            tray.Visible = true;
            UpdateVisibility();
            if (startWithClock && desktopClock.Checked) Hide();
            startWithClock = false;
        }

        private void KeepLocalPage(object sender, CoreWebView2NavigationStartingEventArgs args)
        {
            if (IsAppPage(args.Uri)) return;
            args.Cancel = true;
            if (args.IsUserInitiated) OpenExternal(args.Uri);
        }

        private void OnWebMessage(object sender, CoreWebView2WebMessageReceivedEventArgs args)
        {
            if (!IsAppPage(args.Source)) return;
            string command = args.WebMessageAsJson;
            if (command == "\"fullscreen\"") SetFullscreen(!fullscreen);
            if (command == "\"hideMain\"" && initialized && desktopClock.Checked) Hide();
            if (command == "\"leaveFullscreen\"" && fullscreen) SetFullscreen(false);
        }

        private static void OnPermissionRequested(object sender, CoreWebView2PermissionRequestedEventArgs args)
        {
            CoreWebView2PermissionKind kind = args.PermissionKind;
            if (IsAppOrigin(args.Uri) && (kind == CoreWebView2PermissionKind.Camera ||
                kind == CoreWebView2PermissionKind.Geolocation))
            {
                args.State = CoreWebView2PermissionState.Default;
                return;
            }
            args.State = CoreWebView2PermissionState.Deny;
        }

        private static bool IsAppOrigin(string value)
        {
            Uri parsed;
            return Uri.TryCreate(value, UriKind.Absolute, out parsed) && parsed.Scheme == Uri.UriSchemeHttps &&
                parsed.IsDefaultPort && parsed.UserInfo.Length == 0 &&
                String.Equals(parsed.Host, AppHost, StringComparison.OrdinalIgnoreCase);
        }

        private static bool IsAppPage(string value)
        {
            return IsAppOrigin(value) && new Uri(value, UriKind.Absolute).AbsolutePath == "/index.html";
        }

        private static void OpenExternal(string value)
        {
            Uri parsed;
            if (!Uri.TryCreate(value, UriKind.Absolute, out parsed) || parsed.Scheme != Uri.UriSchemeHttps ||
                parsed.UserInfo.Length != 0 || IsAppOrigin(value)) return;
            try { Process.Start(new ProcessStartInfo(parsed.AbsoluteUri) { UseShellExecute = true }); }
            catch (System.ComponentModel.Win32Exception) { }
        }

        private void CallWeb(string name, string args)
        {
            if (String.IsNullOrEmpty(name) || !JavascriptName.IsMatch(name) || IsDisposed || !IsHandleCreated) return;
            try
            {
                BeginInvoke(new Action(async delegate
                {
                    if (IsDisposed || willQuit || view.CoreWebView2 == null || !IsAppPage(view.CoreWebView2.Source)) return;
                    string script = "if(typeof window." + name + "==='function'){window." + name + "(" + args + ");}";
                    try { await view.CoreWebView2.ExecuteScriptAsync(script); }
                    catch (InvalidOperationException) { }
                }));
            }
            catch (InvalidOperationException) { }
        }

        private void UpdateVisibility()
        {
            if (!initialized || willQuit) return;
            bool visible = Visible && WindowState != FormWindowState.Minimized;
            if (visible == applicationVisible) return;
            applicationVisible = visible;
            CallWeb(visible ? "onAppResume" : "onAppPause", "");
            CallWeb("onDesktopVisibility", visible ? "true" : "false");
        }

        internal void ApplyAlwaysOnTop(bool enabled)
        {
            alwaysOnTop = enabled;
            TopMost = fullscreen || enabled;
        }

        internal void ApplyOrientation(string mode)
        {
            if (fullscreen || WindowState != FormWindowState.Normal ||
                (mode != "landscape" && mode != "portrait")) return;
            Size current = ClientSize;
            bool landscape = mode == "landscape";
            if ((landscape && current.Width >= current.Height) || (!landscape && current.Width < current.Height)) return;
            Rectangle area = Screen.FromControl(this).WorkingArea;
            int width = Math.Min(area.Width - 40, current.Height);
            int height = Math.Min(area.Height - 60, current.Width);
            if (!landscape && width >= height) width = height * 2 / 3;
            if (landscape && width <= height) height = width * 2 / 3;
            ClientSize = new Size(Math.Max(MinimumSize.Width, width), Math.Max(MinimumSize.Height, height));
            Location = new Point(
                Math.Max(area.Left, Math.Min(Left, area.Right - Size.Width)),
                Math.Max(area.Top, Math.Min(Top, area.Bottom - Size.Height)));
        }

        private void RestoreWindow()
        {
            Show();
            if (WindowState == FormWindowState.Minimized) WindowState = FormWindowState.Normal;
            Activate();
        }

        internal void ShowPerformancePage()
        {
            RestoreWindow();
            CallWeb("openPerformancePanel", "");
        }

        internal void ClockEnabled(bool enabled, bool solo, bool pinned)
        {
            desktopClock.Checked = enabled;
            clockMode.Visible = enabled;
            clockMode.Text = pinned ? "时钟跟随桌面" : "置顶并操作时钟";
            if (!enabled || !solo) return;
            if (initialized) Hide();
            else startWithClock = true;
        }

        internal void OpenClockTarget(string target)
        {
            RestoreWindow();
            CallWeb("openDesktopTarget", new JavaScriptSerializer().Serialize(target));
        }

        private void SetFullscreen(bool enabled)
        {
            if (enabled == fullscreen) return;
            fullscreen = enabled;
            if (enabled)
            {
                previousState = WindowState;
                previousBounds = RestoreBounds;
                Screen screen = Screen.FromControl(this);
                WindowState = FormWindowState.Normal;
                FormBorderStyle = FormBorderStyle.None;
                Bounds = screen.Bounds;
                TopMost = true;
            }
            else
            {
                FormBorderStyle = FormBorderStyle.Sizable;
                TopMost = alwaysOnTop;
                Bounds = previousBounds;
                WindowState = previousState;
            }
        }

        internal void Quit()
        {
            willQuit = true;
            Close();
        }

        protected override void OnFormClosing(FormClosingEventArgs args)
        {
            if (initialized && !willQuit && args.CloseReason == CloseReason.UserClosing)
            {
                args.Cancel = true;
                Hide();
                return;
            }
            base.OnFormClosing(args);
        }

        protected override void OnFormClosed(FormClosedEventArgs args)
        {
            tray.Visible = false;
            tray.Dispose();
            trayMenu.Dispose();
            bridge.Dispose();
            base.OnFormClosed(args);
        }
    }
}
