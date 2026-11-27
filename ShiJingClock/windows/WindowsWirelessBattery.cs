using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Linq;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

namespace ShiJingClock.Windows
{
    internal sealed class WindowsWirelessBattery
    {
        private const int ScanInterval = 15000;
        private const int MaximumDevices = 16;
        private const uint PresentAllClasses = 0x06;
        private const uint ByteType = 0x03, GuidType = 0x0D, BooleanType = 0x11, StringType = 0x12;
        private static readonly IntPtr InvalidHandle = new IntPtr(-1);
        private static readonly DeviceProperty BatteryLevel = new DeviceProperty("104ea319-6ee2-4701-bd47-8ddbf425bbe5", 2);
        private static readonly DeviceProperty DeviceConnected = new DeviceProperty("83da6326-97a6-4088-9453-a1923f573b29", 15);
        private static readonly DeviceProperty ContainerId = new DeviceProperty("8c7ed206-3f8a-4827-b3ab-ae9e1faefc6c", 2);
        private static readonly DeviceProperty DeviceName = new DeviceProperty("b725f130-47ef-101a-a5f1-02608c9eebac", 10);
        private static readonly DeviceProperty DeviceClass = new DeviceProperty("a45c254e-df1c-4efd-8020-67d146a850e0", 9);
        private static readonly string[] Enumerators = { "BTHENUM", "BTHLE", "BTHLEDEVICE" };
        private static readonly string[] AudioProfileSuffixes = { " Hands-Free AG", " Hands-Free HF", " Hands-Free", " AVRCP Transport" };
        private static readonly Dictionary<string, object>[] NoDevices = new Dictionary<string, object>[0];
        private readonly Stopwatch clock = Stopwatch.StartNew();
        private volatile Dictionary<string, object>[] cached = NoDevices;
        private long nextScan;
        private int scanning;

        internal Dictionary<string, object>[] Read()
        {
            long now = clock.ElapsedMilliseconds;
            if (now >= Interlocked.Read(ref nextScan) && Interlocked.CompareExchange(ref scanning, 1, 0) == 0)
            {
                Interlocked.Exchange(ref nextScan, now + ScanInterval);
                if (!ThreadPool.QueueUserWorkItem(Refresh)) Interlocked.Exchange(ref scanning, 0);
            }
            return cached;
        }

        private void Refresh(object unused)
        {
            try
            {
                var devices = MyFinderBatterySource.Read();
                var names = new HashSet<string>(devices.Select(device => (string)device["name"]), StringComparer.OrdinalIgnoreCase);
                devices.AddRange(ReadBluetooth().Where(device => !names.Contains((string)device["name"])));
                cached = devices.OrderBy(device => (string)device["name"], StringComparer.CurrentCultureIgnoreCase)
                    .Take(MaximumDevices).ToArray();
            }
            catch (Exception error)
            {
                cached = NoDevices;
                Debug.WriteLine("Wireless battery read failed: " + error.GetType().Name);
            }
            finally
            {
                Interlocked.Exchange(ref scanning, 0);
            }
        }

        internal static Dictionary<string, object> Reading(string name, int percent, string kind)
        {
            if (String.IsNullOrWhiteSpace(name) || percent < 0 || percent > 100) return null;
            name = new string(name.Where(character => !char.IsControl(character)).Take(80).ToArray()).Trim();
            if (name.Length == 0) return null;
            return new Dictionary<string, object> { { "name", name }, { "percent", percent }, { "kind", kind } };
        }

        private static IEnumerable<Dictionary<string, object>> ReadBluetooth()
        {
            var byDevice = new Dictionary<string, Dictionary<string, object>>(StringComparer.OrdinalIgnoreCase);
            var buffer = new byte[1024];
            foreach (string enumerator in Enumerators)
            {
                IntPtr set = SetupDiGetClassDevsW(IntPtr.Zero, enumerator, IntPtr.Zero, PresentAllClasses);
                if (set == InvalidHandle) continue;
                try
                {
                    var data = new DeviceInfo { Size = (uint)Marshal.SizeOf(typeof(DeviceInfo)) };
                    for (uint index = 0; SetupDiEnumDeviceInfo(set, index, ref data); index++)
                    {
                        if (ReadProperty(set, ref data, BatteryLevel, ByteType, buffer) != 1 || buffer[0] > 100)
                            continue;
                        int percent = buffer[0];
                        if (ReadProperty(set, ref data, DeviceConnected, BooleanType, buffer) == 1 && buffer[0] == 0)
                            continue;
                        string name = ReadString(set, ref data, DeviceName, buffer);
                        string category = ReadString(set, ref data, DeviceClass, buffer);
                        string kind = "bluetooth";
                        if (String.Equals(category, "Mouse", StringComparison.OrdinalIgnoreCase)) kind = "mouse";
                        if (String.Equals(category, "Keyboard", StringComparison.OrdinalIgnoreCase)) kind = "keyboard";
                        foreach (string suffix in AudioProfileSuffixes)
                        {
                            if (!name.EndsWith(suffix, StringComparison.OrdinalIgnoreCase)) continue;
                            name = name.Substring(0, name.Length - suffix.Length).TrimEnd();
                            kind = "headset";
                            break;
                        }
                        var reading = Reading(name, percent, kind);
                        if (reading == null) continue;
                        string key = (string)reading["name"];
                        if (ReadProperty(set, ref data, ContainerId, GuidType, buffer) == 16)
                        {
                            var idBytes = new byte[16];
                            Array.Copy(buffer, idBytes, 16);
                            var id = new Guid(idBytes);
                            if (id != Guid.Empty) key = id.ToString("D");
                        }
                        if (!byDevice.ContainsKey(key)) byDevice.Add(key, reading);
                    }
                }
                finally
                {
                    SetupDiDestroyDeviceInfoList(set);
                }
            }
            return byDevice.Values;
        }

        private static string ReadString(IntPtr set, ref DeviceInfo data, DeviceProperty property, byte[] buffer)
        {
            int size = ReadProperty(set, ref data, property, StringType, buffer);
            return size < 2 || size % 2 != 0 ? "" : Encoding.Unicode.GetString(buffer, 0, size).TrimEnd('\0');
        }

        private static int ReadProperty(IntPtr set, ref DeviceInfo data, DeviceProperty property, uint expectedType, byte[] buffer)
        {
            uint type, required;
            return SetupDiGetDevicePropertyW(set, ref data, ref property, out type, buffer, (uint)buffer.Length, out required, 0)
                && type == expectedType && required <= buffer.Length ? (int)required : 0;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct DeviceProperty
        {
            public Guid Format;
            public uint Id;

            internal DeviceProperty(string format, uint id)
            {
                Format = new Guid(format);
                Id = id;
            }
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct DeviceInfo
        {
            public uint Size;
            public Guid Class;
            public uint Instance;
            public IntPtr Reserved;
        }

        [DllImport("setupapi.dll", CharSet = CharSet.Unicode, ExactSpelling = true)]
        private static extern IntPtr SetupDiGetClassDevsW(IntPtr classGuid, string enumerator, IntPtr parent, uint flags);

        [DllImport("setupapi.dll", ExactSpelling = true)]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool SetupDiEnumDeviceInfo(IntPtr set, uint index, ref DeviceInfo device);

        [DllImport("setupapi.dll", ExactSpelling = true)]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool SetupDiGetDevicePropertyW(IntPtr set, ref DeviceInfo device, ref DeviceProperty property,
            out uint type, [Out] byte[] buffer, uint size, out uint required, uint flags);

        [DllImport("setupapi.dll", ExactSpelling = true)]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool SetupDiDestroyDeviceInfoList(IntPtr set);
    }
}

