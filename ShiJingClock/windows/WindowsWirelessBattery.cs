using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Linq;
using System.Threading;

namespace ShiJingClock.Windows
{
    internal sealed class WindowsWirelessBattery
    {
        private const int ScanInterval = 60000;
        private const int MaximumDevices = 16;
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
                cached = BatteryHubBatterySource.Read()
                    .OrderBy(device => (string)device["name"], StringComparer.CurrentCultureIgnoreCase)
                    .Take(MaximumDevices).ToArray();
            }
            catch (Exception error)
            {
                cached = NoDevices;
                Debug.WriteLine("BatteryHub read failed: " + error.GetType().Name);
            }
            finally
            {
                Interlocked.Exchange(ref scanning, 0);
            }
        }
    }
}
