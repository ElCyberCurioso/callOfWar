export {};
declare global {
  interface ParentNode {
    /** Tolera null/false/undefined y arrays (ver shim en dom.ts). */
    replaceChildren(...nodes: Array<Node | string | number | null | undefined | false | Array<Node | string | number | null | undefined | false>>): void;
  }
}
