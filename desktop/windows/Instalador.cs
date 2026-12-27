// Instalador para el usuario actual (sin permisos de administrador). Lleva dentro `juego.zip` como recurso.
// `/S` instala sin preguntar; `/S /D=C:\carpeta` elige la carpeta.
using System;
using System.Collections.Generic;
using System.Drawing;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Win32;

namespace ZeroFront
{
    internal static class Instalador
    {
        [STAThread]
        private static int Main(string[] args)
        {
            string carpeta = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Programs", "ZeroFront");
            bool silencio = false;
            foreach (string a in args)
            {
                if (a.Equals("/S", StringComparison.OrdinalIgnoreCase)) silencio = true;
                else if (a.StartsWith("/D=", StringComparison.OrdinalIgnoreCase)) carpeta = Path.GetFullPath(a.Substring(3).Trim('"'));
            }
            if (silencio)
            {
                try { Instalar(carpeta, false, delegate { }); return 0; }
                catch (Exception ex) { Console.Error.WriteLine(ex.Message); return 1; }
            }
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            Application.Run(new Dialogo(carpeta));
            return 0;
        }

        public static bool JuegoAbierto()
        {
            Mutex m;
            if (!Mutex.TryOpenExisting(Comun.Mutex, out m)) return false;
            m.Dispose();
            return true;
        }

        public static string Version
        {
            get { return Assembly.GetExecutingAssembly().GetName().Version.ToString(3); }
        }

        public static void Instalar(string carpeta, bool escritorio, Action<int> avance)
        {
            if (JuegoAbierto()) throw new IOException(Comun.T("Cierra ZERO FRONT antes de instalar.", "Close ZERO FRONT before installing."));
            Directory.CreateDirectory(carpeta);
            Comun.BorrarInstalado(carpeta);
            long bytes = 0;
            using (Stream s = Assembly.GetExecutingAssembly().GetManifestResourceStream("juego.zip"))
            using (var zip = new ZipArchive(s, ZipArchiveMode.Read))
            {
                var entradas = new List<ZipArchiveEntry>();
                var rutas = new List<string>();
                foreach (ZipArchiveEntry e in zip.Entries)
                {
                    if (e.FullName.EndsWith("/") || e.FullName.EndsWith("\\")) continue;
                    if (Comun.Dentro(carpeta, e.FullName) == null) throw new InvalidDataException(e.FullName);
                    entradas.Add(e);
                    rutas.Add(e.FullName);
                }
                // La lista va primero: si algo falla a medias, volver a instalar o desinstalar lo limpia.
                File.WriteAllLines(Path.Combine(carpeta, Comun.Lista), rutas);
                for (int i = 0; i < entradas.Count; i++)
                {
                    string ruta = Comun.Dentro(carpeta, entradas[i].FullName);
                    Directory.CreateDirectory(Path.GetDirectoryName(ruta));
                    entradas[i].ExtractToFile(ruta, true);
                    bytes += entradas[i].Length;
                    avance((i + 1) * 100 / entradas.Count);
                }
            }
            string exe = Path.Combine(carpeta, Comun.Exe);
            Acceso(Comun.AccesoMenu, exe, carpeta);
            if (escritorio) Acceso(Comun.AccesoEscritorio, exe, carpeta);
            Registrar(carpeta, exe, bytes);
        }

        private static void Acceso(string lnk, string exe, string carpeta)
        {
            dynamic shell = Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell"));
            dynamic a = shell.CreateShortcut(lnk);
            a.TargetPath = exe;
            a.WorkingDirectory = carpeta;
            a.Description = Comun.Nombre;
            a.Save();
        }

        /// <summary>Aparece en «Aplicaciones y características» de Windows.</summary>
        private static void Registrar(string carpeta, string exe, long bytes)
        {
            string quitar = "\"" + Path.Combine(carpeta, Comun.Desinstalador) + "\"";
            using (RegistryKey k = Registry.CurrentUser.CreateSubKey(Comun.ClaveDesinstalar))
            {
                k.SetValue("DisplayName", Comun.Nombre);
                k.SetValue("DisplayVersion", Version);
                k.SetValue("DisplayIcon", exe);
                k.SetValue("Publisher", Comun.Nombre);
                k.SetValue("InstallLocation", carpeta);
                k.SetValue("UninstallString", quitar);
                k.SetValue("QuietUninstallString", quitar + " /S");
                k.SetValue("EstimatedSize", (int)(bytes / 1024), RegistryValueKind.DWord);
                k.SetValue("NoModify", 1, RegistryValueKind.DWord);
                k.SetValue("NoRepair", 1, RegistryValueKind.DWord);
            }
        }
    }

    internal sealed class Dialogo : Form
    {
        private readonly string carpeta;
        private readonly Button boton = new Button();
        private readonly CheckBox escritorio = new CheckBox();
        private readonly ProgressBar barra = new ProgressBar();
        private readonly Label texto = new Label();
        private bool trabajando, listo;

        public Dialogo(string carpeta)
        {
            this.carpeta = carpeta;
            AutoScaleDimensions = new SizeF(96, 96);
            AutoScaleMode = AutoScaleMode.Dpi;
            Text = Comun.T("Instalar ", "Install ") + Comun.Nombre;
            Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
            Font = new Font("Segoe UI", 9.75f);
            BackColor = Color.FromArgb(13, 15, 18);
            ForeColor = Color.FromArgb(230, 228, 223);
            FormBorderStyle = FormBorderStyle.FixedSingle;
            MaximizeBox = false;
            StartPosition = FormStartPosition.CenterScreen;
            ClientSize = new Size(480, 250);

            var titulo = new Label { Text = Comun.Nombre, Font = new Font("Segoe UI", 22f, FontStyle.Bold), ForeColor = Color.FromArgb(240, 160, 32), AutoSize = true, Location = new Point(24, 18) };
            texto.Text = Comun.T("Versión ", "Version ") + Instalador.Version + "\n" + Comun.T("Se instalará en ", "It will be installed in ") + carpeta;
            texto.Location = new Point(28, 74);
            texto.Size = new Size(424, 62);
            escritorio.Text = Comun.T("Crear un acceso directo en el escritorio", "Create a desktop shortcut");
            escritorio.Checked = true;
            escritorio.AutoSize = true;
            escritorio.Location = new Point(30, 142);
            barra.Location = new Point(28, 144);
            barra.Size = new Size(424, 16);
            barra.Visible = false;
            boton.Text = Comun.T("Instalar", "Install");
            boton.Size = new Size(140, 38);
            boton.Location = new Point(312, 190);
            boton.FlatStyle = FlatStyle.Flat;
            boton.BackColor = Color.FromArgb(240, 160, 32);
            boton.ForeColor = Color.FromArgb(13, 15, 18);
            boton.FlatAppearance.BorderSize = 0;
            boton.Click += AlPulsar;
            AcceptButton = boton;
            Controls.AddRange(new Control[] { titulo, texto, escritorio, barra, boton });
            FormClosing += delegate(object s, FormClosingEventArgs e) { e.Cancel = trabajando; };
        }

        private async void AlPulsar(object s, EventArgs ev)
        {
            if (listo)
            {
                System.Diagnostics.Process.Start(Path.Combine(carpeta, Comun.Exe));
                Close();
                return;
            }
            trabajando = true;
            boton.Enabled = false;
            escritorio.Visible = false;
            barra.Visible = true;
            bool enEscritorio = escritorio.Checked;
            IProgress<int> avance = new Progress<int>(v => barra.Value = v);
            Exception fallo = null;
            // Hilo STA: los accesos directos se crean con un objeto COM.
            var fin = new TaskCompletionSource<bool>();
            var hilo = new Thread(delegate()
            {
                try { Instalador.Instalar(carpeta, enEscritorio, avance.Report); } catch (Exception ex) { fallo = ex; }
                fin.SetResult(true);
            });
            hilo.SetApartmentState(ApartmentState.STA);
            hilo.Start();
            await fin.Task;
            trabajando = false;
            boton.Enabled = true;
            barra.Visible = false;
            if (fallo != null)
            {
                escritorio.Visible = true;
                boton.Text = Comun.T("Reintentar", "Try again");
                texto.Text = Comun.T("No se ha podido instalar.\n", "Installation failed.\n") + fallo.Message;
                return;
            }
            listo = true;
            texto.Text = Comun.T("Instalado. Lo encontrarás en el menú Inicio.\nF11 cambia entre ventana y pantalla completa.", "Installed. You will find it in the Start menu.\nF11 switches between window and full screen.");
            boton.Text = Comun.T("Jugar", "Play");
        }
    }
}
