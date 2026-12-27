# ZERO FRONT para Windows

Un programa instalable que abre el juego en su propia ventana. Es el mismo build web dentro de **WebView2**, el motor de Edge que ya
viene con Windows 10 y 11: no lleva un navegador dentro, y por eso el instalador ocupa unos 41 MB.

## Generar el instalador

```bash
npm run build:windows     # → desktop/dist/ZeroFront-Setup-<versión>.exe
```

Solo en Windows. Compila con el `csc` de .NET Framework del sistema. La primera vez descarga de nuget.org el paquete oficial
`Microsoft.Web.WebView2` (9,4 MB), con versión y huella SHA-256 fijadas en `build.mjs`.

Las variables `VITE_*` valen igual que en el build web. Sin `VITE_API_URL` solo funcionan entrenamiento y campo de tiro. Para jugar en
línea:

- compila con `VITE_API_URL=https://…` y añade `https://zerofront.example` a `ALLOWED_ORIGINS` del servidor;
- `VITE_PUBLIC_URL` es la dirección de la versión web, para los enlaces de invitación. Sin ella se copia solo el código de la sala.

## Qué hace

| | |
|---|---|
| Instala en | `%LocalAppData%\Programs\ZeroFront`, sin permisos de administrador |
| Progreso y ajustes | `%LocalAppData%\ZeroFront` (se conservan al actualizar; al desinstalar, pregunta). No se comparten con el navegador |
| Tarjeta gráfica | pide siempre la dedicada, aunque el navegador tenga la aceleración apagada |
| Teclas | Ctrl+W, Ctrl+R o F5 llegan al juego y no cierran ni recargan nada |
| Ventana | pantalla completa sin bordes; F11 o Alt+Intro la cambian, y recuerda la última |
| Sin preguntas | `ZeroFront-Setup.exe /S` (y `/D=carpeta`); `Desinstalar.exe /S` |

Al desinstalar o actualizar solo se borran los archivos de `archivos.txt`, la lista que deja el instalador.

## Límites

- **Sin firma digital**: Windows SmartScreen avisa al abrir el instalador. Quitar el aviso exige un certificado de firma de código.
- No se actualiza solo: hay que instalar la versión nueva encima.
- Los fps son parecidos a los de Edge con la tarjeta gráfica activa: el motor es el mismo.
- Probado solo en Windows 10 (19045) con una Radeon RX 7800 XT. El juego en línea no se ha probado desde el programa.

`zerofront.ico` sale de `client/public/favicon.svg`.
