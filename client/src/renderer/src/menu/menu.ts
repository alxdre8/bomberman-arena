import '../../styles.css';
import { GameSession, type SessionMode } from '../app/GameSession';
import { loadSettings } from '../app/settings';
import { requireElement } from '../ui/dom';
import { SettingsView } from '../ui/SettingsView';
import { currentPage, showMenu } from './pages';

/** API exposée par le preload Electron (absente dans un simple navigateur). */
interface ElectronApi {
  quitApp: () => void;
}

declare global {
  interface Window {
    electronAPI?: ElectronApi;
  }
}

let session: GameSession | null = null;
let settingsView: SettingsView;

// ── Session de jeu ────────────────────────────────────────────────────────

/** Lance une session (en ligne ou hors ligne) depuis le menu. */
function startSession(mode: SessionMode): void {
  if (session) return;
  session = new GameSession(mode, loadSettings());
  session.start();
}

/** Termine la session en cours et revient au menu principal. */
function backToMenu(): void {
  session?.dispose();
  session = null;
  closeModal('echap-menu');
  showMenu();
}

function quitGame(): void {
  if (window.electronAPI) {
    window.electronAPI.quitApp();
  } else {
    window.close();
  }
}

// ── Fenêtres modales ──────────────────────────────────────────────────────

function openModal(id: string): void {
  const modal = document.getElementById(id);
  modal?.classList.add('open');
  modal?.setAttribute('aria-hidden', 'false');
}

function closeModal(id: string): void {
  const modal = document.getElementById(id);
  modal?.classList.remove('open');
  modal?.setAttribute('aria-hidden', 'true');
  if (id === 'echap-menu') session?.setPaused(false);
}

function isOpen(id: string): boolean {
  return document.getElementById(id)?.classList.contains('open') ?? false;
}

function openEchapMenu(): void {
  const inSession = currentPage() !== 'menu';
  requireElement('echap-continue-btn').classList.toggle('hidden', !inSession);
  requireElement('echap-to-menu-btn').classList.toggle('hidden', !inSession);
  // Les paramètres ne s'appliquent qu'à la prochaine connexion.
  requireElement('echap-settings-btn').classList.toggle('hidden', inSession);
  session?.setPaused(true);
  openModal('echap-menu');
}

// ── Clavier ───────────────────────────────────────────────────────────────

/** Raccourcis du menu principal (inactifs en jeu : Q et E servent à jouer). */
const MENU_HOTKEYS: Record<string, () => void> = {
  r: () => startSession('online'),
  h: () => startSession('offline'),
  e: () => settingsView.open(),
  c: () => openModal('credits-modal'),
  q: quitGame,
};

function onKeyDown(event: KeyboardEvent): void {
  const target = event.target as HTMLElement | null;
  if (target?.tagName === 'INPUT') return;
  const key = event.key.toLowerCase();

  if (key === 'escape') {
    if (settingsView.isOpen) settingsView.close();
    else if (isOpen('credits-modal')) closeModal('credits-modal');
    else if (isOpen('end-screen')) backToMenu();
    else if (isOpen('echap-menu')) closeModal('echap-menu');
    else openEchapMenu();
    return;
  }

  const anyModalOpen =
    settingsView.isOpen || isOpen('credits-modal') || isOpen('echap-menu') || isOpen('end-screen');
  if (currentPage() === 'menu' && !anyModalOpen && key in MENU_HOTKEYS) {
    event.preventDefault();
    MENU_HOTKEYS[key]();
  }
}

// ── Décor ─────────────────────────────────────────────────────────────────

function spawnParticles(): void {
  const arena = document.querySelector<HTMLElement>('.arena-bg');
  if (!arena) return;
  const palette = ['#ff2e63', '#08f2d4', '#ff9f1c', '#7a2bff', '#ffe600'];
  for (let i = 0; i < 26; i++) {
    const particle = document.createElement('span');
    const color = palette[Math.floor(Math.random() * palette.length)];
    const size = 4 + Math.random() * 5;
    particle.className = 'particle';
    Object.assign(particle.style, {
      left: `${Math.random() * 100}%`,
      bottom: '-10px',
      background: color,
      boxShadow: `0 0 8px ${color}`,
      width: `${size}px`,
      height: `${size}px`,
      animationDuration: `${4 + Math.random() * 5}s`,
      animationDelay: `${i * 0.04}s`,
    });
    arena.appendChild(particle);
  }
}

// ── Initialisation ────────────────────────────────────────────────────────

function on(id: string, handler: () => void): void {
  requireElement(id).addEventListener('click', handler);
}

function init(): void {
  settingsView = new SettingsView();

  on('join-game-btn', () => startSession('online'));
  on('offline-game-btn', () => startSession('offline'));
  on('settings-btn', () => settingsView.open());
  on('credits-btn', () => openModal('credits-modal'));
  on('quit-game-btn', quitGame);

  on('credits-close-btn', () => closeModal('credits-modal'));
  on('credits-close-main-btn', () => closeModal('credits-modal'));
  document
    .querySelector('#credits-modal .credits-modal-backdrop')
    ?.addEventListener('click', () => closeModal('credits-modal'));

  on('echap-close-btn', () => closeModal('echap-menu'));
  on('echap-continue-btn', () => closeModal('echap-menu'));
  on('echap-to-menu-btn', backToMenu);
  on('echap-settings-btn', () => {
    closeModal('echap-menu');
    settingsView.open();
  });
  on('echap-quit-btn', quitGame);
  document
    .querySelector('#echap-menu .echap-backdrop')
    ?.addEventListener('click', () => closeModal('echap-menu'));

  on('waiting-back-btn', backToMenu);
  on('end-menu-btn', backToMenu);

  document.addEventListener('keydown', onKeyDown);
  spawnParticles();
  showMenu();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}
