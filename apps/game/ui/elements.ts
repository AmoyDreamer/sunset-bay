// Only for controls owned by the application shell. Optional and dynamically
// generated elements are queried where their lifecycle is managed.
interface Controls {
  dialFM: HTMLInputElement;
  talk: HTMLDialogElement;
  menu: HTMLDialogElement;
  world: HTMLCanvasElement;
  minimap: HTMLCanvasElement;
  language: HTMLSelectElement;
}
export function element<K extends keyof Controls>(id: K): Controls[K];
export function element(id: string): HTMLElement;
export function element(id: string) {
  const node = document.getElementById(id);
  if (!node) throw new Error('Missing UI element: ' + id);
  return node;
}
