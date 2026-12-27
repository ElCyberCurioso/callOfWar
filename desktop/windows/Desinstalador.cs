// Quita lo que puso el instalador. La partida guardada solo se borra si se pide.
// Un programa no puede borrarse a sí mismo mientras corre: se copia a la carpeta temporal y sigue desde allí.
using System;
using System.Diagnostics;
using System.IO;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Win32;

namespace ZeroFront
{
    internal static class Desinstalador
    {
        [STAThread]
        private static int Main(string[] args)
        {
            Application.EnableVisualStyles();
            bool silencio = false;
            string carpeta = null;
            int espera = 0;
            foreach (string a in args)
            {
                if (a.Equals("/S", StringComparison.OrdinalIgnoreCase)) silencio = true;
                else if (a.StartsWith("/D=", StringComparison.OrdinalIgnoreCase)) carpeta = a.Substring(3);
                else if (a.StartsWith("/P=", StringComparison.OrdinalIgnoreCase)) int.TryParse(a.Substring(3), out espera);
            }
            try { return carpeta == null ? Empezar(silencio) : Quitar(carpeta, espera, silencio); }
            catch (Exception ex)
            {
                if (!silencio) MessageBox.Show(ex.Message, Comun.Nombre, MessageBoxButtons.OK, MessageBoxIcon.Error);
                return 1;
            }
        }

        private static int Empezar(bool silencio)
        {
            if (!silencio && MessageBox.Show(Comun.T("¿Desinstalar ZERO FRONT?", "Uninstall ZERO FRONT?"), Comun.Nombre, MessageBoxButtons.YesNo, MessageBoxIcon.Question) != DialogResult.Yes) return 2;
            string yo = Application.ExecutablePath;
            string temporal = Path.Combine(Path.GetTempPath(), "ZeroFront-desinstalar");
            Directory.CreateDirectory(temporal);
            string copia = Path.Combine(temporal, Comun.Desinstalador);
            File.Copy(yo, copia, true);
            string args = "\"/D=" + Path.GetDirectoryName(yo) + "\" /P=" + Process.GetCurrentProcess().Id + (silencio ? " /S" : "");
            Process.Start(new ProcessStartInfo(copia, args) { UseShellExecute = false, WorkingDirectory = temporal });
            return 0;
        }

        private static int Quitar(string carpeta, int espera, bool silencio)
        {
            if (espera > 0) { try { Process.GetProcessById(espera).WaitForExit(10000); } catch (ArgumentException) { } }
            Mutex m;
            while (Mutex.TryOpenExisting(Comun.Mutex, out m))
            {
                m.Dispose();
                if (silencio) return 1;
                if (MessageBox.Show(Comun.T("Cierra ZERO FRONT para continuar.", "Close ZERO FRONT to continue."), Comun.Nombre, MessageBoxButtons.RetryCancel, MessageBoxIcon.Warning) != DialogResult.Retry) return 2;
            }
            Comun.BorrarInstalado(carpeta);
            Comun.BorrarSiVacia(carpeta);
            File.Delete(Comun.AccesoMenu);
            File.Delete(Comun.AccesoEscritorio);
            Registry.CurrentUser.DeleteSubKeyTree(Comun.ClaveDesinstalar, false);
            if (silencio) return 0;

            string datos = Path.GetDirectoryName(Comun.Datos);
            string pregunta = Comun.T("ZERO FRONT se ha desinstalado. ¿Borrar también tu progreso y tus ajustes? No se podrán recuperar.",
                "ZERO FRONT has been uninstalled. Delete your progress and settings too? They cannot be recovered.");
            if (Directory.Exists(datos) && MessageBox.Show(pregunta, Comun.Nombre, MessageBoxButtons.YesNo, MessageBoxIcon.Question, MessageBoxDefaultButton.Button2) == DialogResult.Yes)
                Directory.Delete(datos, true);
            return 0;
        }
    }
}
