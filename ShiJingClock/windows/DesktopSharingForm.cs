using System;
using System.Drawing;
using System.Linq;
using System.Net.NetworkInformation;
using System.Runtime.InteropServices;
using System.Threading.Tasks;
using System.Windows.Forms;

namespace ShiJingClock.Windows
{
    internal sealed class DesktopSharingForm : Form
    {
        private static readonly Color Background = Color.FromArgb(15, 23, 37);
        private static readonly Color Card = Color.FromArgb(25, 37, 57);
        private static readonly Color Input = Color.FromArgb(12, 20, 33);
        private static readonly Color TextColor = Color.FromArgb(236, 242, 251);
        private static readonly Color Muted = Color.FromArgb(177, 197, 218);
        private static readonly Color Accent = Color.FromArgb(156, 224, 203);
        private readonly PcHost host;
        private readonly Timer timer = new Timer { Interval = 1000 };
        private readonly TextBox adbPath = Field();
        private readonly TextBox usbCode = Field();
        private readonly TextBox wifiProfile = Field();
        private readonly ComboBox wifiAddress = new ComboBox { Dock = DockStyle.Fill, DropDownStyle = ComboBoxStyle.DropDownList };
        private readonly Button usbButton = ActionButton("启用 USB", true);
        private readonly Button wifiButton = ActionButton("启用 Wi-Fi", true);
        private readonly Button copy = ActionButton("复制配对信息");
        private readonly Button refresh = ActionButton("刷新地址");
        private readonly Button browse = ActionButton("浏览…");
        private readonly Button downloadAdb = ActionButton("下载 ADB");
        private readonly CheckBox reveal = new CheckBox { AutoSize = true, Text = "显示配对信息" };
        private readonly Label usbStatus = Detail("");
        private readonly Label wifiStatus = Detail("");
        private readonly Label usbFeedback = Detail("");
        private readonly Label wifiFeedback = Detail("");
        private readonly Panel scroller;
        private readonly TableLayoutPanel usbSection, wifiSection;
        private bool usbBusy, wifiBusy, usbActive, wifiActive;

        internal DesktopSharingForm(PcHost host)
        {
            this.host = host;
            Text = "时静 · 电脑性能共享";
            Font = new Font("Microsoft YaHei UI", 10f);
            BackColor = Background;
            ForeColor = TextColor;
            ClientSize = new Size(690, 590);
            MinimumSize = new Size(520, 460);
            AutoScaleMode = AutoScaleMode.Font;
            StartPosition = FormStartPosition.CenterParent;
            usbCode.UseSystemPasswordChar = true;
            usbCode.MaxLength = 32;
            wifiProfile.UseSystemPasswordChar = true;
            wifiProfile.ReadOnly = true;
            wifiAddress.BackColor = Input;
            wifiAddress.ForeColor = TextColor;
            wifiAddress.FlatStyle = FlatStyle.Flat;
            reveal.ForeColor = Muted;
            usbStatus.ForeColor = wifiStatus.ForeColor = Accent;

            scroller = new Panel { Dock = DockStyle.Fill, AutoScroll = true, Padding = new Padding(18) };
            var body = Column();
            scroller.Controls.Add(body);
            Controls.Add(scroller);
            Row(body, Heading("手机连接", 18));
            Row(body, Detail("开启共享后，手机可以读取此电脑的 CPU、内存、显卡、磁盘和网络指标。关掉此窗口可继续共享。"));

            var usb = usbSection = Section("USB 有线");
            Row(usb, Detail("用数据线连接手机并授权 USB 调试。打开手机「设置 → 性能检测」，复制手机 USB 配对码。"));
            Row(usb, Detail("ADB 路径（可选，留空自动查找）"));
            Row(usb, FieldWithButton(adbPath, browse));
            Row(usb, downloadAdb);
            usbCode.AccessibleName = "手机 USB 配对码";
            Row(usb, Detail("手机 USB 配对码"));
            Row(usb, FieldWithButton(usbCode, usbButton));
            Row(usb, usbStatus);
            Row(usb, usbFeedback);
            Row(body, usb);

            var wifi = wifiSection = Section("Wi-Fi 无线");
            Row(wifi, Detail("手机和电脑连接同一局域网。选择电脑的 IPv4 地址，启用后将配对信息粘贴到手机。"));
            wifiAddress.AccessibleName = "电脑的局域网 IPv4 地址";
            Row(wifi, FieldWithButton(wifiAddress, refresh));
            Row(wifi, wifiButton);
            wifiProfile.AccessibleName = "Wi-Fi 配对信息";
            Row(wifi, FieldWithButton(wifiProfile, copy));
            Row(wifi, reveal);
            Row(wifi, wifiStatus);
            Row(wifi, wifiFeedback);
            Row(body, wifi);

            browse.Click += BrowseAdb;
            downloadAdb.Click += DownloadAdb;
            usbButton.Click += ToggleUsb;
            wifiButton.Click += ToggleWifi;
            refresh.Click += (sender, args) => LoadAddresses();
            copy.Click += CopyProfile;
            reveal.CheckedChanged += (sender, args) => wifiProfile.UseSystemPasswordChar = !reveal.Checked;
            wifiAddress.SelectedIndexChanged += (sender, args) => RenderControls();
            timer.Tick += (sender, args) => RenderStatus();
            RenderControls();
        }

        internal void FocusConnection(bool wifi)
        {
            if (!Visible) return;
            BeginInvoke(new Action(() =>
            {
                if (IsDisposed || !Visible) return;
                var input = wifi ? (Control)wifiAddress : usbCode;
                var button = wifi ? wifiButton : usbButton;
                if (input.CanFocus) input.Focus();
                else if (button.CanFocus) button.Focus();
                scroller.ScrollControlIntoView(wifi ? wifiSection : usbSection);
            }));
        }

        protected override void OnVisibleChanged(EventArgs args)
        {
            base.OnVisibleChanged(args);
            timer.Enabled = Visible;
            if (Visible && !wifiActive && !wifiBusy) LoadAddresses();
            if (!Visible) reveal.Checked = false;
            RenderStatus();
        }

        protected override void OnFormClosing(FormClosingEventArgs args)
        {
            if (args.CloseReason == CloseReason.UserClosing)
            {
                args.Cancel = true;
                Hide();
                return;
            }
            base.OnFormClosing(args);
        }

        protected override void Dispose(bool disposing)
        {
            if (disposing) timer.Dispose();
            base.Dispose(disposing);
        }

        private void BrowseAdb(object sender, EventArgs args)
        {
            using (var dialog = new OpenFileDialog { Title = "选择 ADB", Filter = "ADB (adb.exe)|adb.exe", CheckFileExists = true })
            {
                if (dialog.ShowDialog(this) == DialogResult.OK) adbPath.Text = dialog.FileName;
            }
        }

        private async void ToggleUsb(object sender, EventArgs args)
        {
            if (usbBusy) return;
            bool enable = !usbActive;
            string code = usbCode.Text.Trim(), path = adbPath.Text.Trim();
            usbBusy = true;
            usbFeedback.Text = "";
            RenderControls();
            try
            {
                await Task.Run(() =>
                {
                    if (enable) host.StartUsb(code, path);
                    else host.StopUsb();
                });
                usbActive = enable;
                usbCode.Clear();
            }
            catch (Exception error) { usbFeedback.Text = error.Message; }
            finally
            {
                usbBusy = false;
                if (!IsDisposed) { RenderControls(); RenderStatus(); }
            }
        }

        private async void DownloadAdb(object sender, EventArgs args)
        {
            if (usbBusy || usbActive) return;
            if (MessageBox.Show(this, "将从 Google 官方下载 Android Platform-Tools，并将 ADB 安装到时静的本机数据目录。继续吗？",
                "下载 ADB", MessageBoxButtons.OKCancel, MessageBoxIcon.Information) != DialogResult.OK) return;
            usbBusy = true;
            usbFeedback.Text = "正在下载并校验 ADB…";
            RenderControls();
            try
            {
                string path = await Task.Run(() => AdbTools.Install());
                if (IsDisposed) return;
                adbPath.Text = path;
                usbFeedback.Text = "ADB 已就绪，可点击「启用 USB」。";
            }
            catch (Exception)
            {
                if (!IsDisposed) usbFeedback.Text = "未能下载或安装 ADB。可稍后重试，或浏览选择官方 Platform-Tools 中的 adb.exe。";
            }
            finally
            {
                usbBusy = false;
                if (!IsDisposed) { RenderControls(); RenderStatus(); }
            }
        }

        private async void ToggleWifi(object sender, EventArgs args)
        {
            if (wifiBusy) return;
            bool enable = !wifiActive;
            string address = wifiAddress.SelectedItem as string;
            if (enable && address == null) return;
            wifiBusy = true;
            wifiFeedback.Text = "";
            RenderControls();
            try
            {
                string profile = await Task.Run(() =>
                {
                    if (enable) return host.StartWifi(address);
                    host.StopWifi();
                    return "";
                });
                wifiActive = enable;
                wifiProfile.Text = profile;
                reveal.Checked = false;
            }
            catch (Exception error) { wifiFeedback.Text = error.Message; }
            finally
            {
                wifiBusy = false;
                if (!IsDisposed) { RenderControls(); RenderStatus(); }
            }
        }

        private void LoadAddresses()
        {
            if (wifiActive || wifiBusy) return;
            string selected = wifiAddress.SelectedItem as string;
            try
            {
                string[] addresses = PcHost.PrivateAddresses();
                wifiAddress.Items.Clear();
                wifiAddress.Items.AddRange(addresses);
                if (addresses.Length > 0)
                {
                    wifiAddress.SelectedItem = addresses.Contains(selected) ? selected : addresses[0];
                    wifiFeedback.Text = "";
                }
                else wifiFeedback.Text = "没有可用的局域网 IPv4 地址。连接网络后点刷新。";
            }
            catch (NetworkInformationException) { wifiFeedback.Text = "无法读取电脑网络接口。"; }
            RenderControls();
        }

        private void CopyProfile(object sender, EventArgs args)
        {
            if (!wifiActive || wifiProfile.TextLength == 0) return;
            try
            {
                Clipboard.SetText(wifiProfile.Text);
                wifiFeedback.Text = "配对信息已复制。";
            }
            catch (ExternalException) { wifiFeedback.Text = "无法打开剪贴板。可显示配对信息后手动复制。"; }
        }

        private void RenderControls()
        {
            usbButton.Enabled = !usbBusy;
            usbCode.Enabled = adbPath.Enabled = browse.Enabled = downloadAdb.Enabled = !usbBusy && !usbActive;
            usbButton.Text = usbBusy ? "正在处理…" : usbActive ? "停止 USB" : "启用 USB";
            wifiButton.Enabled = !wifiBusy && (wifiActive || wifiAddress.SelectedIndex >= 0);
            wifiAddress.Enabled = refresh.Enabled = !wifiBusy && !wifiActive;
            wifiButton.Text = wifiBusy ? "正在处理…" : wifiActive ? "停止 Wi-Fi" : "启用 Wi-Fi";
            reveal.Enabled = copy.Enabled = !wifiBusy && wifiActive && wifiProfile.TextLength > 0;
        }

        private void RenderStatus()
        {
            if (!Visible || usbBusy || wifiBusy) return;
            usbStatus.Text = host.UsbStatus;
            wifiStatus.Text = host.WifiStatus;
        }

        private static TableLayoutPanel Column()
        {
            var layout = new TableLayoutPanel
            {
                AutoSize = true, AutoSizeMode = AutoSizeMode.GrowAndShrink,
                Dock = DockStyle.Top, ColumnCount = 1, Margin = new Padding(0, 0, 0, 12)
            };
            layout.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100f));
            return layout;
        }

        private static TableLayoutPanel Section(string title)
        {
            var section = Column();
            section.BackColor = Card;
            section.Padding = new Padding(14, 12, 14, 10);
            Row(section, Heading(title, 12));
            return section;
        }

        private static void Row(TableLayoutPanel table, Control control)
        {
            int index = table.RowCount++;
            table.RowStyles.Add(new RowStyle(SizeType.AutoSize));
            table.Controls.Add(control, 0, index);
        }

        private static TableLayoutPanel FieldWithButton(Control field, Button button)
        {
            var row = new TableLayoutPanel
            {
                AutoSize = true, Dock = DockStyle.Top, ColumnCount = 2, Margin = new Padding(0, 0, 0, 6)
            };
            row.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100f));
            row.ColumnStyles.Add(new ColumnStyle(SizeType.AutoSize));
            row.Controls.Add(field, 0, 0);
            row.Controls.Add(button, 1, 0);
            return row;
        }

        private static Label Heading(string title, float size)
        {
            var label = Detail(title);
            label.Font = new Font("Microsoft YaHei UI", size, FontStyle.Bold);
            label.ForeColor = TextColor;
            return label;
        }

        private static Label Detail(string content)
        {
            return new Label { Text = content, AutoSize = true, ForeColor = Muted, Margin = new Padding(0, 0, 0, 7) };
        }

        private static TextBox Field()
        {
            return new TextBox { Dock = DockStyle.Fill, BackColor = Input, ForeColor = TextColor, Margin = new Padding(0, 4, 8, 0) };
        }

        private static Button ActionButton(string title, bool primary = false)
        {
            var button = new Button
            {
                AutoSize = true, AutoSizeMode = AutoSizeMode.GrowAndShrink, Text = title,
                FlatStyle = FlatStyle.Flat, BackColor = primary ? Accent : Input,
                ForeColor = primary ? Input : TextColor, Padding = new Padding(10, 3, 10, 3),
                Margin = new Padding(0, 0, 0, 4)
            };
            button.FlatAppearance.BorderSize = primary ? 0 : 1;
            return button;
        }
    }
}
