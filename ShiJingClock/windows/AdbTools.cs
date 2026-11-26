using System;
using System.IO;
using System.IO.Compression;
using System.Net;
using System.Security.Cryptography;

namespace ShiJingClock.Windows
{
    internal static class AdbTools
    {
        private const string Url = "https://dl.google.com/android/repository/platform-tools_r37.0.3-win.zip";
        private const string Sha256 = "89D108360A3BF2924D3BEA837239EDACCC22FD6FF5BEFD3787C4348A9FE4F09D";
        private const int DownloadLimit = 32 * 1024 * 1024;
        private static readonly string[] Files = {
            "AdbWinApi.dll", "AdbWinUsbApi.dll", "NOTICE.txt", "source.properties", "adb.exe"
        };

        internal static string ManagedFolder
        {
            get
            {
                return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                    "ShiJingClock", "platform-tools-37.0.3");
            }
        }

        internal static string Install()
        {
            if (Ready(ManagedFolder)) return Path.Combine(ManagedFolder, "adb.exe");
            var request = (HttpWebRequest)WebRequest.Create(Url);
            request.AllowAutoRedirect = false;
            request.Timeout = 25000;
            request.ReadWriteTimeout = 25000;
            using (var response = (HttpWebResponse)request.GetResponse())
            using (var input = response.GetResponseStream())
            using (var archive = new MemoryStream())
            {
                if (response.StatusCode != HttpStatusCode.OK || response.ContentLength > DownloadLimit)
                    throw new IOException("Google 返回的 ADB 安装包无效。");
                var buffer = new byte[65536];
                int count;
                while ((count = input.Read(buffer, 0, buffer.Length)) != 0)
                {
                    if (archive.Length + count > DownloadLimit) throw new IOException("ADB 安装包过大。");
                    archive.Write(buffer, 0, count);
                }
                return InstallArchive(archive, ManagedFolder);
            }
        }

        private static bool Ready(string folder)
        {
            return Array.TrueForAll(Files, name => File.Exists(Path.Combine(folder, name)));
        }

        internal static string InstallArchive(Stream archive, string folder)
        {
            archive.Position = 0;
            using (var digest = SHA256.Create())
            {
                string actual = BitConverter.ToString(digest.ComputeHash(archive)).Replace("-", "");
                if (actual != Sha256) throw new InvalidDataException("ADB 安装包的 SHA-256 校验失败。");
            }
            archive.Position = 0;
            if (Ready(folder)) return Path.Combine(folder, "adb.exe");
            string staged = folder + "-" + Guid.NewGuid().ToString("N");
            Directory.CreateDirectory(staged);
            try
            {
                using (var zip = new ZipArchive(archive, ZipArchiveMode.Read, true))
                    foreach (string name in Files)
                    {
                        var entry = zip.GetEntry("platform-tools/" + name);
                        if (entry == null || entry.Length <= 0 || entry.Length > DownloadLimit)
                            throw new InvalidDataException("ADB 安装包缺少必需的文件。");
                        using (var input = entry.Open())
                        using (var output = File.Create(Path.Combine(staged, name))) input.CopyTo(output);
                    }
                Directory.CreateDirectory(folder);
                foreach (string name in Files)
                    File.Copy(Path.Combine(staged, name), Path.Combine(folder, name), true);
                return Path.Combine(folder, "adb.exe");
            }
            finally { Directory.Delete(staged, true); }
        }
    }
}
