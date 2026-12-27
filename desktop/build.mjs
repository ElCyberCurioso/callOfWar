/**
 * Genera el instalador de Windows: `npm run build:windows` → desktop/dist/ZeroFront-Setup-<versión>.exe
 *
 * Solo en Windows. Compila con el csc de .NET Framework que ya trae el sistema; lo único que se descarga (una vez) es el
 * paquete oficial de WebView2 de nuget.org, con la versión y la huella fijadas aquí.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const WEBVIEW2 = {
  version: '1.0.4443.33',
  sha256: 'a570cb0767db31c525040c4f889aa32cedbd71ff92d5fc2e0e98b85f9530d44b',
};

if (process.platform !== 'win32') throw new Error('El instalador de Windows solo se puede generar en Windows.');

const root = fileURLToPath(new URL('..', import.meta.url));
const src = join(root, 'desktop', 'windows');
const dist = join(root, 'desktop', 'dist');
const app = join(dist, 'app'); // lo que acaba instalado
const cache = join(dist, 'webview2');
const csc = join(process.env.WINDIR ?? 'C:\\Windows', 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe');
const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));

const run = (cmd, args, opts = {}) => execFileSync(cmd, args, { cwd: root, stdio: 'inherit', ...opts });
/** Las rutas van por variables de entorno: así no hay que escaparlas dentro del comando. */
const powershell = (command, env) =>
  run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `$ErrorActionPreference='Stop'; ${command}`], { env: { ...process.env, ...env } });

async function webview2() {
  const pkg = join(cache, `${WEBVIEW2.version}.zip`);
  const out = join(cache, WEBVIEW2.version);
  mkdirSync(cache, { recursive: true });
  if (!existsSync(pkg)) {
    const url = `https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/${WEBVIEW2.version}/microsoft.web.webview2.${WEBVIEW2.version}.nupkg`;
    console.log(`Descargando ${url}`);
    const res = await fetch(url);
    if (!res.ok) throw new Error(`nuget.org respondió ${res.status}`);
    writeFileSync(pkg, Buffer.from(await res.arrayBuffer()));
  }
  const hash = createHash('sha256').update(readFileSync(pkg)).digest('hex');
  if (hash !== WEBVIEW2.sha256) {
    rmSync(pkg);
    throw new Error(`La huella del paquete de WebView2 no coincide: ${hash}`);
  }
  if (!existsSync(out)) powershell('Expand-Archive -LiteralPath $env:ZF_ZIP -DestinationPath $env:ZF_OUT', { ZF_ZIP: pkg, ZF_OUT: out });
  return out;
}

function compile(out, title, files, extra = []) {
  const info = join(dist, 'Version.cs');
  writeFileSync(info, `using System.Reflection;
[assembly: AssemblyTitle("${title}")]
[assembly: AssemblyProduct("ZERO FRONT")]
[assembly: AssemblyVersion("${version}.0")]
[assembly: AssemblyFileVersion("${version}.0")]
[assembly: System.Runtime.Versioning.TargetFramework(".NETFramework,Version=v4.7.2")]
`);
  run(csc, ['-nologo', '-target:winexe', '-platform:x64', '-optimize', '-warnaserror', '-codepage:65001', `-out:${out}`,
    `-win32icon:${join(src, 'zerofront.ico')}`, `-win32manifest:${join(src, 'app.manifest')}`, ...extra,
    info, join(src, 'Comun.cs'), ...files.map((f) => join(src, f))]);
}

const sdk = await webview2();
rmSync(app, { recursive: true, force: true });
mkdirSync(app, { recursive: true });

// Carpeta propia: no pisa un `client/dist` compilado para la web.
run(process.execPath, [join(root, 'node_modules', 'vite', 'bin', 'vite.js'), 'build', '--outDir', join(app, 'juego'), '--emptyOutDir', '--sourcemap', 'false', '--logLevel', 'warn'],
  { cwd: join(root, 'client') });
rmSync(join(app, 'juego', 'sw.js'), { force: true }); // aquí no hay Service Worker (`registerServiceWorker`)

const lib = join(sdk, 'lib', 'net462');
const dlls = ['Microsoft.Web.WebView2.Core.dll', 'Microsoft.Web.WebView2.WinForms.dll'];
for (const d of dlls) copyFileSync(join(lib, d), join(app, d));
copyFileSync(join(sdk, 'runtimes', 'win-x64', 'native', 'WebView2Loader.dll'), join(app, 'WebView2Loader.dll'));
copyFileSync(join(sdk, 'LICENSE.txt'), join(app, 'WebView2-LICENSE.txt'));
copyFileSync(join(sdk, 'NOTICE.txt'), join(app, 'WebView2-NOTICE.txt'));
copyFileSync(join(root, 'LICENSES.md'), join(app, 'LICENSES.md'));

compile(join(app, 'ZeroFront.exe'), 'ZERO FRONT', ['ZeroFront.cs'], dlls.map((d) => `-r:${join(lib, d)}`));
compile(join(app, 'Desinstalar.exe'), 'Desinstalar ZERO FRONT', ['Desinstalador.cs']);

const zip = join(dist, 'juego.zip');
rmSync(zip, { force: true });
powershell('Add-Type -AssemblyName System.IO.Compression.FileSystem; [IO.Compression.ZipFile]::CreateFromDirectory($env:ZF_APP, $env:ZF_ZIP, [IO.Compression.CompressionLevel]::Optimal, $false)',
  { ZF_APP: app, ZF_ZIP: zip });

const setup = join(dist, `ZeroFront-Setup-${version}.exe`);
compile(setup, 'Instalar ZERO FRONT', ['Instalador.cs'],
  [`-resource:${zip},juego.zip`, '-r:System.IO.Compression.dll', '-r:System.IO.Compression.FileSystem.dll', '-r:Microsoft.CSharp.dll']);
rmSync(zip);
rmSync(join(dist, 'Version.cs'));

const files = readdirSync(app, { recursive: true }).filter((f) => statSync(join(app, f)).isFile()).length;
console.log(`${setup}\n${(statSync(setup).size / 1048576).toFixed(1)} MB, ${files} archivos (${dirname(setup)})`);
