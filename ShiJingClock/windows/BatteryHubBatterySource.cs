using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Text;
using System.Threading.Tasks;
using System.Web.Script.Serialization;

namespace ShiJingClock.Windows
{
    internal static class BatteryHubBatterySource
    {
        private const int TimeoutMilliseconds = 12000;
        private const int MaximumOutputChars = 131072;
        private const int MaximumErrorChars = 4096;
        private static readonly HashSet<string> DeviceKinds = new HashSet<string>(StringComparer.Ordinal)
            { "mouse", "headset", "keyboard", "gamepad", "phone", "other" };
        private static readonly Encoding ProbeEncoding = new UTF8Encoding(false, true);

        internal static List<Dictionary<string, object>> Read()
        {
            string directory = AppDomain.CurrentDomain.BaseDirectory;
            string executable = Path.Combine(directory, "batteryhub-json.exe");
            if (!File.Exists(executable)) return Parse(null);

            var start = new ProcessStartInfo(executable)
            {
                WorkingDirectory = directory,
                CreateNoWindow = true,
                UseShellExecute = false,
                RedirectStandardOutput = true,
                RedirectStandardError = true,
                StandardOutputEncoding = ProbeEncoding,
                StandardErrorEncoding = ProbeEncoding
            };
            using (var process = new Process { StartInfo = start })
            {
                StreamReader outputReader = null, errorReader = null;
                bool started = false;
                var clock = Stopwatch.StartNew();
                try
                {
                    if (!(started = process.Start())) return Parse(null);
                    outputReader = process.StandardOutput;
                    errorReader = process.StandardError;
                    var output = ReadTextAsync(outputReader, MaximumOutputChars);
                    var errors = ReadTextAsync(errorReader, MaximumErrorChars);
                    if (!process.WaitForExit(Remaining(clock)) || process.ExitCode != 0 ||
                        !Task.WaitAll(new Task[] { output, errors }, Remaining(clock)) || errors.Result == null)
                        return Parse(null);
                    return Parse(output.Result);
                }
                catch (Win32Exception) { return Parse(null); }
                catch (InvalidOperationException) { return Parse(null); }
                finally
                {
                    if (started) Stop(process);
                    if (outputReader != null) outputReader.Dispose();
                    if (errorReader != null) errorReader.Dispose();
                }
            }
        }

        private static async Task<string> ReadTextAsync(StreamReader reader, int limit)
        {
            try
            {
                var text = new StringBuilder();
                var buffer = new char[2048];
                int count;
                while ((count = await reader.ReadAsync(buffer, 0, buffer.Length).ConfigureAwait(false)) != 0)
                {
                    if (text.Length + count > limit) return null;
                    text.Append(buffer, 0, count);
                }
                return text.ToString();
            }
            catch (IOException) { return null; }
            catch (ObjectDisposedException) { return null; }
            catch (DecoderFallbackException) { return null; }
        }

        private static int Remaining(Stopwatch clock)
        {
            return (int)Math.Max(0, TimeoutMilliseconds - clock.ElapsedMilliseconds);
        }

        private static void Stop(Process process)
        {
            try { if (!process.HasExited) process.Kill(); }
            catch (InvalidOperationException) { }
            catch (Win32Exception) { }
        }

        internal static List<Dictionary<string, object>> Parse(string output)
        {
            var devices = new List<Dictionary<string, object>>();
            if (String.IsNullOrWhiteSpace(output) || output.Length > MaximumOutputChars) return devices;

            object[] rows;
            try
            {
                var json = new JavaScriptSerializer { MaxJsonLength = MaximumOutputChars, RecursionLimit = 12 };
                rows = json.DeserializeObject(output) as object[];
            }
            catch (ArgumentException) { return devices; }
            catch (InvalidOperationException) { return devices; }
            if (rows == null) return devices;

            foreach (object row in rows)
            {
                var fields = row as Dictionary<string, object>;
                if (fields == null || !Equals(Value(fields, "connected"), true)) continue;
                object percent = Value(fields, "percent");
                if (!(percent is int) || (int)percent < 0 || (int)percent > 100) continue;
                string name = Value(fields, "name") as string;
                if (String.IsNullOrWhiteSpace(name)) continue;
                name = new string(name.Where(character => !Char.IsControl(character)).Take(80).ToArray()).Trim();
                if (name.Length == 0) continue;
                string kind = Value(fields, "kind") as string;
                if (!DeviceKinds.Contains(kind)) kind = "other";
                var device = new Dictionary<string, object>
                {
                    { "name", name }, { "percent", percent }, { "kind", kind }
                };
                if (Equals(Value(fields, "charging"), true)) device.Add("charging", true);
                devices.Add(device);
            }
            return devices;
        }

        private static object Value(Dictionary<string, object> row, string field)
        {
            object value;
            return row.TryGetValue(field, out value) ? value : null;
        }
    }
}
