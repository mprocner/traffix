import './ui/style.css';
import { loadModels } from './render/models';
import { App } from './ui/app';

const ui = document.getElementById('ui')!, view = document.getElementById('view')!;
try {
  const app = new App(view, ui, await loadModels());
  (globalThis as unknown as { traffix: App }).traffix = app;
} catch (e) {
  console.error(e);
  document.getElementById('load')!.textContent = 'Nie udało się uruchomić grafiki 3D. Włącz akcelerację sprzętową (WebGL 2) w przeglądarce i odśwież stronę.';
}
