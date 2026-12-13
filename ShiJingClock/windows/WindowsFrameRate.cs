using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Runtime.InteropServices;
using System.Security;
using System.Security.Cryptography;
using System.Threading;
using System.Threading.Tasks;

namespace ShiJingClock.Windows
{
    internal sealed class WindowsFrameRate : IDisposable
    {
        private readonly DesktopCompositionFrames composition = new DesktopCompositionFrames();
        private readonly PresentMonFrames foreground = new PresentMonFrames();

        internal void SetForegroundTracking(bool enabled) { foreground.SetEnabled(enabled); }

        internal Dictionary<string, object> Read(out string trackingStatus)
        {
            int trackId;
            double? presented = foreground.Read(out trackingStatus, out trackId);
            // Desktop activity must never stand in for the selected application's FPS.
            if (trackingStatus != "off")
            {
                composition.Reset();
                if (!presented.HasValue) return null;
                return new Dictionary<string, object>
                {
                    { "value", Math.Round(presented.Value, 1) }, { "trackId", trackId },
                    { "name", "前台应用" }, { "source", "presentmon" }
                };
            }
            double? displayed = composition.Read();
            if (!displayed.HasValue) return null;
            return new Dictionary<string, object>
            {
                { "value", Math.Round(displayed.Value, 1) }, { "name", "桌面合成" },
                { "source", "dwm" }, { "counter", "displayed" }
            };
        }

        public void Dispose() { foreground.Dispose(); }
    }

    internal sealed class DesktopCompositionFrames
    {
        private ulong previousDisplayed;
        private long previousTime;

        internal double? Read()
        {
            var timing = new CompositionTiming { Size = (uint)Marshal.SizeOf(typeof(CompositionTiming)) };
            if (DwmGetCompositionTimingInfo(IntPtr.Zero, ref timing) != 0)
            {
                previousTime = 0;
                return null;
            }
            return Update(timing.FramesDisplayed, Stopwatch.GetTimestamp());
        }

        internal void Reset() { previousTime = 0; }

        // cFrameConfirmed is a frame identifier. On some systems it advances exactly
        // once per query even when cFramesDisplayed is unavailable. Never count it.
        internal double? Update(ulong framesDisplayed, long now)
        {
            long elapsed = now - previousTime;
            ulong before = previousDisplayed;
            bool baseline = previousTime > 0 && before > 0;
            previousTime = now;
            previousDisplayed = framesDisplayed;
            if (!baseline || framesDisplayed <= before || elapsed < Stopwatch.Frequency / 4 ||
                elapsed > Stopwatch.Frequency * 6) return null;
            double rate = (framesDisplayed - before) * (double)Stopwatch.Frequency / elapsed;
            return rate <= 2000 ? (double?)rate : null;
        }

        // Packed DWM_TIMING_INFO. Use only the count of unique frames displayed.
        [StructLayout(LayoutKind.Explicit, Size = 292)]
        private struct CompositionTiming
        {
            [FieldOffset(0)] public uint Size;
            [FieldOffset(180)] public ulong FramesDisplayed;
        }

        [DllImport("dwmapi.dll")]
        private static extern int DwmGetCompositionTimingInfo(IntPtr window, ref CompositionTiming timing);
    }

    internal sealed class PresentMonFrames : IDisposable
    {
        private const string HelperSha256 = "B2A706BC6AD475749E3B7E3409263AA1E6906D45BDCF993F6DBC0F660188F1AF";
        private const int IdleMilliseconds = 5000;
        private readonly object gate = new object();
        private readonly int ownProcessId = GetOwnProcessId();
        private static readonly string executable = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "PresentMon.exe");
        private readonly Timer idleTimer;
        private Process capture;
        private Task<string> captureErrors;
        private string sessionName, failure;
        private bool enabled, disposed;
        private uint processId;
        private int trackId;
        private long lastRead;
        private readonly PresentMonFrameCsv frames = new PresentMonFrameCsv(0);

        internal PresentMonFrames() { idleTimer = new Timer(StopIfIdle, null, Timeout.Infinite, Timeout.Infinite); }

        internal void SetEnabled(bool value)
        {
            lock (gate)
            {
                if (disposed || enabled == value) return;
                enabled = value;
                failure = null;
                if (value) return;
                idleTimer.Change(Timeout.Infinite, Timeout.Infinite);
                SetTarget(0, Stopwatch.GetTimestamp());
                ReleaseCapture(true);
            }
        }

        internal double? Read(out string status, out int currentTrackId)
        {
            lock (gate)
            {
                currentTrackId = trackId;
                status = enabled && !disposed ? failure ?? "waiting" : "off";
                if (!enabled || disposed || failure != null) return null;
                long now = Stopwatch.GetTimestamp();
                lastRead = now;
                idleTimer.Change(IdleMilliseconds, Timeout.Infinite);

                uint foreground;
                if (GetWindowThreadProcessId(GetForegroundWindow(), out foreground) == 0) foreground = 0;
                if (foreground == ownProcessId)
                {
                    foreground = 0;
                    status = "self";
                }
                SetTarget(foreground, now);
                currentTrackId = trackId;

                if (capture != null && capture.HasExited)
                {
                    if (capture.ExitCode != 0)
                    {
                        // The redirected pipe may finish after the process handle signals.
                        if (captureErrors != null && !captureErrors.IsCompleted) return null;
                        var errors = captureErrors != null && captureErrors.Status == TaskStatus.RanToCompletion
                            ? captureErrors.Result : "";
                        failure = capture.ExitCode == 6 && (errors.IndexOf("access denied", StringComparison.OrdinalIgnoreCase) >= 0 ||
                            errors.IndexOf("Performance Log Users", StringComparison.OrdinalIgnoreCase) >= 0)
                            ? "permission" : "unavailable";
                        status = failure;
                        SetTarget(0, now);
                        ReleaseCapture(false);
                        return null;
                    }
                    // An expired capture must not keep a stale sample on screen.
                    ReleaseCapture(false);
                    frames.SetTarget(foreground, now);
                    currentTrackId = ++trackId;
                }

                if (foreground == 0) return null;
                if (capture == null) StartCapture();
                if (failure != null)
                {
                    status = failure;
                    return null;
                }
                double? rate = frames.Read(now);
                if (rate.HasValue) status = "active";
                return rate;
            }
        }

        private void SetTarget(uint foreground, long now)
        {
            if (processId == foreground) return;
            processId = foreground;
            trackId++;
            frames.SetTarget(foreground, now);
        }

        private void StartCapture()
        {
            try
            {
                if (!VerifyHelper()) { failure = "unavailable"; return; }
                sessionName = "ShiJingClockFps-" + Guid.NewGuid().ToString("N");
                // Keep the ETW stream through focus changes, discarding events for other processes.
                var start = new ProcessStartInfo(executable,
                    "--session_name " + sessionName +
                    " --output_stdout --no_console_stats --no_track_display --no_track_input --no_track_gpu" +
                    " --v1_metrics --qpc_time --timed 30 --terminate_after_timed");
                start.CreateNoWindow = true;
                start.UseShellExecute = false;
                start.RedirectStandardOutput = true;
                start.RedirectStandardError = true;
                var child = new Process { StartInfo = start };
                capture = child;
                child.OutputDataReceived += OnOutput;
                if (!child.Start()) throw new InvalidOperationException("PresentMon did not start.");
                captureErrors = child.StandardError.ReadToEndAsync();
                child.BeginOutputReadLine();
            }
            catch (Win32Exception) { MarkUnavailable(); }
            catch (IOException) { MarkUnavailable(); }
            catch (UnauthorizedAccessException) { MarkUnavailable(); }
            catch (SecurityException) { MarkUnavailable(); }
            catch (InvalidOperationException) { MarkUnavailable(); }
        }

        private void OnOutput(object sender, DataReceivedEventArgs args)
        {
            if (args.Data == null) return;
            lock (gate)
            {
                if (enabled && sender == capture)
                    frames.Add(args.Data, Stopwatch.GetTimestamp());
            }
        }

        private static bool VerifyHelper()
        {
            using (var file = File.OpenRead(executable))
            using (var sha256 = SHA256.Create())
                return BitConverter.ToString(sha256.ComputeHash(file)).Replace("-", "") == HelperSha256;
        }

        private void StopIfIdle(object unused)
        {
            lock (gate)
            {
                if (!enabled || disposed) return;
                long now = Stopwatch.GetTimestamp();
                double elapsed = (now - lastRead) * 1000.0 / Stopwatch.Frequency;
                if (elapsed < IdleMilliseconds)
                {
                    idleTimer.Change((int)Math.Ceiling(IdleMilliseconds - elapsed), Timeout.Infinite);
                    return;
                }
                SetTarget(0, now);
                ReleaseCapture(true);
            }
        }

        private void MarkUnavailable()
        {
            failure = "unavailable";
            SetTarget(0, Stopwatch.GetTimestamp());
            ReleaseCapture(true);
        }

        private void ReleaseCapture(bool stop)
        {
            var child = capture;
            string ownedSession = sessionName;
            capture = null;
            captureErrors = null;
            sessionName = null;
            if (child == null) return;
            try
            {
                if (stop && !child.HasExited)
                {
                    // Terminate the owned helper and use its unique session name to release
                    // the corresponding ETW resources. Normally the timer handles shutdown.
                    try { child.Kill(); }
                    catch (InvalidOperationException) { }
                    catch (Win32Exception) { }
                    if (VerifyHelper())
                    {
                        using (var cleanup = Process.Start(new ProcessStartInfo(executable,
                            "--terminate_existing_session --session_name " + ownedSession)
                        { UseShellExecute = false, CreateNoWindow = true })) { }
                    }
                }
            }
            catch (InvalidOperationException) { }
            catch (Win32Exception) { }
            catch (IOException) { }
            catch (UnauthorizedAccessException) { }
            catch (SecurityException) { }
            finally
            {
                child.OutputDataReceived -= OnOutput;
                child.Dispose();
            }
        }

        private static int GetOwnProcessId()
        {
            using (var process = Process.GetCurrentProcess()) return process.Id;
        }

        [DllImport("user32.dll")]
        private static extern IntPtr GetForegroundWindow();

        [DllImport("user32.dll")]
        private static extern uint GetWindowThreadProcessId(IntPtr window, out uint processId);

        public void Dispose()
        {
            lock (gate)
            {
                if (disposed) return;
                disposed = true;
                idleTimer.Dispose();
                ReleaseCapture(true);
            }
        }
    }

    // QPCTime is the start of Present(). Count submissions from one swap chain,
    // including frames the compositor later drops or never displays.
    internal sealed class PresentMonFrameCsv
    {
        private uint targetProcess;
        private long targetSince;
        private readonly Dictionary<string, Queue<long>> chains = new Dictionary<string, Queue<long>>();
        private int pid = -1, chain = -1, stamp = -1, lastField;
        private static readonly long frequency = Stopwatch.Frequency;

        internal PresentMonFrameCsv(uint processId) { targetProcess = processId; }

        internal void SetTarget(uint processId, long now)
        {
            targetProcess = processId;
            targetSince = now;
            chains.Clear();
        }

        internal void Add(string line, long now)
        {
            if (line.Length == 0 || line.Length > 4096) return;
            string[] fields = line.TrimStart('\uFEFF').Split(',');
            if (fields[0] == "Application")
            {
                pid = Find(fields, "ProcessID");
                chain = Find(fields, "SwapChainAddress");
                stamp = Find(fields, "QPCTime");
                lastField = Math.Max(Math.Max(pid, chain), stamp);
                return;
            }
            if (targetProcess == 0 || pid < 0 || chain < 0 || stamp < 0 || fields.Length <= lastField) return;

            uint parsedPid;
            long qpc;
            if (!UInt32.TryParse(fields[pid], NumberStyles.None, CultureInfo.InvariantCulture, out parsedPid) ||
                parsedPid != targetProcess || fields[chain].Length > 20 || !fields[chain].StartsWith("0x", StringComparison.Ordinal) ||
                !Int64.TryParse(fields[stamp], NumberStyles.None, CultureInfo.InvariantCulture, out qpc) ||
                qpc <= 0 || qpc < targetSince || qpc < now - frequency * 2 || qpc > now + frequency / 5) return;

            Queue<long> points;
            if (!chains.TryGetValue(fields[chain], out points))
            {
                if (chains.Count >= 32) return;
                points = new Queue<long>();
                chains.Add(fields[chain], points);
            }
            while (points.Count > 0 && (points.Peek() < qpc - frequency || points.Count >= 2000))
                points.Dequeue();
            points.Enqueue(qpc);
        }

        internal double? Read(long now)
        {
            double? selected = null;
            int mostPoints = 0;
            foreach (var points in chains.Values)
            {
                if (points.Count < 2 || points.Count <= mostPoints) continue;
                long latest = 0;
                foreach (long value in points) latest = Math.Max(latest, value);
                var unique = new HashSet<long>();
                long first = latest;
                foreach (long value in points)
                    if (value >= latest - frequency && unique.Add(value)) first = Math.Min(first, value);
                long span = latest - first;
                if (latest < now - frequency * 2 || span < frequency / 10 || unique.Count <= mostPoints) continue;
                double measured = (unique.Count - 1) * (double)frequency / span;
                if (measured > 2000) continue;
                selected = measured;
                mostPoints = unique.Count;
            }
            return selected;
        }

        private static int Find(string[] fields, string key)
        {
            return Array.FindIndex(fields, field => String.Equals(field, key, StringComparison.OrdinalIgnoreCase));
        }
    }
}
