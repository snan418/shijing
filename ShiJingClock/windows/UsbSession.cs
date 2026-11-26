using System;
using System.ComponentModel;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;

namespace ShiJingClock.Windows
{
    internal sealed class UsbSession
    {
        private const string Port = "tcp:38765";
        private const string Ready = "USB 转发已就绪，手机可使用有线连接。";
        private readonly string adb;
        private readonly ManualResetEventSlim stopped = new ManualResetEventSlim();
        private readonly Thread watcher;
        private volatile string status = "正在等待已授权的 USB 调试设备。";
        private string ownedTransport;

        internal UsbSession(string adbPath)
        {
            adb = adbPath;
            watcher = new Thread(Watch) { IsBackground = true, Name = "ShiJing USB watch" };
            watcher.Start();
        }

        internal string Status { get { return status; } }

        internal Thread Stop()
        {
            stopped.Set();
            return watcher;
        }

        internal static string FindAdb(string configured)
        {
            string choice = (configured ?? "").Trim().Trim('"');
            if (choice.Length != 0 && !choice.Equals("adb", StringComparison.OrdinalIgnoreCase) &&
                !choice.Equals("adb.exe", StringComparison.OrdinalIgnoreCase))
            {
                string explicitPath = Path.GetFullPath(choice);
                if (File.Exists(explicitPath) && Path.GetFileName(explicitPath).Equals("adb.exe", StringComparison.OrdinalIgnoreCase))
                    return explicitPath;
                throw new FileNotFoundException("未找到选中的 adb.exe，请选择 Android Platform-Tools 的可执行文件。");
            }
            string local = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            string sdk = Environment.GetEnvironmentVariable("ANDROID_HOME") ?? "";
            var directories = new[]
            {
                AdbTools.ManagedFolder,
                Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "platform-tools"),
                Path.Combine(local, "Android", "Sdk", "platform-tools"),
                sdk.Length == 0 ? "" : Path.Combine(sdk, "platform-tools")
            };
            string path = Environment.GetEnvironmentVariable("PATH") ?? "";
            foreach (string directory in directories.Concat(path.Split(Path.PathSeparator)))
            {
                string folder = directory.Trim().Trim('"');
                if (folder.Length == 0 || !Path.IsPathRooted(folder)) continue;
                try
                {
                    string candidate = Path.Combine(folder, "adb.exe");
                    if (File.Exists(candidate)) return candidate;
                }
                catch (ArgumentException) { }
            }
            throw new FileNotFoundException("电脑未找到 adb.exe，请点「下载 ADB」或选择已有的 adb.exe。");
        }

        private void Watch()
        {
            try
            {
                while (!stopped.IsSet)
                {
                    status = Update();
                    stopped.Wait(1500);
                }
            }
            finally
            {
                if (ownedTransport != null)
                {
                    string listing = Listing(ownedTransport);
                    if (FindDestination(listing) == Port)
                        Run("-t " + ownedTransport + " reverse --remove " + Port);
                }
            }
        }

        private string Update()
        {
            Result selected = Run("-d get-serialno");
            if (selected == null) return "ADB 无法执行或超时，请检查 adb.exe。";
            if (selected.Code != 0)
            {
                if (selected.Error.IndexOf("unauthorized", StringComparison.OrdinalIgnoreCase) >= 0)
                    return "请解锁手机，在手机上允许本机 USB 调试。";
                if (selected.Error.IndexOf("more than one", StringComparison.OrdinalIgnoreCase) >= 0)
                    return "检测到多台 USB 设备，请保留一台手机。";
                return "等待 USB 调试连接，请用数据线连接已启用 USB 调试的手机。";
            }

            if (stopped.IsSet) return status;
            string transport = GetTransport(selected.Output.Trim());
            if (transport == null) return "USB 设备尚未授权，或 Platform-Tools 不支持传输标识。";
            string listing = Listing(transport);
            if (listing == null) return "无法读取 USB 转发状态，请检查手机调试授权。";
            string destination = FindDestination(listing);
            if (destination == Port) return Ready;
            if (destination != null) return "手机 38765 端口被其他转发占用。";

            if (stopped.IsSet) return status;
            if (ownedTransport != null && ownedTransport != transport)
            {
                if (FindDestination(Listing(ownedTransport)) == Port)
                    Run("-t " + ownedTransport + " reverse --remove " + Port);
                ownedTransport = null;
            }
            Result result = Run("-t " + transport + " reverse --no-rebind " + Port + " " + Port);
            if (result == null || result.Code != 0)
                return "暂时无法建立 USB 转发，请检查数据线、调试授权和 Platform-Tools。";
            ownedTransport = transport;
            return Ready;
        }

        private string GetTransport(string serial)
        {
            if (serial.Length == 0 || serial == "unknown") return null;
            Result devices = Run("devices -l");
            if (devices == null || devices.Code != 0) return null;
            foreach (string row in devices.Output.Split('\n'))
            {
                string[] fields = Fields(row);
                if (fields.Length < 3 || fields[0] != serial || fields[1] != "device") continue;
                foreach (string field in fields)
                {
                    if (!field.StartsWith("transport_id:", StringComparison.Ordinal)) continue;
                    uint id;
                    if (uint.TryParse(field.Substring(13), NumberStyles.None, CultureInfo.InvariantCulture, out id) && id > 0)
                        return id.ToString(CultureInfo.InvariantCulture);
                }
            }
            return null;
        }

        private string Listing(string transport)
        {
            Result result = Run("-t " + transport + " reverse --list");
            return result != null && result.Code == 0 ? result.Output : null;
        }

        private static string FindDestination(string listing)
        {
            if (listing == null) return null;
            foreach (string row in listing.Split('\n'))
            {
                string[] fields = Fields(row);
                if (fields.Length >= 2 && fields[fields.Length - 2] == Port)
                    return fields[fields.Length - 1];
            }
            return null;
        }

        private static string[] Fields(string row)
        {
            return row.Split((char[])null, StringSplitOptions.RemoveEmptyEntries);
        }

        private sealed class Result
        {
            internal readonly int Code;
            internal readonly string Output;
            internal readonly string Error;
            internal Result(int code, string output, string error)
            {
                Code = code;
                Output = output;
                Error = error;
            }
        }

        private Result Run(string arguments)
        {
            var settings = new ProcessStartInfo(adb, arguments)
            {
                UseShellExecute = false,
                CreateNoWindow = true,
                RedirectStandardOutput = true,
                RedirectStandardError = true,
            };
            try
            {
                using (Process child = Process.Start(settings))
                {
                    if (child == null) return null;
                    Task<string> output = child.StandardOutput.ReadToEndAsync();
                    Task<string> error = child.StandardError.ReadToEndAsync();
                    if (!child.WaitForExit(2500))
                    {
                        try { child.Kill(); } catch (InvalidOperationException) { }
                        return null;
                    }
                    if (!Task.WaitAll(new Task[] { output, error }, 500)) return null;
                    return new Result(child.ExitCode, output.Result, error.Result);
                }
            }
            catch (Exception error)
            {
                if (!(error is Win32Exception) && !(error is InvalidOperationException) &&
                    !(error is IOException) && !(error is AggregateException)) throw;
                return null;
            }
        }
    }
}
