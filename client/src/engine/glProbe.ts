/** Sondeo único de WebGL al arrancar: si existe y si lo dibuja la CPU (equipo sin GPU, controlador bloqueado, CI). */

export interface GlProbe { available: boolean; renderer: string; software: boolean }

/** Nombres con los que se anuncian los rasterizadores por software de cada plataforma. */
export function isSoftwareRenderer(renderer: string): boolean {
  return /swiftshader|llvmpipe|softpipe|swrast|software|basic render/i.test(renderer);
}

/** El modelo, sin lo que ANGLE le pone alrededor: «ANGLE (AMD, AMD Radeon RX 7800 XT (0x747E) Direct3D11 …, D3D11)». */
export function gpuName(renderer: string): string {
  const inner = /^ANGLE \([^,]+, (.+), [^,]+\)$/.exec(renderer)?.[1] ?? renderer;
  return inner.replace(/^ANGLE Metal Renderer: /, '').replace(/ ?\(0x[0-9a-f]+\).*$/i, '').replace(/ Direct3D.*$/, '').trim() || '—';
}

let cached: GlProbe | null = null;

export function probeGl(): GlProbe {
  return (cached ??= readGl());
}

function readGl(): GlProbe {
  const none: GlProbe = { available: false, renderer: '', software: false };
  if (typeof document === 'undefined') return none;
  try {
    const c = document.createElement('canvas');
    const gl = (c.getContext('webgl2') ?? c.getContext('webgl')) as WebGL2RenderingContext | null;
    if (!gl) return none;
    // Firefox da el nombre real en RENDERER; los demás, solo con la extensión.
    let renderer = String(gl.getParameter(gl.RENDERER) ?? '');
    if (!isSoftwareRenderer(renderer)) {
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      if (ext) renderer = String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) ?? renderer);
    }
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return { available: true, renderer, software: isSoftwareRenderer(renderer) };
  } catch { return none; }
}
