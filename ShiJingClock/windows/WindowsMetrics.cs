using Microsoft.Win32;
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Net.NetworkInformation;
using System.Runtime.InteropServices;
using System.Security;
using System.Text.RegularExpressions;

namespace ShiJingClock.Windows
{
    // Windows provides all collection locally. The relay only sees this explicit list of measurements.
    internal sealed class WindowsMetrics : IDisposable
    {
        private static readonly Regex GraphicsInstance = new Regex(
            @"luid_0x([0-9a-f]{8})_0x([0-9a-f]{8})_phys_([0-9]+)(?:_eng_([0-9]+))?",
            RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);
        private readonly WindowsPerformanceCounters counters = new WindowsPerformanceCounters();
        private readonly WindowsWirelessBattery wirelessBattery = new WindowsWirelessBattery();
        private readonly WindowsFrameRate frameRate = new WindowsFrameRate();
        private readonly IntPtr gpuEngine, gpuMemory, cpuFrequency;
        private readonly Dictionary<string, DiskCounters> diskCounters =
            new Dictionary<string, DiskCounters>(StringComparer.OrdinalIgnoreCase);
        private readonly Stopwatch elapsed = Stopwatch.StartNew();
        private readonly string cpuName = ProcessorName();
        private readonly string os = SystemName();
        private Dictionary<string, NetworkCount> previousNetworks = new Dictionary<string, NetworkCount>();
        private long previousNetworkTime;
        private long previousCpuTotal, previousCpuIdle;
        private long refreshAdapters;
        private List<WindowsGraphicsAdapter> adapters;
        private NvidiaPerformance nvidia;
        private bool checkedNvidia;

        internal WindowsMetrics()
        {
            gpuEngine = counters.Add(@"\GPU Engine(*)\Utilization Percentage");
            gpuMemory = counters.Add(@"\GPU Adapter Memory(*)\Dedicated Usage");
            cpuFrequency = counters.Add(@"\Processor Information(_Total)\Processor Frequency");
        }

        internal void SetForegroundFrameTracking(bool enabled) { frameRate.SetForegroundTracking(enabled); }

        internal PcSnapshot Read()
        {
            var disks = Disks();
            counters.Collect();
            foreach (var disk in disks)
            {
                DiskCounters rates = diskCounters[(string)disk["name"]];
                SetNumber(disk, "readBytesPerSec", WindowsPerformanceCounters.Value(rates.Read), 9007199254740991);
                SetNumber(disk, "writeBytesPerSec", WindowsPerformanceCounters.Value(rates.Write), 9007199254740991);
            }
            var cpu = new Dictionary<string, object>();
            SetName(cpu, "name", cpuName);
            SetNumber(cpu, "percent", CpuPercent(), 100);
            SetNumber(cpu, "frequencyMhz", WindowsPerformanceCounters.Value(cpuFrequency), 100000);
            var sample = new Dictionary<string, object>
            {
                { "cpu", cpu },
                { "memory", Memory() },
                { "gpus", Graphics() },
                { "disks", disks },
                { "network", Network() },
                { "wirelessDevices", wirelessBattery.Read() },
                { "uptimeSeconds", GetTickCount64() / 1000 },
                { "os", os }
            };
            string trackingStatus;
            var fps = frameRate.Read(out trackingStatus);
            sample.Add("fpsTracking", trackingStatus);
            if (fps != null) sample.Add("fps", fps);
            SetName(sample, "host", Environment.MachineName);
            return new PcSnapshot("connected", "", sample);
        }

        public void Dispose()
        {
            frameRate.Dispose();
            counters.Dispose();
            if (nvidia != null) nvidia.Dispose();
        }

        private double? CpuPercent()
        {
            long idle, kernel, user;
            if (!GetSystemTimes(out idle, out kernel, out user)) return null;
            long total = kernel + user;
            long deltaTotal = total - previousCpuTotal;
            long deltaIdle = idle - previousCpuIdle;
            bool hasPrevious = previousCpuTotal > 0;
            previousCpuTotal = total;
            previousCpuIdle = idle;
            if (!hasPrevious || deltaTotal <= 0 || deltaIdle < 0 || deltaIdle > deltaTotal) return null;
            return 100.0 * (deltaTotal - deltaIdle) / deltaTotal;
        }

        private static Dictionary<string, object> Memory()
        {
            var data = new MemoryStatus { Length = (uint)Marshal.SizeOf(typeof(MemoryStatus)) };
            var result = new Dictionary<string, object>();
            if (GlobalMemoryStatusEx(ref data) && data.AvailablePhysical <= data.TotalPhysical)
                SetCapacity(result, data.TotalPhysical - data.AvailablePhysical, data.TotalPhysical, true);
            return result;
        }

        private List<Dictionary<string, object>> Disks()
        {
            var result = new List<Dictionary<string, object>>();
            foreach (DriveInfo drive in DriveInfo.GetDrives())
            {
                try
                {
                    if (drive.DriveType != DriveType.Fixed || !drive.IsReady) continue;
                    long total = drive.TotalSize, free = drive.TotalFreeSpace;
                    if (total <= 0 || free < 0 || free > total) continue;
                    string name = drive.Name.TrimEnd('\\');
                    var disk = new Dictionary<string, object> { { "name", name } };
                    SetCapacity(disk, (ulong)(total - free), (ulong)total, true);
                    // Add explicit logical-disk instances. An English wildcard handle does
                    // not expand reliably on localized Windows installations.
                    if (!diskCounters.ContainsKey(name))
                    {
                        string instance = @"\LogicalDisk(" + name + @")\";
                        diskCounters.Add(name, new DiskCounters(counters.Add(instance + "Disk Read Bytes/sec"),
                            counters.Add(instance + "Disk Write Bytes/sec")));
                    }
                    result.Add(disk);
                    if (result.Count == 12) break;
                }
                catch (IOException) { }
                catch (UnauthorizedAccessException) { }
            }
            return result;
        }

        private List<Dictionary<string, object>> Graphics()
        {
            if (adapters == null || elapsed.ElapsedMilliseconds >= refreshAdapters)
            {
                adapters = WindowsGraphicsAdapter.Discover();
                refreshAdapters = elapsed.ElapsedMilliseconds + 60000;
            }
            var hardware = adapters.ToDictionary(adapter => adapter.Key, StringComparer.OrdinalIgnoreCase);
            var usages = new Dictionary<string, double>();
            var loads = new Dictionary<string, Dictionary<string, double>>();
            foreach (var value in WindowsPerformanceCounters.Instances(gpuMemory))
            {
                Match match = GraphicsInstance.Match(value.Key);
                if (!match.Success || value.Value < 0) continue;
                string key = AdapterKey(match);
                double previous;
                usages.TryGetValue(key, out previous);
                usages[key] = previous + value.Value;
            }
            foreach (var value in WindowsPerformanceCounters.Instances(gpuEngine))
            {
                Match match = GraphicsInstance.Match(value.Key);
                if (!match.Success || !match.Groups[4].Success || value.Value < 0) continue;
                string key = AdapterKey(match);
                Dictionary<string, double> engines;
                if (!loads.TryGetValue(key, out engines))
                {
                    engines = new Dictionary<string, double>();
                    loads.Add(key, engines);
                }
                string engine = match.Groups[3].Value + ":" + match.Groups[4].Value;
                double previous;
                engines.TryGetValue(engine, out previous);
                engines[engine] = previous + value.Value;
            }

            if (!checkedNvidia)
            {
                nvidia = NvidiaPerformance.Open();
                checkedNvidia = true;
            }
            var details = nvidia == null ? new List<NvidiaPerformance.Reading>() : nvidia.Read();
            var driverModels = details.ToLookup(item => item.Name, StringComparer.OrdinalIgnoreCase);
            var attachedModels = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            var result = new List<Dictionary<string, object>>();
            // If DXGI identified the real adapters, skip software-only counter instances.
            IEnumerable<string> keys = hardware.Count > 0 ? (IEnumerable<string>)hardware.Keys
                : usages.Keys.Concat(loads.Keys).Distinct();
            foreach (string key in keys.Take(8))
            {
                var card = new Dictionary<string, object>();
                WindowsGraphicsAdapter adapter;
                hardware.TryGetValue(key, out adapter);
                NvidiaPerformance.Reading nvidiaReading = null;
                if (adapter != null && adapter.Name != null)
                {
                    var readings = driverModels[adapter.Name];
                    int count = readings.Count();
                    // DXGI can present more than one logical adapter for one NVIDIA device.
                    // The driver gives one row per physical device and decides this count.
                    if (count > 1 || (count == 1 && !attachedModels.Add(adapter.Name))) continue;
                    if (count == 1) nvidiaReading = readings.First();
                }
                SetName(card, "name", adapter == null ? null : adapter.Name);
                if (!card.ContainsKey("name")) card.Add("name", "GPU " + (result.Count + 1));
                Dictionary<string, double> engines;
                if (loads.TryGetValue(key, out engines))
                    SetNumber(card, "percent", Math.Min(100, engines.Values.Max()), 100);
                if (adapter != null && adapter.DedicatedBytes > 0)
                    card.Add("totalBytes", adapter.DedicatedBytes);
                double usage;
                if (usages.TryGetValue(key, out usage))
                    SetNumber(card, "usedBytes", usage, 9007199254740991);
                if (nvidiaReading != null) AddNvidiaDetails(card, nvidiaReading);
                result.Add(card);
            }
            foreach (var reading in details)
            {
                if (result.Count == 8) break;
                if (attachedModels.Contains(reading.Name)) continue;
                var card = new Dictionary<string, object>();
                SetName(card, "name", reading.Name);
                if (!card.ContainsKey("name")) continue;
                AddNvidiaDetails(card, reading);
                result.Add(card);
            }
            return result;
        }

        private static void AddNvidiaDetails(Dictionary<string, object> card, NvidiaPerformance.Reading reading)
        {
            SetNumber(card, "temperature", reading.Temperature, 300);
            SetNumber(card, "powerWatts", reading.PowerWatts, 50000);
            SetNumber(card, "frequencyMhz", reading.FrequencyMhz, 100000);
            SetNumber(card, "fanPercent", reading.FanPercent, 100);
            SetNumber(card, "percent", reading.Percent, 100);
            SetNumber(card, "usedBytes", reading.UsedBytes, 9007199254740991);
            if (!card.ContainsKey("totalBytes"))
                SetNumber(card, "totalBytes", reading.TotalBytes, 9007199254740991);
        }

        private static string AdapterKey(Match match)
        {
            return (match.Groups[1].Value + ":" + match.Groups[2].Value).ToLowerInvariant();
        }

        private List<Dictionary<string, object>> Network()
        {
            var result = new List<Dictionary<string, object>>();
            var current = new Dictionary<string, NetworkCount>();
            long now = elapsed.ElapsedMilliseconds;
            double seconds = (now - previousNetworkTime) / 1000.0;
            NetworkInterface[] interfaces;
            try { interfaces = NetworkInterface.GetAllNetworkInterfaces(); }
            catch (NetworkInformationException) { return result; }
            foreach (NetworkInterface adapter in interfaces)
            {
                try
                {
                    if (adapter.OperationalStatus != OperationalStatus.Up ||
                        adapter.NetworkInterfaceType == NetworkInterfaceType.Loopback ||
                        adapter.NetworkInterfaceType == NetworkInterfaceType.Tunnel) continue;
                    IPInterfaceStatistics stats = adapter.GetIPStatistics();
                    var counters = new NetworkCount(stats.BytesReceived, stats.BytesSent);
                    current[adapter.Id] = counters;
                    NetworkCount previous;
                    if (seconds < 0.25 || seconds > 20 || !previousNetworks.TryGetValue(adapter.Id, out previous))
                        continue;
                    var network = new Dictionary<string, object>();
                    SetName(network, "name", adapter.Name);
                    if (!network.ContainsKey("name")) network.Add("name", "网络 " + (result.Count + 1));
                    SetNumber(network, "receiveBytesPerSec", (counters.Receive - previous.Receive) / seconds, 9007199254740991);
                    SetNumber(network, "sendBytesPerSec", (counters.Send - previous.Send) / seconds, 9007199254740991);
                    result.Add(network);
                    if (result.Count == 12) break;
                }
                catch (NetworkInformationException) { }
                catch (PlatformNotSupportedException) { }
            }
            previousNetworkTime = now;
            previousNetworks = current;
            return result;
        }

        private static void SetCapacity(Dictionary<string, object> result, ulong used, ulong total, bool percent)
        {
            result.Add("usedBytes", used);
            result.Add("totalBytes", total);
            if (percent && total > 0) SetNumber(result, "percent", 100.0 * used / total, 100);
        }

        private static void SetNumber(Dictionary<string, object> target, string name, double? value, double maximum)
        {
            if (value.HasValue && value.Value >= 0 && value.Value <= maximum)
                target[name] = Math.Round(value.Value, 2);
        }

        private static void SetName(Dictionary<string, object> target, string key, string value)
        {
            if (String.IsNullOrWhiteSpace(value)) return;
            string name = new string(value.Take(160).Where(character => !char.IsControl(character)).Take(80).ToArray()).Trim();
            if (name.Length > 0) target.Add(key, name);
        }

        private static string ProcessorName()
        {
            try
            {
                return Registry.GetValue(@"HKEY_LOCAL_MACHINE\HARDWARE\DESCRIPTION\System\CentralProcessor\0",
                    "ProcessorNameString", null) as string;
            }
            catch (SecurityException) { return null; }
            catch (UnauthorizedAccessException) { return null; }
        }

        private static string SystemName()
        {
            const string key = @"HKEY_LOCAL_MACHINE\SOFTWARE\Microsoft\Windows NT\CurrentVersion";
            try
            {
                string product = Registry.GetValue(key, "ProductName", "Windows") as string ?? "Windows";
                string release = Registry.GetValue(key, "DisplayVersion", "") as string;
                int build;
                if (product.StartsWith("Windows 10", StringComparison.Ordinal) &&
                    int.TryParse(Registry.GetValue(key, "CurrentBuildNumber", "") as string, out build) && build >= 22000)
                    product = "Windows 11" + product.Substring("Windows 10".Length);
                return String.IsNullOrEmpty(release) ? product : product + " " + release;
            }
            catch (SecurityException) { return "Windows"; }
            catch (UnauthorizedAccessException) { return "Windows"; }
        }

        private struct NetworkCount
        {
            internal readonly long Receive, Send;
            internal NetworkCount(long receive, long send) { Receive = receive; Send = send; }
        }

        private struct DiskCounters
        {
            internal readonly IntPtr Read, Write;
            internal DiskCounters(IntPtr read, IntPtr write) { Read = read; Write = write; }
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct MemoryStatus
        {
            public uint Length, Load;
            public ulong TotalPhysical, AvailablePhysical, TotalPageFile, AvailablePageFile;
            public ulong TotalVirtual, AvailableVirtual, AvailableExtendedVirtual;
        }

        [DllImport("kernel32.dll")]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool GetSystemTimes(out long idle, out long kernel, out long user);

        [DllImport("kernel32.dll")]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool GlobalMemoryStatusEx(ref MemoryStatus memory);

        [DllImport("kernel32.dll")]
        private static extern ulong GetTickCount64();
    }
}
