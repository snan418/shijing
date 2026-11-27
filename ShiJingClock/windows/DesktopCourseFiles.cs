using System;
using System.Collections.Generic;
using System.Drawing;
using System.IO;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace ShiJingClock.Windows
{
    internal sealed class DesktopCourseFiles
    {
        private const int BackupLimit = 2 * 1024 * 1024;
        private static readonly UTF8Encoding Utf8 = new UTF8Encoding(false, true);
        private readonly Form owner;
        private readonly Action<string, string> callWeb;
        private readonly string webAssets;
        private readonly JavaScriptSerializer json = new JavaScriptSerializer { MaxJsonLength = 4 * BackupLimit };
        private SchoolBrowser school;

        internal DesktopCourseFiles(Form owner, Action<string, string> callWeb)
            : this(owner, callWeb, Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "www")) { }

        internal DesktopCourseFiles(Form owner, Action<string, string> callWeb, string webAssets)
        {
            this.owner = owner;
            this.callWeb = callWeb;
            this.webAssets = webAssets;
        }

        internal void OpenSchoolImport()
        {
            ShowOnUi(() =>
            {
                if (school != null && !school.IsDisposed) { school.Activate(); return; }
                string script;
                try { script = File.ReadAllText(Path.Combine(webAssets, "school-extract.js"), Utf8); }
                catch (IOException) { BackupStatus("缺少教务课表导入文件，请重新解压 Windows 版。"); return; }
                catch (UnauthorizedAccessException) { BackupStatus("无法读取教务课表导入文件。"); return; }
                catch (DecoderFallbackException) { BackupStatus("课表导入组件文件已损坏。"); return; }
                string profile = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                    "ShiJingClock", "SchoolBrowser");
                school = new SchoolBrowser(profile, script, raw => callWeb("onSchoolCourseRows", json.Serialize(raw)));
                school.FormClosed += (sender, args) => school = null;
                school.Show(owner);
            });
        }

        internal void PickCourseBackup()
        {
            ShowOnUi(() =>
            {
                using (var dialog = new OpenFileDialog
                {
                    Title = "选择课表备份或 CSV",
                    Filter = "课表备份和 CSV|*.json;*.csv;*.txt|JSON 备份|*.json|CSV 表格|*.csv",
                    RestoreDirectory = true
                })
                {
                    if (dialog.ShowDialog(owner) != DialogResult.OK) return;
                    try
                    {
                        string data;
                        using (var stream = new FileStream(dialog.FileName, FileMode.Open, FileAccess.Read, FileShare.Read))
                        {
                            if (stream.Length > BackupLimit) { BackupStatus("备份超过 2 MB，无法导入"); return; }
                            byte[] bytes = new byte[(int)stream.Length];
                            int offset = 0;
                            while (offset < bytes.Length)
                            {
                                int length = stream.Read(bytes, offset, bytes.Length - offset);
                                if (length == 0) throw new IOException("Backup changed while open");
                                offset += length;
                            }
                            data = Utf8.GetString(bytes).TrimStart('\uFEFF');
                        }
                        callWeb("onCourseBackup", json.Serialize(data) + ",null");
                    }
                    catch (DecoderFallbackException) { BackupStatus("请将备份或 CSV 保存为 UTF-8 编码再导入"); }
                    catch (IOException) { BackupStatus("无法读取课表备份"); }
                    catch (UnauthorizedAccessException) { BackupStatus("没有权限读取课表备份"); }
                }
            });
        }

        internal void ExportCourseBackup(string data)
        {
            if (string.IsNullOrEmpty(data) || data.Length > BackupLimit || Utf8.GetByteCount(data) > BackupLimit)
            {
                ShowOnUi(() => BackupStatus("课表备份为空或超过 2 MB"));
                return;
            }
            ShowOnUi(() =>
            {
                using (var dialog = new SaveFileDialog
                {
                    Title = "保存课表备份",
                    Filter = "时静课表 JSON|*.json",
                    DefaultExt = "json",
                    FileName = "ShiJingClock-课表.json",
                    AddExtension = true,
                    RestoreDirectory = true
                })
                {
                    if (dialog.ShowDialog(owner) != DialogResult.OK) return;
                    try
                    {
                        SaveAtomically(dialog.FileName, data);
                        BackupStatus("课表备份已导出");
                    }
                    catch (IOException) { BackupStatus("无法写入备份，请选择其他位置"); }
                    catch (UnauthorizedAccessException) { BackupStatus("没有权限写入备份，请选择其他位置"); }
                }
            });
        }

        private static void SaveAtomically(string target, string data)
        {
            string temporary = Path.Combine(Path.GetDirectoryName(target), ".shijing-" + Guid.NewGuid().ToString("N") + ".tmp");
            try
            {
                File.WriteAllText(temporary, data, Utf8);
                if (File.Exists(target)) File.Replace(temporary, target, null);
                else File.Move(temporary, target);
            }
            finally
            {
                try { File.Delete(temporary); }
                catch (IOException) { }
                catch (UnauthorizedAccessException) { }
            }
        }

        private void BackupStatus(string message) { callWeb("onCourseBackup", "null," + json.Serialize(message)); }

        private void ShowOnUi(Action action)
        {
            if (owner.IsDisposed || !owner.IsHandleCreated) return;
            try { owner.BeginInvoke(new Action(() => { if (!owner.IsDisposed) action(); })); }
            catch (InvalidOperationException) { }
        }

        private sealed class SchoolBrowser : Form
        {
            private const string Campus = "jwgl.njtech.edu.cn";
            private const string CampusSignIn = "https://jwgl.njtech.edu.cn/sso/ktiotlogin";
            private readonly string profile;
            private readonly string extractor;
            private readonly Action<string> import;
            private readonly List<WebView2> pages = new List<WebView2>();
            private readonly Panel pageHost;
            private readonly TextBox address;
            private readonly Label status;
            private readonly Button open;
            private readonly Button read;
            private readonly Button back;
            private readonly Button campusSignIn;
            private readonly Button closePopup;
            private CoreWebView2Environment environment;

            internal SchoolBrowser(string profile, string extractor, Action<string> import)
            {
                this.profile = profile;
                this.extractor = extractor;
                this.import = import;
                Text = "时静 · 教务网站导入";
                ClientSize = new Size(1100, 720);
                MinimumSize = new Size(630, 420);
                StartPosition = FormStartPosition.CenterParent;
                Font = new Font("Microsoft YaHei UI", 10f);
                address = new TextBox { Dock = DockStyle.Fill, AccessibleName = "学校教务网址（HTTPS）" };
                address.KeyDown += (sender, args) =>
                {
                    if (args.KeyCode == Keys.Enter) { args.SuppressKeyPress = true; Navigate(); }
                };
                back = Button("后退", GoBack);
                open = Button("打开", Navigate);
                read = Button("读取课表", async () => await ReadCourses());
                campusSignIn = Button("南工统一认证", OpenCampusSignIn);
                closePopup = Button("返回登录前页面", ClosePopup);
                closePopup.Visible = false;

                var toolbar = new TableLayoutPanel { Dock = DockStyle.Fill, ColumnCount = 6, AutoSize = true, Padding = new Padding(6) };
                toolbar.ColumnStyles.Add(new ColumnStyle(SizeType.AutoSize));
                toolbar.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100));
                for (int i = 0; i < 4; i++) toolbar.ColumnStyles.Add(new ColumnStyle(SizeType.AutoSize));
                toolbar.Controls.Add(back, 0, 0);
                toolbar.Controls.Add(address, 1, 0);
                toolbar.Controls.Add(open, 2, 0);
                toolbar.Controls.Add(read, 3, 0);
                toolbar.Controls.Add(campusSignIn, 4, 0);
                toolbar.Controls.Add(closePopup, 5, 0);
                status = new Label { Dock = DockStyle.Fill, AutoSize = true, Padding = new Padding(8, 3, 8, 6),
                    Text = "请输入学校的 HTTPS 教务网址。登录后请打开个人课表并选择学期。" };
                pageHost = new Panel { Dock = DockStyle.Fill, BackColor = Color.White };
                var layout = new TableLayoutPanel { Dock = DockStyle.Fill, RowCount = 3, ColumnCount = 1 };
                layout.RowStyles.Add(new RowStyle(SizeType.AutoSize));
                layout.RowStyles.Add(new RowStyle(SizeType.AutoSize));
                layout.RowStyles.Add(new RowStyle(SizeType.Percent, 100));
                layout.Controls.Add(toolbar, 0, 0);
                layout.Controls.Add(status, 0, 1);
                layout.Controls.Add(pageHost, 0, 2);
                Controls.Add(layout);
                open.Enabled = read.Enabled = back.Enabled = campusSignIn.Enabled = false;
                Shown += async (sender, args) => await Initialize();
            }

            private static Button Button(string label, Action click)
            {
                var button = new Button { Text = label, AutoSize = true };
                button.Click += (sender, args) => click();
                return button;
            }

            private WebView2 Current { get { return pages.Count == 0 ? null : pages[pages.Count - 1]; } }

            private async Task Initialize()
            {
                try
                {
                    environment = await CoreWebView2Environment.CreateAsync(null, profile);
                    if (IsDisposed) return;
                    await PushPage();
                    if (IsDisposed) return;
                    open.Enabled = read.Enabled = back.Enabled = campusSignIn.Enabled = true;
                    address.Focus();
                }
                catch (Exception)
                {
                    if (!IsDisposed) status.Text = "无法启动教务浏览器，请检查 Microsoft Edge WebView2 运行时。";
                }
            }

            private async Task<WebView2> PushPage()
            {
                var page = new WebView2 { Dock = DockStyle.Fill };
                pages.Add(page);
                pageHost.Controls.Add(page);
                page.BringToFront();
                try
                {
                    await page.EnsureCoreWebView2Async(environment);
                    if (IsDisposed || page.IsDisposed) return null;
                    CoreWebView2 browser = page.CoreWebView2;
                    browser.Settings.AreHostObjectsAllowed = false;
                    browser.Settings.IsWebMessageEnabled = false;
                    browser.Settings.IsGeneralAutofillEnabled = false;
                    browser.Settings.IsPasswordAutosaveEnabled = false;
                    browser.NavigationStarting += (sender, args) =>
                    {
                        Uri uri;
                        if (Allowed(args.Uri, out uri)) return;
                        args.Cancel = true;
                        string upgraded = CampusHttpsAddress(args.Uri);
                        if (upgraded != null)
                        {
                            BeginInvoke(new Action(() =>
                            {
                                if (!IsDisposed && !page.IsDisposed) browser.Navigate(upgraded);
                            }));
                        }
                        else if (page == Current) status.Text = "教务浏览器只允许 HTTPS 页面。";
                    };
                    browser.FrameNavigationStarting += (sender, args) =>
                    {
                        Uri frame;
                        if (!Allowed(args.Uri, out frame)) args.Cancel = true;
                    };
                    browser.LaunchingExternalUriScheme += (sender, args) => args.Cancel = true;
                    browser.SourceChanged += (sender, args) =>
                    {
                        if (page == Current) UpdateAddress();
                    };
                    browser.NewWindowRequested += async (sender, args) =>
                    {
                        args.Handled = true;
                        Uri target;
                        if (page != Current || pages.Count >= 4 ||
                            (!Allowed(args.Uri, out target) && CampusHttpsAddress(args.Uri) == null)) return;
                        var deferral = args.GetDeferral();
                        try
                        {
                            WebView2 popup = await PushPage();
                            if (popup != null)
                            {
                                args.NewWindow = popup.CoreWebView2;
                                status.Text = "请在新窗口完成登录，或返回上一页读取课表。";
                            }
                        }
                        catch (Exception)
                        {
                            if (!IsDisposed) status.Text = "无法打开认证窗口，请在教务网页选择其他登录方式。";
                        }
                        finally { deferral.Complete(); }
                    };
                    browser.WindowCloseRequested += (sender, args) =>
                    {
                        if (page == Current && pages.Count > 1) ClosePopup();
                    };
                    closePopup.Visible = pages.Count > 1;
                    return page;
                }
                catch
                {
                    pages.Remove(page);
                    page.Dispose();
                    throw;
                }
            }

            private static bool Allowed(string text, out Uri uri)
            {
                uri = null;
                return string.IsNullOrEmpty(text) || text == "about:blank" || Https(text, out uri);
            }

            private static bool Https(string text, out Uri uri)
            {
                return Uri.TryCreate(text, UriKind.Absolute, out uri) && uri.Scheme == Uri.UriSchemeHttps &&
                    uri.Host.Length != 0 && uri.UserInfo.Length == 0;
            }

            private static bool CampusHost(string host)
            {
                return host == Campus || host == "jwc.njtech.edu.cn" || IsCampusIdentityHost(host);
            }

            private static bool IsCampusIdentityHost(string host)
            {
                return host == "u.njtech.edu.cn" || host == "i.njtech.edu.cn";
            }

            private static string CampusHttpsAddress(string text)
            {
                Uri uri;
                if (!Uri.TryCreate(text, UriKind.Absolute, out uri) || uri.Scheme != Uri.UriSchemeHttp ||
                    !CampusHost(uri.Host) || uri.Port != 80 || uri.UserInfo.Length != 0) return null;
                // OAuth's registered redirect_uri remains the school's original URL. Only upgrade navigation.
                return "https://" + uri.Host + uri.PathAndQuery + uri.Fragment;
            }

            private void UpdateAddress()
            {
                Uri current;
                if (Current == null || Current.CoreWebView2 == null || !Https(Current.CoreWebView2.Source, out current)) return;
                // Login callback query parameters need not be shown in the address bar.
                address.Text = CampusHost(current.Host) && Regex.IsMatch(current.Query, @"[?&]code=")
                    ? current.GetLeftPart(UriPartial.Path) : current.AbsoluteUri;
                if (IsCampusIdentityHost(current.Host)) status.Text = "请在南京工业大学统一身份认证页面完成登录。";
                else if (current.Host == Campus) status.Text = "登录后打开个人课表，选择学期，再点击「读取课表」。";
            }

            private void Navigate()
            {
                if (Current == null || Current.CoreWebView2 == null) return;
                string text = address.Text.Trim();
                if (!text.Contains("://")) text = "https://" + text;
                Uri uri;
                if (!Https(CampusHttpsAddress(text) ?? text, out uri)) { status.Text = "请输入学校提供的 HTTPS 教务网址。"; return; }
                status.Text = "登录后打开个人课表，选择学期，再点击「读取课表」。";
                Current.CoreWebView2.Navigate(uri.AbsoluteUri);
            }

            private void OpenCampusSignIn()
            {
                if (Current == null || Current.CoreWebView2 == null) return;
                status.Text = "正在打开南京工业大学统一身份认证。";
                Current.CoreWebView2.Navigate(CampusSignIn);
            }

            private void GoBack()
            {
                if (Current != null && Current.CanGoBack) Current.GoBack();
                else ClosePopup();
            }

            private void ClosePopup()
            {
                if (pages.Count < 2) return;
                WebView2 popup = Current;
                pages.RemoveAt(pages.Count - 1);
                pageHost.Controls.Remove(popup);
                popup.Dispose();
                Current.BringToFront();
                closePopup.Visible = pages.Count > 1;
                UpdateAddress();
                status.Text = "已返回教务页面。";
            }

            private async Task ReadCourses()
            {
                WebView2 page = Current;
                Uri uri;
                if (page == null || page.CoreWebView2 == null || !Https(page.CoreWebView2.Source, out uri))
                { status.Text = "请打开个人课表的 HTTPS 页面。"; return; }
                read.Enabled = false;
                try
                {
                    string raw = await page.CoreWebView2.ExecuteScriptAsync(extractor);
                    if (IsDisposed || page != Current) return;
                    if (raw == null || raw.Length > 500000)
                    { status.Text = "课表数据无法读取或过大。"; return; }
                    var rows = new JavaScriptSerializer().Deserialize<object[]>(raw);
                    if (rows == null || rows.Length == 0)
                    { status.Text = "没有读到课程。请确认已打开个人课表并选好学期。"; return; }
                    import(raw);
                    Close();
                }
                catch (Exception)
                {
                    if (!IsDisposed) status.Text = "未能读取课表。也可以导入学校导出的 CSV。";
                }
                finally { if (!IsDisposed) read.Enabled = true; }
            }
        }
    }
}
