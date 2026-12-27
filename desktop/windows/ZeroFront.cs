// ZERO FRONT para Windows: una ventana sin navegador alrededor, con el motor de Edge (WebView2) ya instalado en el equipo.
// El juego es el mismo build web, servido desde la carpeta `juego` con un origen propio y seguro.
using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Runtime.InteropServices;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace ZeroFront
{
    internal static class Programa
    {
        [DllImport("user32.dll")] private static extern bool SetForegroundWindow(IntPtr h);
        [DllImport("user32.dll")] private static extern bool ShowWindow(IntPtr h, int orden);
        [DllImport("user32.dll")] private static extern bool IsIconic(IntPtr h);

        [STAThread]
        private static void Main()
        {
            bool primera;
            using (var mutex = new Mutex(true, Comun.Mutex, out primera))
            {
                if (!primera) { TraerAlFrente(); return; }
                Application.EnableVisualStyles();
                Application.SetCompatibleTextRenderingDefault(false);
                Application.Run(new Ventana());
                GC.KeepAlive(mutex);
            }
        }

        private static void TraerAlFrente()
        {
            int yo = Process.GetCurrentProcess().Id;
            foreach (Process p in Process.GetProcessesByName(Path.GetFileNameWithoutExtension(Comun.Exe)))
            {
                if (p.Id == yo || p.MainWindowHandle == IntPtr.Zero) continue;
                if (IsIconic(p.MainWindowHandle)) ShowWindow(p.MainWindowHandle, 9);
                SetForegroundWindow(p.MainWindowHandle);
                return;
            }
        }
    }

    internal sealed class Ventana : Form
    {
        /// <summary>`.example` está reservado: nunca será un sitio de verdad ni se consulta en la red.</summary>
        private const string Anfitrion = "zerofront.example";
        private const string Inicio = "https://" + Anfitrion + "/index.html";
        private const string DescargaMotor = "https://go.microsoft.com/fwlink/p/?LinkId=2124703";
        /// <summary>
        /// La gráfica dedicada aunque el equipo tenga dos, y aunque el controlador esté en la lista de los que Chromium evita.
        /// </summary>
        private const string Opciones = "--force_high_performance_gpu --ignore-gpu-blocklist --autoplay-policy=no-user-gesture-required";

        private readonly WebView2 vista = new WebView2();
        private readonly string ajustes = Path.Combine(Path.GetDirectoryName(Comun.Datos), "ventana.txt");
        private bool completa, minimizada;
        private Rectangle normal;
        private int caidas;

        public Ventana()
        {
            Text = Comun.Nombre;
            Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
            BackColor = Color.FromArgb(13, 15, 18);
            MinimumSize = new Size(960, 600);
            StartPosition = FormStartPosition.Manual;
            Rectangle area = Screen.PrimaryScreen.WorkingArea;
            Size = new Size(Math.Min(1600, area.Width * 9 / 10), Math.Min(900, area.Height * 9 / 10));
            Location = new Point(area.X + (area.Width - Width) / 2, area.Y + (area.Height - Height) / 2);
            normal = Bounds;

            vista.Dock = DockStyle.Fill;
            vista.DefaultBackgroundColor = BackColor;
            vista.KeyDown += AlPulsar;
            Controls.Add(vista);

            // A pantalla completa salvo que la última vez se dejara en ventana.
            if (LeerModo() != "ventana") PantallaCompleta(true);
            Load += Arrancar;
            FormClosing += delegate { GuardarModo(); };
            Activated += delegate { DarTecladoLuego(); };
            // Minimizar y restaurar sin que otra ventana pase delante no produce `Activated`.
            Resize += delegate
            {
                bool antes = minimizada;
                minimizada = WindowState == FormWindowState.Minimized;
                if (antes && !minimizada) DarTecladoLuego();
            };
        }

        private async void Arrancar(object s, EventArgs e)
        {
            string juego = Path.Combine(Path.GetDirectoryName(Application.ExecutablePath), "juego");
            if (!File.Exists(Path.Combine(juego, "index.html")))
            {
                Fallo(Comun.T("Faltan archivos del juego. Vuelve a instalarlo.", "Game files are missing. Please reinstall."));
                return;
            }
            try
            {
                Directory.CreateDirectory(Comun.Datos);
                var entorno = await CoreWebView2Environment.CreateAsync(null, Comun.Datos, new CoreWebView2EnvironmentOptions(Opciones));
                await vista.EnsureCoreWebView2Async(entorno);
            }
            catch (WebView2RuntimeNotFoundException)
            {
                string texto = Comun.T("Falta el componente «Microsoft Edge WebView2». ¿Abrir la página de Microsoft para instalarlo?",
                    "The “Microsoft Edge WebView2” component is missing. Open Microsoft's page to install it?");
                if (MessageBox.Show(this, texto, Comun.Nombre, MessageBoxButtons.YesNo, MessageBoxIcon.Warning) == DialogResult.Yes) Abrir(DescargaMotor);
                Close();
                return;
            }
            catch (Exception ex)
            {
                Fallo(Comun.T("No se ha podido abrir el juego: ", "The game could not be opened: ") + ex.Message);
                return;
            }

            CoreWebView2 web = vista.CoreWebView2;
            CoreWebView2Settings a = web.Settings;
            // Ctrl+R, F5, Ctrl+P, Ctrl+F… son teclas de juego (Ctrl = agacharse), no del navegador.
            a.AreBrowserAcceleratorKeysEnabled = false;
            a.AreDefaultContextMenusEnabled = false;
            a.AreDevToolsEnabled = false;
            a.IsZoomControlEnabled = false;
            a.IsPinchZoomEnabled = false;
            a.IsSwipeNavigationEnabled = false;
            a.IsStatusBarEnabled = false;
            a.IsPasswordAutosaveEnabled = false;
            a.IsGeneralAutofillEnabled = false;

            web.SetVirtualHostNameToFolderMapping(Anfitrion, juego, CoreWebView2HostResourceAccessKind.DenyCors);
            web.NavigationStarting += AlNavegar;
            web.NewWindowRequested += delegate(object o, CoreWebView2NewWindowRequestedEventArgs n) { n.Handled = true; Abrir(n.Uri); };
            web.WebMessageReceived += AlRecibir;
            web.ProcessFailed += AlCaer;
            web.Navigate(Inicio);
            vista.Focus();
        }

        private void AlRecibir(object s, CoreWebView2WebMessageReceivedEventArgs e)
        {
            // Después de este evento: cerrar la ventana destruye el control que lo está enviando.
            if (e.WebMessageAsJson == "\"salir\"") BeginInvoke(new Action(Close));
        }

        /// <summary>La ventana solo enseña el juego; lo demás se abre en el navegador de siempre.</summary>
        private void AlNavegar(object s, CoreWebView2NavigationStartingEventArgs e)
        {
            Uri u;
            if (Uri.TryCreate(e.Uri, UriKind.Absolute, out u) && u.Scheme == "https" && u.Host == Anfitrion) return;
            e.Cancel = true;
            Abrir(e.Uri);
        }

        private static void Abrir(string direccion)
        {
            Uri u;
            if (!Uri.TryCreate(direccion, UriKind.Absolute, out u) || (u.Scheme != "https" && u.Scheme != "http")) return;
            try { Process.Start(new ProcessStartInfo(u.AbsoluteUri) { UseShellExecute = true }); } catch (Exception) { }
        }

        /// <summary>Si se cae la página se recarga; el proceso de la gráfica lo recupera el propio motor.</summary>
        private void AlCaer(object s, CoreWebView2ProcessFailedEventArgs e)
        {
            bool pagina = e.ProcessFailedKind == CoreWebView2ProcessFailedKind.RenderProcessExited;
            if (e.ProcessFailedKind == CoreWebView2ProcessFailedKind.BrowserProcessExited || (pagina && ++caidas > 3))
                Fallo(Comun.T("El motor del juego se ha cerrado. Vuelve a abrirlo.", "The game engine has closed. Please open it again."));
            else if (pagina) vista.CoreWebView2.Navigate(Inicio);
        }

        /// <summary>Cuando Windows haya terminado de activar la ventana.</summary>
        private void DarTecladoLuego()
        {
            if (IsHandleCreated) BeginInvoke(new Action(DarTeclado));
        }

        /// <summary>
        /// Al volver de otra ventana, Windows da el foco al control pero la página se queda sin teclado hasta hacer clic.
        /// El control solo se lo pasa cuando lo recibe de nuevo, así que hay que quitárselo antes.
        /// </summary>
        private void DarTeclado()
        {
            if (vista.CoreWebView2 == null || WindowState == FormWindowState.Minimized) return;
            ActiveControl = null;
            vista.Focus();
        }

        private void AlPulsar(object s, KeyEventArgs e)
        {
            if (e.KeyCode != Keys.F11 && !(e.Alt && e.KeyCode == Keys.Enter)) return;
            e.Handled = true;
            PantallaCompleta(!completa);
        }

        private void PantallaCompleta(bool si)
        {
            if (si == completa) return;
            completa = si;
            SuspendLayout();
            if (si)
            {
                if (WindowState == FormWindowState.Normal) normal = Bounds;
                Rectangle pantalla = Screen.FromRectangle(normal).Bounds;
                FormBorderStyle = FormBorderStyle.None;
                WindowState = FormWindowState.Normal;
                Bounds = pantalla;
            }
            else
            {
                FormBorderStyle = FormBorderStyle.Sizable;
                Bounds = normal;
            }
            ResumeLayout();
        }

        private string LeerModo()
        {
            try { return File.ReadAllText(ajustes).Trim(); } catch (Exception) { return ""; }
        }

        private void GuardarModo()
        {
            try { Directory.CreateDirectory(Path.GetDirectoryName(ajustes)); File.WriteAllText(ajustes, completa ? "completa" : "ventana"); } catch (Exception) { }
        }

        private void Fallo(string texto)
        {
            MessageBox.Show(this, texto, Comun.Nombre, MessageBoxButtons.OK, MessageBoxIcon.Error);
            Close();
        }
    }
}
