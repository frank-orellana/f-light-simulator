using System;
using System.Globalization;
using System.Runtime.InteropServices;
using System.Windows.Forms;

// Runs once from interactive Windows setup, before Electron starts.
static class DisplaySetup
{
    [StructLayout(LayoutKind.Explicit, Size = 220)]
    internal struct Mode // DEVMODEW
    {
        [FieldOffset(68)] public ushort Size;
        [FieldOffset(72)] public uint Fields;
        [FieldOffset(84)] public int Orientation;
        [FieldOffset(168)] public int Bits;
        [FieldOffset(172)] public int Width;
        [FieldOffset(176)] public int Height;
        [FieldOffset(180)] public int Flags;
        [FieldOffset(184)] public int Hz;
    }

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    static extern bool EnumDisplaySettings(string name, int index, ref Mode mode);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    static extern int ChangeDisplaySettingsEx(string name, ref Mode mode, IntPtr window, int flags, IntPtr param);

    const int Save = 1, Test = 2;
    static bool Change(string name, Mode mode, int flags)
    {
        mode.Fields = 0x400000; // DM_DISPLAYFREQUENCY only
        return ChangeDisplaySettingsEx(name, ref mode, IntPtr.Zero, flags, IntPtr.Zero) == 0;
    }

    internal static bool Faster(Mode current, Mode candidate)
    {
        return current.Hz > 1 && candidate.Hz > current.Hz + 1 &&
            current.Width == candidate.Width && current.Height == candidate.Height &&
            current.Bits == candidate.Bits && current.Orientation == candidate.Orientation &&
            (candidate.Flags & 2) == 0; // Never suggest interlaced modes or 59 -> 60 Hz rounding.
    }

    static readonly bool Spanish = CultureInfo.CurrentUICulture.TwoLetterISOLanguageName == "es";
    static string T(string en, string es) { return Spanish ? es : en; }
    const string Title = "Cadet Flight Simulator";

    static bool Ask(string description, bool preview)
    {
        using (var dialog = new Form { Text = Title, AutoSize = true, AutoSizeMode = AutoSizeMode.GrowAndShrink,
            StartPosition = FormStartPosition.CenterScreen, FormBorderStyle = FormBorderStyle.FixedDialog,
            MaximizeBox = false, MinimizeBox = false, TopMost = true })
        using (var timer = new Timer { Interval = 1000 })
        {
            var panel = new FlowLayoutPanel { AutoSize = true, FlowDirection = FlowDirection.TopDown,
                WrapContents = false, Padding = new Padding(16) };
            dialog.Controls.Add(panel);
            var label = new Label { AutoSize = true, Text = description };
            panel.Controls.Add(label);
            var option = new CheckBox { AutoSize = true, Checked = true,
                Text = T("Try the higher refresh rate for all Windows apps", "Probar la frecuencia superior para todas las aplicaciones de Windows") };
            if (!preview) panel.Controls.Add(option);
            var buttons = new FlowLayoutPanel { AutoSize = true, WrapContents = false };
            var ok = new Button { AutoSize = true, DialogResult = DialogResult.OK,
                Text = preview ? T("Keep changes", "Guardar cambios") : T("Continue", "Continuar") };
            var cancel = new Button { AutoSize = true, DialogResult = DialogResult.Cancel,
                Text = preview ? T("Revert", "Revertir") : T("Skip", "Omitir") };
            buttons.Controls.AddRange(new Control[] { ok, cancel });
            panel.Controls.Add(buttons);
            dialog.CancelButton = cancel;
            if (preview)
            {
                dialog.ActiveControl = cancel;
                int seconds = 15;
                Action update = () => label.Text = description + Environment.NewLine +
                    String.Format(T("Reverting in {0} seconds.", "Se revertirá en {0} segundos."), seconds);
                update();
                timer.Tick += delegate { if (--seconds == 0) dialog.Close(); else update(); };
                timer.Start();
            }
            return dialog.ShowDialog() == DialogResult.OK && option.Checked;
        }
    }

    static void Configure(Screen screen)
    {
        string name = screen.DeviceName;
        var current = new Mode { Size = 220 };
        if (!EnumDisplaySettings(name, -1, ref current)) return;
        var best = current;
        var candidate = new Mode { Size = 220 };
        for (int i = 0; EnumDisplaySettings(name, i, ref candidate); i++)
        {
            if (candidate.Hz > best.Hz && Faster(current, candidate) && Change(name, candidate, Test))
                best = candidate;
        }
        if (best.Hz == current.Hz) return;
        var description = String.Format("{0}   {1} x {2}   {3} Hz → {4} Hz",
            name.Replace(@"\\.\", ""), current.Width, current.Height, current.Hz, best.Hz);
        if (!Ask(description, false)) return;
        var latest = new Mode { Size = 220 };
        if (!EnumDisplaySettings(name, -1, ref latest) || latest.Hz != current.Hz || !Faster(latest, best)) return;
        if (Change(name, best, 0))
        {
            bool saved = false;
            try
            {
                if (!Ask(description, true)) return;
                saved = Change(name, best, Save);
                if (saved) return;
            }
            finally
            {
                if (!saved && !Change(name, current, 0))
                    MessageBox.Show(T("Could not restore the previous rate. Check Windows display settings.",
                        "No se pudo restaurar la frecuencia anterior. Revisa la configuración de pantalla de Windows."), Title);
            }
        }
        MessageBox.Show(T("Windows could not apply this refresh rate.", "Windows no pudo aplicar esta frecuencia."), Title);
    }

    [STAThread]
    static void Main()
    {
        Application.EnableVisualStyles();
        foreach (var screen in Screen.AllScreens) Configure(screen);
    }
}
