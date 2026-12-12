using System;
using System.IO;
using System.Security.Principal;

namespace ShiJingClock.Windows
{
    internal static class AppStorage
    {
        internal static readonly string Root = FindRoot(AppDomain.CurrentDomain.BaseDirectory);

        internal static string FindRoot(string executableDirectory)
        {
            // A provisioned workspace keeps private state outside all versioned builds.
            // Other installations continue using the user's existing app profile.
            for (var dir = new DirectoryInfo(executableDirectory); dir != null; dir = dir.Parent)
            {
                if (dir.Parent == null || !dir.Name.Equals("outputs", StringComparison.OrdinalIgnoreCase))
                    continue;
                var workspace = dir.Parent.FullName;
                if (!File.Exists(Path.Combine(workspace, "Build-ShiJing.ps1"))) continue;
                using (var user = WindowsIdentity.GetCurrent())
                {
                    var folder = Path.Combine(workspace, "本机数据", user.User.Value);
                    if (Directory.Exists(folder)) return folder;
                }
            }
            return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "ShiJingClock");
        }
    }
}
