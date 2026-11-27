using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Security;
using System.Text;
using System.Text.RegularExpressions;
using System.Web.Script.Serialization;

namespace ShiJingClock.Windows
{
    // Reads the optional API of a separately installed MyFinder Device Battery instance.
    internal static class MyFinderBatterySource
    {
        private const int MaximumResponse = 65536;
        private const int TimeoutMilliseconds = 1000;
        private static readonly Regex BearerToken = new Regex(@"\A[0-9a-fA-F]{64}\z", RegexOptions.CultureInvariant);
        private static readonly HashSet<string> DeviceKinds = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
            { "mouse", "keyboard", "headset", "headphone", "controller", "gamepad", "earbuds", "bluetooth" };

        internal static List<Dictionary<string, object>> Read()
        {
            var devices = new List<Dictionary<string, object>>();
            string appData = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            if (String.IsNullOrEmpty(appData)) return devices;
            string session = Path.Combine(appData, "MyFinderDeviceBattery", "api-session.json");
            if (!File.Exists(session)) return devices;

            try
            {
                var json = new JavaScriptSerializer { MaxJsonLength = MaximumResponse, RecursionLimit = 12 };
                Dictionary<string, object> credentials;
                using (var file = File.Open(session, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete))
                    credentials = json.DeserializeObject(ReadLimited(file, 8192)) as Dictionary<string, object>;
                object schema, port, token, host;
                if (credentials == null || !credentials.TryGetValue("schema", out schema) || !Equals(schema, 1) ||
                    !credentials.TryGetValue("host", out host) || !Equals(host, "127.0.0.1") ||
                    !credentials.TryGetValue("port", out port) || !(port is int) || (int)port < 1 || (int)port > 65535 ||
                    !credentials.TryGetValue("token", out token) || !(token is string) || !BearerToken.IsMatch((string)token))
                    return devices;

                // Construct the loopback URL independently of any rpcUrl in the session file.
                var endpoint = new UriBuilder("http", "127.0.0.1", (int)port, "/rpc").Uri;
                var request = (HttpWebRequest)WebRequest.Create(endpoint);
                request.Method = "POST";
                request.ContentType = "application/json";
                request.Proxy = null;
                request.AllowAutoRedirect = false;
                request.KeepAlive = false;
                request.Timeout = TimeoutMilliseconds;
                request.ReadWriteTimeout = TimeoutMilliseconds;
                request.MaximumResponseHeadersLength = 8;
                request.Headers[HttpRequestHeader.Authorization] = "Bearer " + (string)token;
                byte[] query = Encoding.UTF8.GetBytes("{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"getSnapshot\"}");
                request.ContentLength = query.Length;
                using (Stream stream = request.GetRequestStream()) stream.Write(query, 0, query.Length);
                using (var response = (HttpWebResponse)request.GetResponse())
                {
                    if (response.StatusCode != HttpStatusCode.OK || response.ContentLength > MaximumResponse)
                        return devices;
                    using (Stream body = response.GetResponseStream())
                        AddSnapshotDevices(json.DeserializeObject(ReadLimited(body, MaximumResponse)), devices);
                }
            }
            catch (WebException failure)
            {
                if (failure.Response != null) failure.Response.Dispose();
            }
            catch (IOException) { }
            catch (ArgumentException) { }
            catch (InvalidOperationException) { }
            catch (UnauthorizedAccessException) { }
            catch (SecurityException) { }
            return devices;
        }

        private static void AddSnapshotDevices(object snapshot, List<Dictionary<string, object>> devices)
        {
            var envelope = snapshot as Dictionary<string, object>;
            object version, requestId, result, schema, items;
            if (envelope == null || !envelope.TryGetValue("jsonrpc", out version) || !Equals(version, "2.0") ||
                !envelope.TryGetValue("id", out requestId) || !Equals(requestId, 1) ||
                !envelope.TryGetValue("result", out result)) return;
            var payload = result as Dictionary<string, object>;
            if (payload == null || !payload.TryGetValue("schema", out schema) || !Equals(schema, 1) ||
                !payload.TryGetValue("devices", out items) || !(items is object[])) return;

            foreach (object item in (object[])items)
            {
                var source = item as Dictionary<string, object>;
                object name, percent, kind, capability, online, fresh;
                if (source == null || !source.TryGetValue("capability", out capability) || !Equals(capability, "battery") ||
                    !source.TryGetValue("online", out online) || !Equals(online, true) ||
                    !source.TryGetValue("fresh", out fresh) || !Equals(fresh, true) ||
                    !source.TryGetValue("name", out name) || !(name is string) ||
                    !source.TryGetValue("percent", out percent) || !(percent is int)) continue;
                string category = source.TryGetValue("kind", out kind) ? kind as string : null;
                if (category == null || !DeviceKinds.Contains(category)) category = "device";
                var reading = WindowsWirelessBattery.Reading((string)name, (int)percent, category.ToLowerInvariant());
                if (reading != null) devices.Add(reading);
            }
        }

        private static string ReadLimited(Stream stream, int limit)
        {
            var elapsed = Stopwatch.StartNew();
            using (var reader = new StreamReader(stream, Encoding.UTF8))
            {
                var text = new StringBuilder();
                var buffer = new char[4096];
                for (int read; (read = reader.Read(buffer, 0, buffer.Length)) > 0; )
                {
                    if (text.Length + read > limit || elapsed.ElapsedMilliseconds > TimeoutMilliseconds)
                        throw new IOException("Device battery response exceeded its read limit.");
                    text.Append(buffer, 0, read);
                }
                return text.ToString();
            }
        }
    }
}

