// Lo que comparten el juego, el instalador y el desinstalador. C# 5: lo compila el csc que trae Windows.
using System;
using System.Globalization;
using System.IO;

namespace ZeroFront
{
    internal static class Comun
    {
        public const string Nombre = "ZERO FRONT";
        public const string Exe = "ZeroFront.exe";
        public const string Desinstalador = "Desinstalar.exe";
        /// <summary>Lista de lo instalado: al desinstalar o actualizar solo se borra lo que aparece aquí.</summary>
        public const string Lista = "archivos.txt";
        public const string Mutex = "Local\\ZeroFront.Juego";
        public const string ClaveDesinstalar = "Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\ZeroFront";

        /// <summary>Perfil, ajustes y caché. Fuera de la carpeta del programa: actualizar no los toca.</summary>
        public static string Datos
        {
            get { return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "ZeroFront", "Datos"); }
        }

        private static readonly bool Es = CultureInfo.CurrentUICulture.TwoLetterISOLanguageName == "es";

        public static string T(string es, string en) { return Es ? es : en; }

        /// <summary>Ruta completa de una entrada relativa, o null si se sale de la carpeta.</summary>
        public static string Dentro(string carpeta, string relativa)
        {
            string raiz = Path.GetFullPath(carpeta).TrimEnd('\\') + "\\";
            string ruta = Path.GetFullPath(Path.Combine(raiz, relativa.Replace('/', '\\')));
            return ruta.StartsWith(raiz, StringComparison.OrdinalIgnoreCase) ? ruta : null;
        }

        /// <summary>Borra lo que instaló una versión anterior y las carpetas que queden vacías. Nada más.</summary>
        public static void BorrarInstalado(string carpeta)
        {
            string lista = Path.Combine(carpeta, Lista);
            if (!File.Exists(lista)) return;
            var carpetas = new System.Collections.Generic.SortedSet<string>(StringComparer.OrdinalIgnoreCase);
            foreach (string linea in File.ReadAllLines(lista))
            {
                if (linea.Trim().Length == 0) continue;
                string ruta = Dentro(carpeta, linea.Trim());
                if (ruta == null) continue;
                if (File.Exists(ruta)) File.Delete(ruta);
                for (string d = Path.GetDirectoryName(ruta); d != null && d.Length > carpeta.TrimEnd('\\').Length; d = Path.GetDirectoryName(d)) carpetas.Add(d);
            }
            File.Delete(lista);
            var orden = new System.Collections.Generic.List<string>(carpetas);
            orden.Sort((a, b) => b.Length - a.Length); // las de dentro primero
            foreach (string d in orden) BorrarSiVacia(d);
        }

        public static void BorrarSiVacia(string carpeta)
        {
            if (Directory.Exists(carpeta) && Directory.GetFileSystemEntries(carpeta).Length == 0) Directory.Delete(carpeta);
        }

        public static string AccesoMenu
        {
            get { return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Programs), Nombre + ".lnk"); }
        }

        public static string AccesoEscritorio
        {
            get { return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory), Nombre + ".lnk"); }
        }
    }
}
