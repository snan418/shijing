using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;

namespace ShiJingClock.Windows
{
    [ComVisible(true)]
    [ClassInterface(ClassInterfaceType.AutoDual)]
    public sealed class DesktopBridge : IDisposable
    {
        internal const string Version = "1.8.6";
        private readonly WebShellForm owner;
        private readonly Action<string, string> callWeb;
        private readonly DesktopAi ai;
        private readonly DesktopCourseFiles courses;
        private readonly DesktopReminders reminders;
        private readonly DesktopCourseWidget widget;
        private readonly PerformanceOverlay performanceOverlay;
        private readonly string legacySettings;
        private readonly PcHost host = new PcHost();
        private readonly Timer monitor = new Timer { Interval = 1200 };
        private readonly Timer dimmer = new Timer { Interval = 2000 };
        private DesktopSharingForm sharing;
        private bool showMetrics, readingMetrics, disposed, automaticBrightness;
        private int manualBrightness = 100;
        private int monitorGeneration;
        private object lightSensor;
        private MethodInfo readLight;
        private PropertyInfo illuminance;
        private bool checkedForLightSensor;

        internal DesktopBridge(WebShellForm owner, Action<string, string> callWeb, string assets = null,
            string storageFolder = null)
        {
            this.owner = owner;
            this.callWeb = callWeb;
            string folder = storageFolder ?? Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                "ShiJingClock");
            ai = new DesktopAi(folder);
            courses = assets == null ? new DesktopCourseFiles(owner, callWeb) : new DesktopCourseFiles(owner, callWeb, assets);
            reminders = new DesktopReminders(owner, callWeb, Path.Combine(folder, "reminders.json"));
            widget = new DesktopCourseWidget(owner, folder, () => callWeb("openCoursePanel", ""));
            performanceOverlay = new PerformanceOverlay(owner, folder, owner.ShowPerformancePage, () =>
            {
                RefreshMonitor();
                callWeb("onPerformanceOverlayClosed", "");
            });
            legacySettings = Path.Combine(folder, "windows-settings.ini");
            monitor.Tick += delegate { PollMetrics(); };
            dimmer.Tick += delegate { ApplyBrightness(); };
        }

        private static string Json(object value)
        {
            return new JavaScriptSerializer { MaxJsonLength = 16 * 1024 * 1024 }.Serialize(value);
        }

        private void OnUi(Action operation)
        {
            if (owner.IsDisposed || !owner.IsHandleCreated) return;
            try
            {
                owner.BeginInvoke(new Action(() => { if (!disposed && !owner.IsDisposed) operation(); }));
            }
            catch (InvalidOperationException) { }
        }

        public string runtimeVersion() { return Version; }
        public string getVersion() { return Version; }
        public bool isWindows() { return true; }
        public string desktopLegacyPreferences()
        {
            var settings = new Dictionary<string, bool>();
            try
            {
                if (File.Exists(legacySettings) && new FileInfo(legacySettings).Length <= 2048)
                    foreach (string line in File.ReadLines(legacySettings))
                    {
                        if (line == "seconds=on" || line == "seconds=off") settings["showSeconds"] = line == "seconds=on";
                        if (line == "time=12" || line == "time=24") settings["use24h"] = line == "time=24";
                        if (line == "top=on" || line == "top=off") settings["alwaysOnTop"] = line == "top=on";
                        if (line == "performance=on" || line == "performance=off")
                            settings["pcMonitoring"] = line == "performance=on";
                    }
            }
            catch (IOException) { }
            catch (UnauthorizedAccessException) { }
            return settings.Count == 0 ? "" : Json(settings);
        }
        public bool desktopAlwaysOnTop() { return owner.TopMost; }
        public void setAlwaysOnTop(bool enabled) { OnUi(() => owner.ApplyAlwaysOnTop(enabled)); }
        public void exitApp() { OnUi(owner.Quit); }

        public void setScreenOrientation(string mode)
        {
            OnUi(() => owner.ApplyOrientation(mode));
        }

        [DllImport("kernel32.dll")]
        private static extern uint SetThreadExecutionState(uint flags);

        public void keepAwake(bool enabled) { OnUi(() => SetThreadExecutionState(enabled ? 0x80000002U : 0x80000000U)); }

        public void setBrightness(int value, bool automatic)
        {
            OnUi(() =>
            {
                manualBrightness = Math.Max(10, Math.Min(value, 100));
                automaticBrightness = automatic;
                if (automatic && !checkedForLightSensor)
                {
                    checkedForLightSensor = true;
                    try
                    {
                        Type sensorType = Type.GetType("Windows.Devices.Sensors.LightSensor, Windows, ContentType=WindowsRuntime", false);
                        if (sensorType != null)
                        {
                            readLight = sensorType.GetMethod("GetCurrentReading");
                            if (readLight != null)
                            {
                                illuminance = readLight.ReturnType.GetProperty("IlluminanceInLux");
                                if (illuminance != null) lightSensor = sensorType.GetMethod("GetDefault").Invoke(null, null);
                            }
                        }
                    }
                    catch (TargetInvocationException) { }
                    catch (COMException) { }
                }
                dimmer.Enabled = automatic && lightSensor != null;
                ApplyBrightness();
            });
        }

        private void ApplyBrightness()
        {
            int level = manualBrightness;
            if (automaticBrightness && lightSensor != null)
            {
                try
                {
                    object reading = readLight.Invoke(lightSensor, null);
                    if (reading != null)
                    {
                        float lux = Convert.ToSingle(illuminance.GetValue(reading));
                        if (!Single.IsNaN(lux) && lux >= 0)
                            level = (int)Math.Round(100 * Math.Min(1, 0.10 + 0.9 * Math.Log10(1 + lux) / 3.4));
                    }
                }
                catch (TargetInvocationException) { }
            }
            callWeb("onDesktopBrightness", Json(level));
        }

        public void setPcMonitoring(bool enabled)
        {
            OnUi(() =>
            {
                if (showMetrics == enabled) return;
                showMetrics = enabled;
                RefreshMonitor();
            });
        }

        public void setPerformanceOverlay(bool enabled)
        {
            OnUi(() =>
            {
                if (performanceOverlay.Enabled == enabled) return;
                performanceOverlay.Enabled = enabled;
                RefreshMonitor();
            });
        }

        public void setPerformanceOverlayMetrics(string csv) { OnUi(() => performanceOverlay.SetMetrics(csv)); }

        public void setForegroundFrameTracking(bool enabled) { OnUi(() => host.SetForegroundFrameTracking(enabled)); }

        private void RefreshMonitor()
        {
            monitorGeneration++;
            monitor.Enabled = showMetrics || performanceOverlay.Enabled;
            if (monitor.Enabled) PollMetrics();
        }

        private async void PollMetrics()
        {
            if (!monitor.Enabled || readingMetrics || disposed) return;
            readingMetrics = true;
            int generation = monitorGeneration;
            try
            {
                var snapshot = await Task.Run(() => host.GetSnapshot());
                if (disposed || generation != monitorGeneration) return;
                if (performanceOverlay.Enabled) performanceOverlay.Update(snapshot);
                if (showMetrics) callWeb("onPcPerformance", Json(new {
                    status = snapshot.Status, message = snapshot.Message, sample = snapshot.Sample, transport = "local"
                }));
            }
            catch (Exception)
            {
                if (showMetrics && !disposed && generation == monitorGeneration)
                    callWeb("onPcPerformance", Json(new { status = "waiting", message = "暂时无法读取本机性能指标", transport = "local" }));
                if (!disposed && generation == monitorGeneration && performanceOverlay.Enabled) performanceOverlay.Update(null);
            }
            finally { readingMetrics = false; }
        }

        public void openDesktopSharing()
        {
            openDesktopSharingMode("usb");
        }

        public void openDesktopSharingMode(string mode)
        {
            OnUi(() =>
            {
                if (sharing == null || sharing.IsDisposed) sharing = new DesktopSharingForm(host);
                if (!sharing.Visible) sharing.Show(owner);
                sharing.Activate();
                sharing.FocusConnection(mode == "wifi");
            });
        }

        public string aiConfig() { return ai.Config(); }
        public string saveAiConfig(string address, string model, string token, bool clear) { return ai.Save(address, model, token, clear); }

        public void parseSchedule(int requestId, string text, string localTime, string history, string image)
        {
            Task.Run(() =>
            {
                string id = Json(requestId);
                try { callWeb("onScheduleAi", id + "," + Json(ai.Parse(text, localTime, history, image)) + ",null"); }
                catch (Exception error) { callWeb("onScheduleAi", id + ",null," + Json(DesktopError.Text(error))); }
            });
        }

        public void chooseScheduleImage(bool camera)
        {
            if (camera) { callWeb("onDesktopCamera", ""); return; }
            OnUi(() =>
            {
                using (var dialog = new OpenFileDialog {
                    Title = "选取题目或日程图片", CheckFileExists = true,
                    Filter = "图片|*.jpg;*.jpeg;*.png;*.bmp;*.gif;*.tif;*.tiff"
                })
                {
                    if (dialog.ShowDialog(owner) != DialogResult.OK) { callWeb("onScheduleImage", "null,null"); return; }
                    string file = dialog.FileName;
                    Task.Run(() =>
                    {
                        try { callWeb("onScheduleImage", Json(ResizeImage(file)) + ",null"); }
                        catch (Exception) { callWeb("onScheduleImage", "null,\"无法读取图片，请选择有效的图片文件。\""); }
                    });
                }
            });
        }

        private static string ResizeImage(string file)
        {
            using (var stream = new FileStream(file, FileMode.Open, FileAccess.Read, FileShare.Read))
            {
                if (stream.Length > 32 * 1024 * 1024) throw new InvalidDataException("Image too large");
                using (var source = Image.FromStream(stream, false, true))
                {
                    if ((long)source.Width * source.Height > 65000000) throw new InvalidDataException("Image dimensions too large");
                    double scale = Math.Min(1, 1500.0 / Math.Max(source.Width, source.Height));
                    using (var frame = new Bitmap(Math.Max(1, (int)(source.Width * scale)),
                        Math.Max(1, (int)(source.Height * scale)), PixelFormat.Format24bppRgb))
                    using (var graphics = Graphics.FromImage(frame))
                    using (var output = new MemoryStream())
                    {
                        graphics.Clear(Color.White);
                        graphics.InterpolationMode = InterpolationMode.HighQualityBicubic;
                        graphics.DrawImage(source, 0, 0, frame.Width, frame.Height);
                        frame.Save(output, ImageFormat.Jpeg);
                        return "data:image/jpeg;base64," + Convert.ToBase64String(output.ToArray());
                    }
                }
            }
        }

        public bool canReadCoursePdf()
        {
            if (ai.Configured()) return true;
            callWeb("onCoursePdf", "null,\"请先在「日程 → AI API 设置」中配置支持图片的模型。\"");
            return false;
        }

        public void pickCoursePdf()
        {
            if (canReadCoursePdf()) callWeb("onDesktopPdfPicker", "");
        }

        public void parseCoursePdf(string data)
        {
            Task.Run(() =>
            {
                callWeb("onCoursePdfProgress", "\"正在识别 PDF 课表…\"");
                try { callWeb("onCoursePdf", Json(ai.ReadPdf(data)) + ",null"); }
                catch (Exception error) { callWeb("onCoursePdf", "null," + Json(DesktopError.Text(error))); }
            });
        }

        public string updateReminder(string id, string title, double due, string mode)
        {
            return reminders.UpdateReminder(id, title, Timestamp(due), mode);
        }

        private static long Timestamp(double due)
        {
            return !Double.IsNaN(due) && due >= 0 && due <= 253402300799999d ? (long)due : 0L;
        }

        public bool canUseSystemClock(double due) { return reminders.CanUseSystemClock(Timestamp(due)); }
        public void openSystemClock(string title, double due) { OnUi(() => reminders.OpenSystemClock(title, Timestamp(due))); }
        public void requestReminderAccess(string reason, string mode) { OnUi(() => reminders.RequestReminderAccess(reason, mode)); }
        public void requestCourseReminderAccess() { OnUi(reminders.RequestCourseReminderAccess); }
        public string setCourseReminders(string data) { return reminders.SetCourseReminders(data); }
        public void openSchoolImport() { courses.OpenSchoolImport(); }
        public void pickCourseBackup() { courses.PickCourseBackup(); }
        public void exportCourseBackup(string data) { courses.ExportCourseBackup(data); }
        public int courseWidgetTransparency() { return widget.Transparency; }
        public void setCourseWidgetTransparency(int amount) { OnUi(() => widget.SetTransparency(amount)); }
        public void updateCourseWidget(string data) { OnUi(() => widget.Update(data)); }
        public void showDesktopCourseWidget() { OnUi(widget.ShowWidget); }

        void IDisposable.Dispose() { Dispose(); }

        internal void Dispose()
        {
            if (disposed) return;
            disposed = true;
            dimmer.Dispose();
            monitor.Dispose();
            performanceOverlay.Dispose();
            if (sharing != null && !sharing.IsDisposed) sharing.Close();
            widget.Dispose();
            reminders.Dispose();
            host.Dispose();
            SetThreadExecutionState(0x80000000U);
        }
    }

    internal static class DesktopError
    {
        internal static string Text(Exception error)
        {
            return error is DesktopAi.UserError
                ? error.Message : "操作失败，请检查设置或稍后再试。";
        }
    }
}
