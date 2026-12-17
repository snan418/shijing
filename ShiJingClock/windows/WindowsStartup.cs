using System;
using System.IO;
using System.Runtime.InteropServices;
using System.Security;

namespace ShiJingClock.Windows
{
    // A user-visible shortcut. Only a switch change may create, retarget or remove it.
    internal sealed class WindowsStartup
    {
        internal const string Argument = "--startup";
        private readonly string folder, executable;

        internal WindowsStartup(string folder, string executable)
        {
            this.folder = folder;
            this.executable = executable;
        }

        internal string State() { return Access(null); }

        internal string Set(bool enabled)
        {
            var result = Access(enabled);
            return result == "saved" ? State() : result;
        }

        private string Access(bool? enabled)
        {
            if (String.IsNullOrWhiteSpace(folder)) return "error";
            dynamic shell = null, link = null;
            try
            {
                var file = Path.Combine(folder, "时静 ShiJingClock.lnk");
                bool exists = File.Exists(file);
                if (!exists && enabled != true) return "off";
                if (enabled == true) Directory.CreateDirectory(folder);
                Type type = Type.GetTypeFromProgID("WScript.Shell");
                if (type == null) return "error";
                shell = Activator.CreateInstance(type);
                link = shell.CreateShortcut(file);
                if (exists)
                {
                    string target = link.TargetPath;
                    if ((string)link.Arguments != Argument ||
                        !String.Equals(Path.GetFileName(target), Path.GetFileName(executable), StringComparison.OrdinalIgnoreCase))
                        return "conflict";
                    if (enabled == false)
                    {
                        File.Delete(file);
                        return "saved";
                    }
                    if (String.Equals(target, executable, StringComparison.OrdinalIgnoreCase)) return "on";
                    if (!enabled.HasValue) return "moved";
                }
                link.TargetPath = executable;
                link.Arguments = Argument;
                link.WorkingDirectory = Path.GetDirectoryName(executable);
                link.Description = "登录 Windows 时启动时静";
                link.Save();
                return "saved";
            }
            catch (COMException) { return "error"; }
            catch (IOException) { return "error"; }
            catch (UnauthorizedAccessException) { return "error"; }
            catch (SecurityException) { return "error"; }
            catch (ArgumentException) { return "error"; }
            finally
            {
                if (link != null) Marshal.FinalReleaseComObject((object)link);
                if (shell != null) Marshal.FinalReleaseComObject((object)shell);
            }
        }
    }
}
