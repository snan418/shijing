using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Runtime.InteropServices;
using System.Security;
using System.Security.Cryptography;

namespace ShiJingClock.Windows
{
    internal sealed class WindowsFrameRate : IDisposable
    {
        private readonly DesktopCompositionFrames composition = new DesktopCompositionFrames();
        private readonly PresentMonFrames foreground = new PresentMonFrames();

        internal void SetForegroundTracking(bool enabled) { foreground.SetEnabled(enabled); }

        internal Dictionary<string, object> Read()
        {
            double? composed = composition.Read();
            double? presented = foreground.Read();
            if (!presented.HasValue && !composed.HasValue) return null;
            return new Dictionary<string, object>
            {
                { "value", Math.Round((presented ?? composed).Value, 1) },
                { "name", presented.HasValue ? "前台应用" : "桌面合成" },
                { "source", presented.HasValue ? "presentmon" : "dwm" }
            };
        }

        public void Dispose() { foreground.Dispose(); }
    }

    internal sealed class DesktopCompositionFrames
    {
        private ulong previous;
        private long previousTime;
        private bool usingDisplayedCount;

        internal double? Read()
        {
            var timing = new CompositionTiming { Size = (uint)Marshal.SizeOf(typeof(CompositionTiming)) };
            if (DwmGetCompositionTimingInfo(IntPtr.Zero, ref timing) != 0)
            {
                previousTime = 0;
                return null;
            }
            return Update(timing.FramesDisplayed, timing.FrameConfirmed, Stopwatch.GetTimestamp());
        }

        internal double? Update(ulong framesDisplayed, ulong frameConfirmed, long now)
        {
            bool displayed = framesDisplayed != 0;
            ulong count = displayed ? framesDisplayed : frameConfirmed;
            double? rate = null;
            double seconds = (now - previousTime) / (double)Stopwatch.Frequency;
            if (previousTime > 0 && previous != 0 && usingDisplayedCount == displayed &&
                count >= previous && seconds >= 0.25 && seconds <= 6)
            {
                double measured = (count - previous) / seconds;
                if (measured <= 2000) rate = measured;
            }
            previousTime = count == 0 ? 0 : now;
            previous = count;
            usingDisplayedCount = displayed;
            return rate;
        }

        // Packed DWM_TIMING_INFO ABI. The last confirmed composition frame is available
        // on systems where the unique displayed frame count is absent in the global query.
        [StructLayout(LayoutKind.Explicit, Size = 292)]
        private struct CompositionTiming
        {
            [FieldOffset(0)] public uint Size;
            [FieldOffset(88)] public ulong FrameConfirmed;
            [FieldOffset(180)] public ulong FramesDisplayed;
        }

        [DllImport("dwmapi.dll")]
        private static extern int DwmGetCompositionTimingInfo(IntPtr window, ref CompositionTiming timing);
    }

    internal sealed class PresentMonFrames : IDisposable
    {
        private const string HelperSha256 = "B2A706BC6AD475749E3B7E3409263AA1E6906D45BDCF993F6DBC0F660188F1AF";
        private readonly object gate = new object();
        private readonly int ownProcessId = GetOwnProcessId();
        private readonly string sessionName = "ShiJingClockFps-" + Guid.NewGuid().ToString("N");
        private static readonly string executable = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "PresentMon.exe");
        private Process capture;
        private bool enabled, unavailable, disposed;
        private uint processId;
        private PresentMonFrameCsv frames;

        internal void SetEnabled(bool value)
        {
            lock (gate)
            {
                if (enabled == value) return;
                enabled = value;
                unavailable = false;
                frames = null;
            }
        }

        internal double? Read()
        {
            lock (gate)
            {
                if (!enabled || unavailable || disposed) return null;
                if (capture != null && capture.HasExited)
                {
                    unavailable = capture.ExitCode != 0;
                    ReleaseCapture();
                    if (unavailable)
                    {
                        frames = null;
                        return null;
                    }
                }

                uint foreground;
                GetWindowThreadProcessId(GetForegroundWindow(), out foreground);
                if (foreground == 0 || foreground == ownProcessId) return null;
                if (capture == null) StartCapture(foreground);
                return processId == foreground && frames != null ? frames.Read(Stopwatch.GetTimestamp()) : null;
            }
        }

        private void StartCapture(uint foreground)
        {
            try
            {
                using (var file = File.OpenRead(executable))
                using (var sha256 = SHA256.Create())
                {
                    if (BitConverter.ToString(sha256.ComputeHash(file)).Replace("-", "") != HelperSha256)
                    {
                        unavailable = true;
                        return;
                    }
                }
                var start = new ProcessStartInfo(executable,
                    "--process_id " + foreground.ToString(CultureInfo.InvariantCulture) + " --session_name " + sessionName +
                    " --output_stdout --no_console_stats --no_track_input --no_track_gpu --v1_metrics --qpc_time" +
                    " --timed 8 --terminate_after_timed --terminate_on_proc_exit");
                start.CreateNoWindow = true;
                start.UseShellExecute = false;
                start.RedirectStandardOutput = true;
                start.RedirectStandardError = true;
                var child = new Process { StartInfo = start };
                capture = child;
                if (frames == null || processId != foreground) frames = new PresentMonFrameCsv(foreground);
                processId = foreground;
                child.OutputDataReceived += OnOutput;
                child.ErrorDataReceived += DiscardError;
                if (!child.Start()) throw new InvalidOperationException("PresentMon did not start.");
                child.BeginErrorReadLine();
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
                if (enabled && sender == capture && frames != null)
                    frames.Add(args.Data, Stopwatch.GetTimestamp());
            }
        }

        private static void DiscardError(object sender, DataReceivedEventArgs args) { }

        private void MarkUnavailable()
        {
            unavailable = true;
            frames = null;
            ReleaseCapture();
        }

        private void ReleaseCapture()
        {
            var child = capture;
            capture = null;
            if (child == null) return;
            child.OutputDataReceived -= OnOutput;
            child.ErrorDataReceived -= DiscardError;
            child.Dispose();
            // The helper has its own 8-second limit so that it can stop its ETW
            // session cleanly without a forced process termination.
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
                disposed = true;
                frames = null;
                ReleaseCapture();
            }
        }
    }

    // The v1 CSV provides the QPC time of each Present() and the delay to display.
    // Count displayed frames from a single swap chain over a rolling one-second window.
    internal sealed class PresentMonFrameCsv
    {
        private readonly uint targetProcess;
        private readonly Dictionary<string, Queue<long>> chains = new Dictionary<string, Queue<long>>();
        private int pid = -1, chain = -1, dropped = -1, stamp = -1, displayDelay = -1, lastField;
        private static readonly long frequency = Stopwatch.Frequency;

        internal PresentMonFrameCsv(uint processId) { targetProcess = processId; }

        internal void Add(string line, long now)
        {
            if (line.Length > 4096) return;
            string[] fields = line.TrimStart('\uFEFF').Split(',');
            if (fields[0] == "Application")
            {
                pid = Find(fields, "ProcessID");
                chain = Find(fields, "SwapChainAddress");
                dropped = Find(fields, "Dropped");
                stamp = Find(fields, "QPCTime");
                displayDelay = Find(fields, "msUntilDisplayed");
                lastField = Math.Max(Math.Max(pid, chain), Math.Max(dropped, Math.Max(stamp, displayDelay)));
                return;
            }
            if (pid < 0 || chain < 0 || dropped < 0 || stamp < 0 || displayDelay < 0 || fields.Length <= lastField ||
                fields[dropped] != "0") return;

            uint parsedPid;
            long qpc;
            double delay;
            if (!UInt32.TryParse(fields[pid], NumberStyles.None, CultureInfo.InvariantCulture, out parsedPid) ||
                parsedPid != targetProcess || fields[chain].Length > 20 || !fields[chain].StartsWith("0x", StringComparison.Ordinal) ||
                !Int64.TryParse(fields[stamp], NumberStyles.None, CultureInfo.InvariantCulture, out qpc) || qpc <= 0 ||
                !Double.TryParse(fields[displayDelay], NumberStyles.Float, CultureInfo.InvariantCulture, out delay) ||
                Double.IsNaN(delay) || delay < 0 || delay > 4000) return;
            long displayed = qpc + (long)(delay * frequency / 1000.0);
            if (displayed < now - frequency * 4 || displayed > now + frequency / 5) return;

            Queue<long> points;
            if (!chains.TryGetValue(fields[chain], out points))
            {
                if (chains.Count >= 32) return;
                points = new Queue<long>();
                chains.Add(fields[chain], points);
            }
            while (points.Count > 0 && (points.Peek() < displayed - frequency || points.Count >= 2000))
                points.Dequeue();
            points.Enqueue(displayed);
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
                if (latest < now - frequency * 3 || span < frequency / 10 || unique.Count <= mostPoints) continue;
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
