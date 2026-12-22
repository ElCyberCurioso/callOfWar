# LICENSES — Recursos y licencias

ZERO FRONT no incluye recursos de terceros protegidos. Todo el contenido audiovisual se genera
proceduralmente en tiempo de ejecución a partir de código original de este repositorio.

## Recursos propios (generados por código)

| Recurso | Procedencia | Autor | Licencia | Atribución |
|---|---|---|---|---|
| Modelos 3D de armas, operadores, props y mapas | Geometría procedural (`client/src/render`, `shared/src/maps`) | Proyecto ZERO FRONT | Igual que el código del proyecto | No requerida |
| Texturas (hormigón, metal, camuflajes, cielo…) | Generadas con Canvas 2D (`client/src/engine/assets.ts`) | Proyecto ZERO FRONT | Igual que el código | No requerida |
| Efectos de sonido, ambiente y música | Síntesis con Web Audio API (`client/src/audio`) | Proyecto ZERO FRONT | Igual que el código | No requerida |
| Emblemas, iconos y tarjetas | Dibujados por código (SVG/Canvas) | Proyecto ZERO FRONT | Igual que el código | No requerida |
| Tipografía | Fuentes del sistema (`system-ui`, `Segoe UI`, `Roboto`, monospace) | Sistema operativo del usuario | N/A (no se distribuyen) | No requerida |

Los recursos provisionales son sustituibles: el `AssetManager` del cliente admite ficheros en
`client/public/` (modelos glTF, texturas, audio) que, si existen, reemplazan al generador procedural.
Cualquier recurso externo que se añada debe registrarse aquí con nombre, procedencia, autor,
licencia y requisitos de atribución. No se aceptan recursos con licencia desconocida.

## Dependencias de software

| Paquete | Licencia | Uso |
|---|---|---|
| @babylonjs/core | Apache-2.0 | Motor gráfico 3D |
| qrcode | MIT | Código QR de invitación |
| dijkstrajs | MIT | Dependencia de qrcode, incluida en el bundle |
| ws | MIT | Servidor WebSocket Node (alternativo) |
| vite | MIT | Empaquetado del cliente |
| typescript | Apache-2.0 | Lenguaje |
| vitest | MIT | Pruebas unitarias/integración |
| @playwright/test | Apache-2.0 | Pruebas E2E |
| wrangler, @cloudflare/workers-types | MIT / Apache-2.0 | Despliegue y tipos de Cloudflare |
| tsx | MIT | Ejecución de TypeScript en Node |
