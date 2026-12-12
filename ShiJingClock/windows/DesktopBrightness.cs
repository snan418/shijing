using System;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Windows.Forms;

namespace ShiJingClock.Windows
{
    // UI-thread service. The bridge owns its lifetime, the web view owns presentation.
    internal sealed class DesktopBrightness : IDisposable
    {
        private readonly Timer dimmer = new Timer { Interval = 2000 };
        private readonly Action<int> publish;
        private bool automaticBrightness;
        private int manualBrightness = 100;
        private object lightSensor;
        private MethodInfo readLight;
        private PropertyInfo illuminance;
        private bool checkedForLightSensor;

        internal DesktopBrightness(Action<int> publish)
        {
            this.publish = publish;
            dimmer.Tick += delegate { ApplyBrightness(); };
        }

        internal void Configure(int value, bool automatic)
        {
            manualBrightness = Math.Max(10, Math.Min(value, 100));
            automaticBrightness = automatic;
            if (automatic && !checkedForLightSensor)
            {
                checkedForLightSensor = true;
                try
                {
                    Type sensorType = Type.GetType("Windows.Devices.Sensors.LightSensor, Windows, ContentType=WindowsRuntime", false);
                    if (sensorType != null)
                    {
                        readLight = sensorType.GetMethod("GetCurrentReading");
                        if (readLight != null)
                        {
                            illuminance = readLight.ReturnType.GetProperty("IlluminanceInLux");
                            if (illuminance != null) lightSensor = sensorType.GetMethod("GetDefault").Invoke(null, null);
                        }
                    }
                }
                catch (TargetInvocationException) { }
                catch (COMException) { }
            }
            dimmer.Enabled = automatic && lightSensor != null;
            ApplyBrightness();
        }

        private void ApplyBrightness()
        {
            int level = manualBrightness;
            if (automaticBrightness && lightSensor != null)
            {
                try
                {
                    object reading = readLight.Invoke(lightSensor, null);
                    if (reading != null)
                    {
                        float lux = Convert.ToSingle(illuminance.GetValue(reading));
                        if (!Single.IsNaN(lux) && lux >= 0)
                            level = (int)Math.Round(100 * Math.Min(1, 0.10 + 0.9 * Math.Log10(1 + lux) / 3.4));
                    }
                }
                catch (TargetInvocationException) { }
            }
            publish(level);
        }

        public void Dispose() { dimmer.Dispose(); }
    }
}
