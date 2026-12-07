import {
  loadSettings,
  normalizeServerUrl,
  sanitizePlayerName,
  saveSettings,
  type Settings,
} from '../app/settings';
import { requireElement } from './dom';

/** Fenêtre « Paramètres » : nom du joueur et adresse du serveur. */
export class SettingsView {
  private readonly modal = requireElement('settings-modal');
  private readonly form = requireElement<HTMLFormElement>('settings-form');
  private readonly nameInput = requireElement<HTMLInputElement>('settings-name');
  private readonly urlInput = requireElement<HTMLInputElement>('settings-server');
  private readonly error = requireElement('settings-error');
  private settings: Settings = loadSettings();

  constructor() {
    this.form.addEventListener('submit', (event) => {
      event.preventDefault();
      this.save();
    });
    for (const element of this.modal.querySelectorAll('[data-settings-close]')) {
      element.addEventListener('click', () => this.close());
    }
  }

  /** Préférences actuelles. */
  get current(): Settings {
    return this.settings;
  }

  get isOpen(): boolean {
    return this.modal.classList.contains('open');
  }

  open(): void {
    this.settings = loadSettings();
    this.nameInput.value = this.settings.playerName;
    this.urlInput.value = this.settings.serverUrl;
    this.error.textContent = '';
    this.modal.classList.add('open');
    this.modal.setAttribute('aria-hidden', 'false');
    // Le champ n'est focalisable qu'une fois la fenêtre rendue visible.
    requestAnimationFrame(() => this.nameInput.focus());
  }

  close(): void {
    // Sans cela, le champ masqué garderait le focus et bloquerait les raccourcis.
    if (this.modal.contains(document.activeElement)) (document.activeElement as HTMLElement).blur();
    this.modal.classList.remove('open');
    this.modal.setAttribute('aria-hidden', 'true');
  }

  private save(): void {
    const playerName = sanitizePlayerName(this.nameInput.value);
    const serverUrl = normalizeServerUrl(this.urlInput.value);
    if (!playerName) {
      this.error.textContent = 'Le nom du joueur ne peut pas être vide.';
      return;
    }
    if (!serverUrl) {
      this.error.textContent = 'Adresse invalide (exemple : http://192.168.1.10:3000).';
      return;
    }
    this.settings = { playerName, serverUrl };
    saveSettings(this.settings);
    this.close();
  }
}
