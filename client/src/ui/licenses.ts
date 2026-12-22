/** Licencias de lo que se distribuye con el cliente: el registro del proyecto y el texto de cada paquete. */
import project from '../../../LICENSES.md?raw';
import babylon from '../../../node_modules/@babylonjs/core/license.md?raw';
import dijkstra from '../../../node_modules/dijkstrajs/LICENSE.md?raw';
import qrcode from '../../../node_modules/qrcode/license?raw';

export const LICENSE_TEXTS: ReadonlyArray<{ title: string; text: string }> = [
  { title: 'ZERO FRONT', text: project },
  { title: 'Babylon.js (@babylonjs/core)', text: babylon },
  { title: 'qrcode', text: qrcode },
  { title: 'dijkstrajs', text: dijkstra },
];
