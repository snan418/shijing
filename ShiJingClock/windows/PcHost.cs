using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.NetworkInformation;
using System.Net.Sockets;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Web.Script.Serialization;

namespace ShiJingClock.Windows
{
    internal sealed class PcSnapshot
    {
        internal readonly string Status;
        internal readonly string Message;
        internal readonly Dictionary<string, object> Sample;

        internal PcSnapshot(string status, string message, Dictionary<string, object> sample = null)
        {
            Status = status;
            Message = message;
            Sample = sample;
        }

        internal byte[] Serialize()
        {
            var response = new Dictionary<string, object> { { "status", Status } };
            if (Sample != null) response.Add("sample", Sample);
            if (!string.IsNullOrEmpty(Message)) response.Add("message", Message);
            return Encoding.UTF8.GetBytes(new JavaScriptSerializer().Serialize(response));
        }
    }

    // The desktop display and both phone transports share the same allow-listed snapshot.
    internal sealed class PcHost : IDisposable
    {
        private const int UsbPort = 38765;
        private const int WifiPort = 38766;
        private readonly object lifetime = new object();
        private readonly object snapshotGate = new object();
        private readonly Stopwatch clock = Stopwatch.StartNew();
        private readonly Func<PcSnapshot> fetch;
        private readonly WindowsMetrics nativeMetrics;
        private long nextFetch;
        private PcSnapshot cached;
        private PcRelay usb;
        private PcRelay wifi;
        private UsbSession usbSession;
        private Thread endingUsbSession;
        private WifiIdentity identity;
        private volatile bool disposed;
        private string wifiStatus = "Wi-Fi 分享已关闭";

        internal PcHost()
        {
            nativeMetrics = new WindowsMetrics();
            fetch = nativeMetrics.Read;
        }

        internal PcHost(Func<PcSnapshot> fetchSnapshot)
        {
            fetch = fetchSnapshot;
        }

        internal void SetForegroundFrameTracking(bool enabled)
        {
            if (nativeMetrics != null && !disposed) nativeMetrics.SetForegroundFrameTracking(enabled);
        }

        internal PcSnapshot GetSnapshot()
        {
            lock (snapshotGate)
            {
                if (disposed) return cached ?? new PcSnapshot("waiting", "性能检测已停止。");
                if (cached == null || clock.ElapsedMilliseconds >= nextFetch)
                {
                    try
                    {
                        cached = fetch() ?? new PcSnapshot("waiting", "等待 Windows 性能数据。");
                    }
                    catch (Exception error)
                    {
                        Debug.WriteLine("Windows metric sample failed: " + error.GetType().Name);
                        cached = new PcSnapshot("waiting", "暂时无法读取 Windows 性能数据，正在重试。");
                    }
                    nextFetch = clock.ElapsedMilliseconds + 1000;
                }
                return cached;
            }
        }

        internal string UsbStatus
        {
            get { lock (lifetime) return usbSession == null ? "USB 分享已关闭" : usbSession.Status; }
        }

        internal string WifiStatus
        {
            get { lock (lifetime) return wifiStatus; }
        }

        internal static string[] PrivateAddresses()
        {
            var found = new SortedSet<string>(StringComparer.Ordinal);
            foreach (NetworkInterface adapter in NetworkInterface.GetAllNetworkInterfaces())
            {
                if (adapter.OperationalStatus != OperationalStatus.Up) continue;
                foreach (UnicastIPAddressInformation unicast in adapter.GetIPProperties().UnicastAddresses)
                {
                    if (IsPrivate(unicast.Address)) found.Add(unicast.Address.ToString());
                }
            }
            return found.ToArray();
        }

        private static bool IsPrivate(IPAddress address)
        {
            if (address.AddressFamily != AddressFamily.InterNetwork) return false;
            byte[] octets = address.GetAddressBytes();
            return octets[0] == 10 ||
                (octets[0] == 172 && octets[1] >= 16 && octets[1] <= 31) ||
                (octets[0] == 192 && octets[1] == 168);
        }

        internal string StartWifi(string ipv4)
        {
            lock (lifetime)
            {
                if (disposed) throw new ObjectDisposedException("PcHost");
                if (wifi != null) throw new InvalidOperationException("请先关闭现有的 Wi-Fi 分享。");
                if (!PrivateAddresses().Contains(ipv4))
                    throw new ArgumentException("请选择此电脑已连接的局域网 IPv4 地址。");

                if (identity == null) identity = WifiIdentity.Load();
                try
                {
                    wifi = new PcRelay(IPAddress.Parse(ipv4), WifiPort, identity.Code, identity.Certificate, GetSnapshot);
                }
                catch (SocketException error)
                {
                    throw new IOException("无法监听所选地址的 38766 端口，请检查网络和端口占用。", error);
                }
                wifiStatus = "Wi-Fi 分享中 · " + ipv4 + ":" + WifiPort;
                return "SHIJING1:" + ipv4 + ":" + identity.Fingerprint + ":" + identity.Code;
            }
        }

        internal void StopWifi()
        {
            lock (lifetime)
            {
                if (wifi != null) wifi.Dispose();
                wifi = null;
                wifiStatus = "Wi-Fi 分享已关闭";
            }
        }

        internal void StartUsb(string pairingCode, string adbPath)
        {
            lock (lifetime)
            {
                if (disposed) throw new ObjectDisposedException("PcHost");
                if (usb != null) throw new InvalidOperationException("请先关闭现有的 USB 分享。");
                if (endingUsbSession != null && endingUsbSession.IsAlive)
                    throw new InvalidOperationException("上一条 USB 连接正在关闭，请稍后重试。");
                string code = (pairingCode ?? "").Trim().ToLowerInvariant();
                if (!Regex.IsMatch(code, @"\A[0-9a-f]{32}\z"))
                    throw new ArgumentException("请输入手机显示的 32 位 USB 配对码。");
                string adb = UsbSession.FindAdb(adbPath);
                try
                {
                    usb = new PcRelay(IPAddress.Loopback, UsbPort, code, null, GetSnapshot);
                }
                catch (SocketException error)
                {
                    throw new IOException("本机 38765 端口已被占用，请先关闭其他 USB 桥接。", error);
                }
                usbSession = new UsbSession(adb);
            }
        }

        internal void StopUsb()
        {
            lock (lifetime)
            {
                if (usb != null) usb.Dispose();
                usb = null;
                if (usbSession == null) return;
                endingUsbSession = usbSession.Stop();
                usbSession = null;
            }
        }

        public void Dispose()
        {
            Thread pending;
            lock (lifetime)
            {
                if (disposed) return;
                disposed = true;
                StopUsb();
                StopWifi();
                if (identity != null) identity.Dispose();
                pending = endingUsbSession;
            }
            if (pending != null) pending.Join(1800);
            lock (snapshotGate)
            {
                if (nativeMetrics != null) nativeMetrics.Dispose();
            }
        }
    }
}
