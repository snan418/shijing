using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Net.Security;
using System.Net.Sockets;
using System.Security.Authentication;
using System.Security.Cryptography;
using System.Security.Cryptography.X509Certificates;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;

namespace ShiJingClock.Windows
{
    internal sealed class PcRelay : IDisposable
    {
        private static readonly Regex NoncePattern = new Regex(@"\A[0-9a-f]{32}\z");
        private static readonly Regex ProofPattern = new Regex(@"\A[0-9a-f]{64}\z");
        private readonly object gate = new object();
        private readonly TcpListener listener;
        private readonly X509Certificate2 certificate;
        private readonly byte[] key;
        private readonly Func<PcSnapshot> snapshot;
        private readonly Queue<string> nonceOrder = new Queue<string>();
        private readonly HashSet<string> nonces = new HashSet<string>(StringComparer.Ordinal);
        private readonly HashSet<TcpClient> clients = new HashSet<TcpClient>();
        private bool stopped;

        internal PcRelay(IPAddress address, int port, string code, X509Certificate2 certificate, Func<PcSnapshot> snapshot)
        {
            this.certificate = certificate;
            this.snapshot = snapshot;
            key = Encoding.ASCII.GetBytes(code);
            listener = new TcpListener(address, port) { ExclusiveAddressUse = true };
            listener.Start(8);
            new Thread(Accept) { IsBackground = true, Name = "ShiJing performance listener" }.Start();
        }

        internal int Port { get { return ((IPEndPoint)listener.LocalEndpoint).Port; } }

        private void Accept()
        {
            while (true)
            {
                TcpClient client;
                try { client = listener.AcceptTcpClient(); }
                catch (SocketException) { return; }
                catch (InvalidOperationException) { return; }
                lock (gate)
                {
                    if (stopped || clients.Count >= 8)
                    {
                        client.Close();
                        if (stopped) return;
                        continue;
                    }
                    clients.Add(client);
                }
                ThreadPool.QueueUserWorkItem(Serve, client);
            }
        }

        private void Serve(object state)
        {
            var client = (TcpClient)state;
            try
            {
                client.ReceiveTimeout = 3500;
                client.SendTimeout = 3500;
                using (NetworkStream network = client.GetStream())
                {
                    if (certificate == null)
                        ServeRequest(network);
                    else
                    {
                        using (var tls = new SslStream(network, false))
                        {
                            tls.AuthenticateAsServer(certificate, false, SslProtocols.Tls12, false);
                            ServeRequest(tls);
                        }
                    }
                }
            }
            catch (Exception error)
            {
                if (!(error is AuthenticationException) && !(error is IOException) && !(error is SocketException) &&
                    !(error is InvalidOperationException) && !(error is CryptographicException)) throw;
            }
            finally
            {
                client.Close();
                lock (gate) clients.Remove(client);
            }
        }

        private void ServeRequest(Stream stream)
        {
            string headers = ReadHeaders(stream);
            if (headers == null) return;
            string[] lines = headers.Split(new[] { "\r\n" }, StringSplitOptions.None);
            if (lines[0] != "GET /v1/performance HTTP/1.1" && lines[0] != "GET /v1/performance HTTP/1.0")
            {
                Respond(stream, "404 Not Found", new byte[0]);
                return;
            }
            var fields = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
            for (int i = 1; i < lines.Length; i++)
            {
                int colon = lines[i].IndexOf(':');
                if (colon <= 0)
                {
                    Respond(stream, "400 Bad Request", new byte[0]);
                    return;
                }
                string name = lines[i].Substring(0, colon);
                if (fields.ContainsKey(name))
                {
                    Respond(stream, "400 Bad Request", new byte[0]);
                    return;
                }
                fields.Add(name, lines[i].Substring(colon + 1).Trim());
            }
            string nonce, proof;
            if (!fields.TryGetValue("X-Shijing-Nonce", out nonce) || !fields.TryGetValue("X-Shijing-Proof", out proof) ||
                !NoncePattern.IsMatch(nonce) || !ProofPattern.IsMatch(proof) ||
                !EqualHex(proof, Sign("request:" + nonce, null)) || !AcceptNonce(nonce))
            {
                Respond(stream, "403 Forbidden", new byte[0]);
                return;
            }
            byte[] body = snapshot().Serialize();
            Respond(stream, "200 OK", body, Sign("response:" + nonce + "\n", body));
        }

        private bool AcceptNonce(string nonce)
        {
            lock (gate)
            {
                if (stopped || !nonces.Add(nonce)) return false;
                nonceOrder.Enqueue(nonce);
                if (nonceOrder.Count > 1024) nonces.Remove(nonceOrder.Dequeue());
                return true;
            }
        }

        private static string ReadHeaders(Stream stream)
        {
            const int limit = 8192;
            byte[] bytes = new byte[limit];
            int read = 0;
            var timer = Stopwatch.StartNew();
            while (read < limit && timer.ElapsedMilliseconds <= 4000)
            {
                int count = stream.Read(bytes, read, Math.Min(limit - read, 1024));
                if (count == 0) break;
                for (int i = Math.Max(0, read - 3); i + 3 < read + count; i++)
                {
                    if (bytes[i] == 13 && bytes[i + 1] == 10 && bytes[i + 2] == 13 && bytes[i + 3] == 10)
                        return Encoding.ASCII.GetString(bytes, 0, i);
                }
                read += count;
            }
            return null;
        }

        private string Sign(string prefix, byte[] body)
        {
            byte[] text = Encoding.ASCII.GetBytes(prefix);
            using (var mac = new HMACSHA256(key))
            {
                if (body == null) return Hex(mac.ComputeHash(text));
                mac.TransformBlock(text, 0, text.Length, text, 0);
                mac.TransformFinalBlock(body, 0, body.Length);
                return Hex(mac.Hash);
            }
        }

        internal static string Hex(byte[] bytes)
        {
            const string alphabet = "0123456789abcdef";
            var text = new char[bytes.Length * 2];
            for (int i = 0; i < bytes.Length; i++)
            {
                text[2 * i] = alphabet[bytes[i] >> 4];
                text[2 * i + 1] = alphabet[bytes[i] & 15];
            }
            return new string(text);
        }

        private static bool EqualHex(string left, string right)
        {
            if (left.Length != right.Length) return false;
            int difference = 0;
            for (int i = 0; i < left.Length; i++) difference |= left[i] ^ right[i];
            return difference == 0;
        }

        private static void Respond(Stream stream, string status, byte[] body, string signature = null)
        {
            string header = "HTTP/1.1 " + status + "\r\nConnection: close\r\nCache-Control: no-store\r\n" +
                "Content-Type: application/json; charset=utf-8\r\nContent-Length: " + body.Length + "\r\n";
            if (signature != null) header += "X-Shijing-Signature: " + signature + "\r\n";
            byte[] bytes = Encoding.ASCII.GetBytes(header + "\r\n");
            stream.Write(bytes, 0, bytes.Length);
            stream.Write(body, 0, body.Length);
            stream.Flush();
        }

        public void Dispose()
        {
            lock (gate)
            {
                if (stopped) return;
                stopped = true;
                listener.Stop();
                foreach (TcpClient client in clients) client.Close();
            }
        }
    }

    internal sealed class WifiIdentity : IDisposable
    {
        private static readonly byte[] Scope = Encoding.UTF8.GetBytes("ShiJingClock.WiFi.v1");
        private const string KeyName = "ShiJingClock.WiFi.v1";
        internal readonly X509Certificate2 Certificate;
        internal readonly string Code;
        internal readonly string Fingerprint;

        private WifiIdentity(X509Certificate2 certificate, string code)
        {
            Certificate = certificate;
            Code = code;
            using (SHA256 hash = SHA256.Create())
                Fingerprint = PcRelay.Hex(hash.ComputeHash(certificate.RawData));
        }

        internal static WifiIdentity Load()
        {
            string data = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            return Load(Path.Combine(data, "ShiJingClock", "PhoneBoxWifi"), KeyName);
        }

        internal static WifiIdentity Load(string folder, string keyName)
        {
            using (var mutex = new Mutex(false, @"Local\" + keyName))
            {
                try { mutex.WaitOne(); }
                catch (AbandonedMutexException) { }
                try
                {
                    Directory.CreateDirectory(folder);
                    string file = Path.Combine(folder, "identity.dat");
                    using (var key = OpenKey(keyName))
                    using (var rsa = new RSACng(key))
                    {
                        WifiIdentity existing = LoadSaved(file, rsa);
                        if (existing != null) return existing;
                        byte[] random = new byte[16];
                        using (RandomNumberGenerator generator = RandomNumberGenerator.Create())
                            generator.GetBytes(random);
                        var request = new CertificateRequest("CN=ShiJingClock Wi-Fi", rsa,
                            HashAlgorithmName.SHA256, RSASignaturePadding.Pkcs1);
                        request.CertificateExtensions.Add(new X509KeyUsageExtension(
                            X509KeyUsageFlags.DigitalSignature | X509KeyUsageFlags.KeyEncipherment, true));
                        var usages = new OidCollection { new Oid("1.3.6.1.5.5.7.3.1") };
                        request.CertificateExtensions.Add(new X509EnhancedKeyUsageExtension(usages, false));
                        DateTimeOffset now = DateTimeOffset.UtcNow;
                        var certificate = request.CreateSelfSigned(now.AddDays(-1), now.AddYears(5));
                        string code = PcRelay.Hex(random);
                        try
                        {
                            Store(file, code, certificate.RawData);
                            return new WifiIdentity(certificate, code);
                        }
                        catch
                        {
                            certificate.Dispose();
                            throw;
                        }
                    }
                }
                finally { mutex.ReleaseMutex(); }
            }
        }

        private static CngKey OpenKey(string name)
        {
            if (CngKey.Exists(name)) return CngKey.Open(name);
            var settings = new CngKeyCreationParameters
            {
                KeyUsage = CngKeyUsages.Signing | CngKeyUsages.Decryption
            };
            settings.Parameters.Add(new CngProperty("Length", BitConverter.GetBytes(2048), CngPropertyOptions.None));
            return CngKey.Create(CngAlgorithm.Rsa, name, settings);
        }

        private static WifiIdentity LoadSaved(string file, RSA rsa)
        {
            if (!File.Exists(file) || new FileInfo(file).Length > 16384) return null;
            try
            {
                byte[] plain = ProtectedData.Unprotect(File.ReadAllBytes(file), Scope, DataProtectionScope.CurrentUser);
                if (plain.Length <= 32 || plain.Length > 8192) return null;
                string code = Encoding.ASCII.GetString(plain, 0, 32);
                if (!Regex.IsMatch(code, @"\A[0-9a-f]{32}\z")) return null;
                byte[] der = new byte[plain.Length - 32];
                Buffer.BlockCopy(plain, 32, der, 0, der.Length);
                using (var certificate = new X509Certificate2(der))
                {
                    if (certificate.NotAfter.ToUniversalTime() < DateTime.UtcNow.AddDays(1)) return null;
                    return new WifiIdentity(RSACertificateExtensions.CopyWithPrivateKey(certificate, rsa), code);
                }
            }
            catch (CryptographicException) { return null; }
            catch (ArgumentException) { return null; }
        }

        private static void Store(string file, string code, byte[] der)
        {
            byte[] plain = new byte[32 + der.Length];
            Encoding.ASCII.GetBytes(code, 0, 32, plain, 0);
            Buffer.BlockCopy(der, 0, plain, 32, der.Length);
            byte[] encrypted = ProtectedData.Protect(plain, Scope, DataProtectionScope.CurrentUser);
            string temp = file + "." + Guid.NewGuid().ToString("N") + ".tmp";
            try
            {
                File.WriteAllBytes(temp, encrypted);
                if (File.Exists(file)) File.Replace(temp, file, null);
                else File.Move(temp, file);
            }
            finally
            {
                if (File.Exists(temp)) File.Delete(temp);
            }
        }

        public void Dispose() { Certificate.Dispose(); }
    }
}
