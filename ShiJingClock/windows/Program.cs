using System.Security.Principal;
using System.Reflection;
using System.Runtime.Versioning;
using System.Threading;
using System.Windows.Forms;

[assembly: AssemblyTitle("时静")]
[assembly: AssemblyDescription("时静 Windows 桌面时钟")]
[assembly: AssemblyProduct("ShiJingClock")]
[assembly: AssemblyVersion("1.8.6.0")]
[assembly: AssemblyFileVersion("1.8.6.0")]
[assembly: AssemblyInformationalVersion("1.8.6")]
[assembly: TargetFramework(".NETFramework,Version=v4.8")]

namespace ShiJingClock.Windows
{
    internal static class Program
    {
        [System.STAThread]
        private static void Main()
        {
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            bool firstInstance;
            string identity = WindowsIdentity.GetCurrent().User.Value;
            using (var instance = new Mutex(true, @"Local\ShiJingClock." + identity, out firstInstance))
            {
                if (firstInstance) Application.Run(new WebShellForm());
                else MessageBox.Show("时静已在运行，可以从系统托盘打开。", "时静",
                    MessageBoxButtons.OK, MessageBoxIcon.Information);
            }
        }
    }
}
