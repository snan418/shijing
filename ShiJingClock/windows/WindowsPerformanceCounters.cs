using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;

namespace ShiJingClock.Windows
{
    internal sealed class WindowsPerformanceCounters : IDisposable
    {
        private const uint DoubleFormat = 0x00000200;
        private const uint MoreData = 0x800007D2;
        private readonly IntPtr query;

        internal WindowsPerformanceCounters()
        {
            if (PdhOpenQuery(null, UIntPtr.Zero, out query) != 0) query = IntPtr.Zero;
        }

        internal IntPtr Add(string path)
        {
            IntPtr counter;
            return query != IntPtr.Zero && PdhAddEnglishCounter(query, path, UIntPtr.Zero, out counter) == 0
                ? counter : IntPtr.Zero;
        }

        internal void Collect()
        {
            if (query != IntPtr.Zero) PdhCollectQueryData(query);
        }

        internal static double? Value(IntPtr counter)
        {
            if (counter == IntPtr.Zero) return null;
            CounterValue value;
            return PdhGetFormattedCounterValue(counter, DoubleFormat, IntPtr.Zero, out value) == 0
                ? value.AsNumber : null;
        }

        internal static Dictionary<string, double> Instances(IntPtr counter)
        {
            var values = new Dictionary<string, double>(StringComparer.OrdinalIgnoreCase);
            if (counter == IntPtr.Zero) return values;
            uint size = 0, count;
            if (PdhGetFormattedCounterArray(counter, DoubleFormat, ref size, out count, IntPtr.Zero) != MoreData
                || size == 0 || size > 4 * 1024 * 1024) return values;

            IntPtr memory = Marshal.AllocHGlobal((int)size);
            try
            {
                if (PdhGetFormattedCounterArray(counter, DoubleFormat, ref size, out count, memory) != 0)
                    return values;
                int itemSize = Marshal.SizeOf(typeof(CounterItem));
                for (int i = 0; i < count && i < size / itemSize; i++)
                {
                    var item = (CounterItem)Marshal.PtrToStructure(IntPtr.Add(memory, i * itemSize), typeof(CounterItem));
                    string name = Marshal.PtrToStringUni(item.Name);
                    double? value = item.Value.AsNumber;
                    if (name != null && value.HasValue) values[name] = value.Value;
                }
            }
            finally { Marshal.FreeHGlobal(memory); }
            return values;
        }

        public void Dispose()
        {
            if (query != IntPtr.Zero) PdhCloseQuery(query);
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct CounterValue
        {
            public uint Status;
            public double Double;

            internal double? AsNumber
            {
                get { return Status <= 1 && !double.IsNaN(Double) && !double.IsInfinity(Double) ? Double : (double?)null; }
            }
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct CounterItem
        {
            public IntPtr Name;
            public CounterValue Value;
        }

        [DllImport("pdh.dll", CharSet = CharSet.Unicode, EntryPoint = "PdhOpenQueryW")]
        private static extern uint PdhOpenQuery(string source, UIntPtr userData, out IntPtr query);

        [DllImport("pdh.dll", CharSet = CharSet.Unicode, EntryPoint = "PdhAddEnglishCounterW")]
        private static extern uint PdhAddEnglishCounter(IntPtr query, string path, UIntPtr userData, out IntPtr counter);

        [DllImport("pdh.dll")]
        private static extern uint PdhCollectQueryData(IntPtr query);

        [DllImport("pdh.dll")]
        private static extern uint PdhGetFormattedCounterValue(IntPtr counter, uint format, IntPtr type, out CounterValue value);

        [DllImport("pdh.dll", CharSet = CharSet.Unicode, EntryPoint = "PdhGetFormattedCounterArrayW")]
        private static extern uint PdhGetFormattedCounterArray(
            IntPtr counter, uint format, ref uint size, out uint count, IntPtr items);

        [DllImport("pdh.dll")]
        private static extern uint PdhCloseQuery(IntPtr query);
    }

    internal sealed class WindowsGraphicsAdapter
    {
        private static readonly Guid FactoryId = new Guid("770AAE78-F26F-4DBA-A829-253C83D1B387");
        private const uint SoftwareAdapter = 2;
        internal readonly string Key;
        internal readonly string Name;
        internal readonly ulong DedicatedBytes;

        private WindowsGraphicsAdapter(AdapterDescription description)
        {
            Key = description.Id.High.ToString("x8") + ":" + description.Id.Low.ToString("x8");
            Name = description.Description;
            DedicatedBytes = description.DedicatedVideoMemory.ToUInt64();
        }

        internal static List<WindowsGraphicsAdapter> Discover()
        {
            var adapters = new List<WindowsGraphicsAdapter>();
            Guid factoryId = FactoryId;
            IntPtr factory;
            if (CreateDXGIFactory1(ref factoryId, out factory) < 0 || factory == IntPtr.Zero)
                return adapters;
            try
            {
                // EnumAdapters1 is the first method appended to IDXGIFactory by IDXGIFactory1.
                var enumerate = (EnumAdapters1)Method(factory, 12, typeof(EnumAdapters1));
                for (uint index = 0; index < 16; index++)
                {
                    IntPtr adapter;
                    if (enumerate(factory, index, out adapter) < 0 || adapter == IntPtr.Zero) break;
                    try
                    {
                        // GetDesc1 is the first method appended to IDXGIAdapter by IDXGIAdapter1.
                        var describe = (GetDesc1)Method(adapter, 10, typeof(GetDesc1));
                        AdapterDescription description;
                        if (describe(adapter, out description) >= 0 && (description.Flags & SoftwareAdapter) == 0)
                            adapters.Add(new WindowsGraphicsAdapter(description));
                    }
                    finally { Marshal.Release(adapter); }
                }
            }
            finally { Marshal.Release(factory); }
            return adapters;
        }

        private static Delegate Method(IntPtr instance, int index, Type type)
        {
            return Marshal.GetDelegateForFunctionPointer(Marshal.ReadIntPtr(Marshal.ReadIntPtr(instance), index * IntPtr.Size), type);
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct Luid
        {
            public uint Low;
            public int High;
        }

        [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
        private struct AdapterDescription
        {
            [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 128)]
            public string Description;
            public uint Vendor, Device, SubSystem, Revision;
            public UIntPtr DedicatedVideoMemory, DedicatedSystemMemory, SharedSystemMemory;
            public Luid Id;
            public uint Flags;
        }

        [UnmanagedFunctionPointer(CallingConvention.StdCall)]
        private delegate int EnumAdapters1(IntPtr factory, uint index, out IntPtr adapter);

        [UnmanagedFunctionPointer(CallingConvention.StdCall)]
        private delegate int GetDesc1(IntPtr adapter, out AdapterDescription description);

        [DllImport("dxgi.dll")]
        private static extern int CreateDXGIFactory1(ref Guid factoryId, out IntPtr factory);
    }

    // Read optional GPU sensors from the locally installed NVIDIA driver. Restrict DLL
    // lookup to System32 so neither the app directory nor PATH can supply this module.
    internal sealed class NvidiaPerformance : IDisposable
    {
        private const uint SearchSystem32 = 0x00000800;
        private readonly IntPtr module;
        private readonly SimpleCall shutdown;
        private readonly DeviceCount count;
        private readonly DeviceByIndex device;
        private readonly DeviceName name;
        private readonly DeviceValueWithType temperature, clock;
        private readonly DeviceValue power, fan;
        private readonly DeviceUtilization utilization;
        private readonly DeviceMemory memory;

        private NvidiaPerformance(IntPtr module)
        {
            this.module = module;
            shutdown = Function<SimpleCall>("nvmlShutdown");
            count = Function<DeviceCount>("nvmlDeviceGetCount_v2");
            device = Function<DeviceByIndex>("nvmlDeviceGetHandleByIndex_v2");
            name = Function<DeviceName>("nvmlDeviceGetName");
            temperature = Function<DeviceValueWithType>("nvmlDeviceGetTemperature");
            clock = Function<DeviceValueWithType>("nvmlDeviceGetClockInfo");
            power = Function<DeviceValue>("nvmlDeviceGetPowerUsage");
            fan = Function<DeviceValue>("nvmlDeviceGetFanSpeed");
            utilization = Function<DeviceUtilization>("nvmlDeviceGetUtilizationRates");
            memory = Function<DeviceMemory>("nvmlDeviceGetMemoryInfo");
        }

        internal static NvidiaPerformance Open()
        {
            IntPtr module = LoadLibraryEx("nvml.dll", IntPtr.Zero, SearchSystem32);
            if (module == IntPtr.Zero) return null;
            bool ready = false;
            try
            {
                var reader = new NvidiaPerformance(module);
                var initialize = reader.Function<SimpleCall>("nvmlInit_v2");
                ready = reader.shutdown != null && reader.count != null && reader.device != null &&
                    reader.name != null && initialize != null && initialize() == 0;
                return ready ? reader : null;
            }
            finally
            {
                if (!ready) FreeLibrary(module);
            }
        }

        internal List<Reading> Read()
        {
            var readings = new List<Reading>();
            uint available;
            if (count(out available) != 0) return readings;
            for (uint i = 0; i < available && i < 8; i++)
            {
                IntPtr handle;
                if (device(i, out handle) != 0) continue;
                var label = new StringBuilder(128);
                if (name(handle, label, (uint)label.Capacity) != 0 || label.Length == 0) continue;
                var value = new Reading { Name = label.ToString() };
                uint sensor;
                if (temperature != null && temperature(handle, 0, out sensor) == 0) value.Temperature = sensor;
                if (clock != null && clock(handle, 0, out sensor) == 0) value.FrequencyMhz = sensor;
                if (power != null && power(handle, out sensor) == 0) value.PowerWatts = sensor / 1000.0;
                if (fan != null && fan(handle, out sensor) == 0) value.FanPercent = sensor;
                Utilization usage;
                if (utilization != null && utilization(handle, out usage) == 0) value.Percent = usage.Gpu;
                Memory bytes;
                if (memory != null && memory(handle, out bytes) == 0 && bytes.Used <= bytes.Total)
                {
                    value.UsedBytes = bytes.Used;
                    value.TotalBytes = bytes.Total;
                }
                readings.Add(value);
            }
            return readings;
        }

        public void Dispose()
        {
            shutdown();
            FreeLibrary(module);
        }

        private T Function<T>(string name) where T : class
        {
            IntPtr address = GetProcAddress(module, name);
            return address == IntPtr.Zero ? null : Marshal.GetDelegateForFunctionPointer(address, typeof(T)) as T;
        }

        internal sealed class Reading
        {
            internal string Name;
            internal double? Temperature, PowerWatts, FrequencyMhz, FanPercent, Percent, UsedBytes, TotalBytes;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct Utilization
        {
            public uint Gpu, Memory;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct Memory
        {
            public ulong Total, Free, Used;
        }

        [UnmanagedFunctionPointer(CallingConvention.Cdecl)]
        private delegate int SimpleCall();

        [UnmanagedFunctionPointer(CallingConvention.Cdecl)]
        private delegate int DeviceCount(out uint value);

        [UnmanagedFunctionPointer(CallingConvention.Cdecl)]
        private delegate int DeviceByIndex(uint index, out IntPtr value);

        [UnmanagedFunctionPointer(CallingConvention.Cdecl, CharSet = CharSet.Ansi)]
        private delegate int DeviceName(IntPtr handle, StringBuilder value, uint capacity);

        [UnmanagedFunctionPointer(CallingConvention.Cdecl)]
        private delegate int DeviceValue(IntPtr handle, out uint value);

        [UnmanagedFunctionPointer(CallingConvention.Cdecl)]
        private delegate int DeviceValueWithType(IntPtr handle, uint kind, out uint value);

        [UnmanagedFunctionPointer(CallingConvention.Cdecl)]
        private delegate int DeviceUtilization(IntPtr handle, out Utilization value);

        [UnmanagedFunctionPointer(CallingConvention.Cdecl)]
        private delegate int DeviceMemory(IntPtr handle, out Memory value);

        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, EntryPoint = "LoadLibraryExW")]
        private static extern IntPtr LoadLibraryEx(string file, IntPtr reserved, uint flags);

        [DllImport("kernel32.dll", CharSet = CharSet.Ansi, ExactSpelling = true)]
        private static extern IntPtr GetProcAddress(IntPtr module, string name);

        [DllImport("kernel32.dll")]
        private static extern bool FreeLibrary(IntPtr module);
    }
}
