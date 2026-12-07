import { Application, Assets, Container, Graphics, Rectangle, Sprite, Text, Texture } from 'pixi.js';
import soldierIdlePath from '../assets/sprites/Soldier_Idle.png';
import soldierWalkPath from '../assets/sprites/Soldier_Walk.png';
import { EXPLOSION_DISPLAY_MS, type GameStore } from '../model/GameStore';
import type { PlayerState, Position, PowerUpKind } from '../protocol/types';
import { playerColor, POWER_UP_STYLES, TILE_COLORS } from './palette';

/** Taille (px) d'une image des planches de sprites du soldat. */
const FRAME_SIZE = 100;
/** Le soldat n'occupe qu'une petite partie de son image : facteur d'agrandissement. */
const SPRITE_SCALE_FACTOR = 4.2;
/** Espace (px) réservé en haut de l'écran au HUD. */
const HUD_TOP_PX = 72;
/** Marge (px) autour du plateau. */
const MARGIN_PX = 24;
/** Durée (ms) que met un personnage à glisser d'une case à la suivante. */
const STEP_TWEEN_MS = 110;

/** Images d'animation du personnage. */
interface CharacterFrames {
  idle: Texture[];
  walk: Texture[];
}

/** Représentation graphique d'un joueur et son état d'animation. */
interface PlayerSprite {
  root: Container;
  body: Sprite | Graphics;
  label: Text;
  x: number;
  y: number;
  facing: 1 | -1;
  frameIndex: number;
  frameTimer: number;
  walking: boolean;
}

/** Bombe affichée, avec l'instant où elle est apparue. */
interface BombSprite {
  root: Container;
  seenAt: number;
  fuseMs: number;
}

/**
 * Vue PixiJS de la partie.
 *
 * Elle lit le `GameStore` à chaque image et le dessine. Elle ne connaît ni le
 * réseau ni le clavier : on peut donc l'afficher avec des données réelles ou
 * simulées sans rien changer.
 */
export class GameRenderer {
  private readonly app = new Application();
  private readonly board = new Container();
  private readonly tilesLayer = new Graphics();
  private readonly powerUpLayer = new Container();
  private readonly bombLayer = new Container();
  private readonly explosionLayer = new Graphics();
  private readonly playerLayer = new Container();

  private frames: CharacterFrames | null = null;
  private readonly playerSprites = new Map<string, PlayerSprite>();
  private readonly bombSprites = new Map<string, BombSprite>();
  private readonly powerUpSprites = new Map<string, Container>();

  private cellSize = 0;
  private layoutKey = '';
  private drawnGridVersion = -1;
  private elapsedMs = 0;
  private initialized = false;
  private disposed = false;
  private readonly onResize = (): void => {
    this.layoutKey = '';
  };

  /**
   * @param store Modèle à afficher.
   * @param onFrame Appelé à chaque image (sert à cadencer les entrées clavier).
   */
  constructor(
    private readonly store: GameStore,
    private readonly onFrame: (now: number) => void = () => {},
  ) {}

  /** Crée le canevas dans le conteneur et démarre la boucle d'affichage. */
  async init(container: HTMLElement): Promise<void> {
    await this.app.init({
      resizeTo: window,
      backgroundColor: 0x0b1129,
      antialias: true,
      resolution: window.devicePixelRatio || 1,
      autoDensity: true,
    });
    if (this.disposed) {
      this.app.destroy(true, { children: true });
      return;
    }
    this.initialized = true;
    container.appendChild(this.app.canvas);

    this.frames = await loadCharacterFrames();
    if (this.disposed) return;

    this.board.addChild(
      this.tilesLayer,
      this.powerUpLayer,
      this.bombLayer,
      this.explosionLayer,
      this.playerLayer,
    );
    this.playerLayer.sortableChildren = true;
    this.app.stage.addChild(this.board);
    window.addEventListener('resize', this.onResize);
    this.app.ticker.add((ticker) => this.update(ticker.deltaMS));
  }

  /** Arrête l'affichage et libère le canevas. */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    window.removeEventListener('resize', this.onResize);
    if (this.initialized) this.app.destroy(true, { children: true });
  }

  // ── Boucle d'affichage ─────────────────────────────────────────────────

  private update(deltaMs: number): void {
    this.elapsedMs += deltaMs;
    this.onFrame(performance.now());

    const grid = this.store.grid;
    if (!grid) return;
    this.store.pruneExplosions();

    this.updateLayout(grid.width, grid.height);
    if (this.drawnGridVersion !== this.store.gridVersion) this.drawTiles();
    this.syncPowerUps();
    this.syncBombs();
    this.drawExplosions();
    this.syncPlayers(deltaMs);
  }

  /** Recalcule la taille des cases quand la fenêtre ou la grille change. */
  private updateLayout(width: number, height: number): void {
    const screenW = this.app.screen.width;
    const screenH = this.app.screen.height;
    const key = `${screenW}x${screenH}:${width}x${height}`;
    if (key === this.layoutKey) return;
    this.layoutKey = key;

    const availableW = screenW - MARGIN_PX * 2;
    const availableH = screenH - HUD_TOP_PX - MARGIN_PX * 2;
    this.cellSize = Math.max(8, Math.floor(Math.min(availableW / width, availableH / height)));
    this.board.x = Math.round((screenW - width * this.cellSize) / 2);
    this.board.y = Math.round(HUD_TOP_PX + MARGIN_PX + (availableH - height * this.cellSize) / 2);

    // Tout ce qui dépend de la taille des cases sera reconstruit.
    this.drawnGridVersion = -1;
    this.clearMap(this.powerUpSprites, (sprite) => sprite);
    this.clearMap(this.bombSprites, (sprite) => sprite.root);
    this.clearMap(this.playerSprites, (sprite) => sprite.root);
  }

  private clearMap<T>(map: Map<string, T>, root: (item: T) => Container): void {
    for (const item of map.values()) root(item).destroy({ children: true });
    map.clear();
  }

  // ── Terrain ────────────────────────────────────────────────────────────

  private drawTiles(): void {
    const grid = this.store.grid;
    if (!grid) return;
    const c = this.cellSize;
    const g = this.tilesLayer;
    g.clear();

    for (let y = 0; y < grid.height; y++) {
      for (let x = 0; x < grid.width; x++) {
        const px = x * c;
        const py = y * c;
        const tile = grid.tiles[y][x];
        g.rect(px, py, c, c).fill((x + y) % 2 === 0 ? TILE_COLORS.floorA : TILE_COLORS.floorB);

        if (tile === 'indestructible_wall') {
          g.rect(px, py, c, c).fill(TILE_COLORS.pillar);
          g.rect(px, py, c, c * 0.14).fill(TILE_COLORS.pillarLight);
          g.rect(px, py + c * 0.86, c, c * 0.14).fill(TILE_COLORS.pillarShade);
        } else if (tile === 'destructible_wall') {
          const inset = c * 0.06;
          const size = c - inset * 2;
          g.rect(px + inset, py + inset, size, size)
            .fill(TILE_COLORS.crate)
            .stroke({ width: Math.max(1, c * 0.06), color: TILE_COLORS.crateDark });
          g.moveTo(px + inset, py + inset)
            .lineTo(px + c - inset, py + c - inset)
            .moveTo(px + c - inset, py + inset)
            .lineTo(px + inset, py + c - inset)
            .stroke({ width: Math.max(1, c * 0.05), color: TILE_COLORS.crateDark });
          g.rect(px + inset, py + inset, size, c * 0.08).fill(TILE_COLORS.crateLight);
        }
      }
    }
    this.drawnGridVersion = this.store.gridVersion;
  }

  // ── Bonus ──────────────────────────────────────────────────────────────

  private syncPowerUps(): void {
    const powerUps = this.store.powerUps;
    for (const [key, sprite] of this.powerUpSprites) {
      if (!powerUps.has(key)) {
        sprite.destroy({ children: true });
        this.powerUpSprites.delete(key);
      }
    }
    for (const [key, powerUp] of powerUps) {
      let sprite = this.powerUpSprites.get(key);
      if (!sprite) {
        sprite = this.createPowerUp(powerUp.kind);
        this.place(sprite, powerUp.position);
        this.powerUpLayer.addChild(sprite);
        this.powerUpSprites.set(key, sprite);
      }
      // Léger flottement pour attirer l'œil.
      const phase = this.elapsedMs / 300 + powerUp.position.x;
      sprite.scale.set(1 + Math.sin(phase) * 0.06);
    }
  }

  private createPowerUp(kind: PowerUpKind): Container {
    const style = POWER_UP_STYLES[kind];
    const size = this.cellSize * 0.66;
    const root = new Container();
    const badge = new Graphics()
      .roundRect(-size / 2, -size / 2, size, size, size * 0.25)
      .fill(style.color)
      .stroke({ width: Math.max(1, this.cellSize * 0.05), color: 0xffffff, alpha: 0.85 });
    const icon = new Text({ text: style.icon, style: { fontSize: size * 0.6 } });
    icon.anchor.set(0.5);
    root.addChild(badge, icon);
    return root;
  }

  // ── Bombes ─────────────────────────────────────────────────────────────

  private syncBombs(): void {
    const bombs = this.store.bombs;
    for (const [id, sprite] of this.bombSprites) {
      if (!bombs.has(id)) {
        sprite.root.destroy({ children: true });
        this.bombSprites.delete(id);
      }
    }
    const now = performance.now();
    for (const [id, bomb] of bombs) {
      let sprite = this.bombSprites.get(id);
      if (!sprite) {
        sprite = { root: this.createBomb(), seenAt: bomb.seenAt, fuseMs: bomb.fuseMs };
        this.place(sprite.root, bomb.position);
        this.bombLayer.addChild(sprite.root);
        this.bombSprites.set(id, sprite);
      }
      // Pulsation de plus en plus rapide à l'approche de l'explosion.
      const progress = Math.min(1, (now - sprite.seenAt) / sprite.fuseMs);
      const pulse = Math.sin((now / 1000) * (4 + progress * 14) * Math.PI);
      sprite.root.scale.set(1 + pulse * (0.05 + progress * 0.08));
      const body = sprite.root.children[0] as Graphics;
      body.tint = progress > 0.75 && pulse > 0 ? 0xff5555 : 0xffffff;
    }
  }

  private createBomb(): Container {
    const c = this.cellSize;
    const root = new Container();
    const body = new Graphics()
      .circle(0, c * 0.05, c * 0.3)
      .fill(0x1a1a1a)
      .stroke({ width: Math.max(1, c * 0.04), color: 0x000000 })
      .circle(-c * 0.1, -c * 0.05, c * 0.08)
      .fill({ color: 0xffffff, alpha: 0.35 });
    const fuse = new Graphics()
      .moveTo(c * 0.12, -c * 0.2)
      .quadraticCurveTo(c * 0.2, -c * 0.38, c * 0.3, -c * 0.32)
      .stroke({ width: Math.max(1, c * 0.05), color: 0xc8a165 })
      .circle(c * 0.3, -c * 0.32, c * 0.07)
      .fill(0xffd54f);
    root.addChild(body, fuse);
    return root;
  }

  // ── Explosions ─────────────────────────────────────────────────────────

  private drawExplosions(): void {
    const g = this.explosionLayer;
    g.clear();
    const now = performance.now();
    const c = this.cellSize;
    for (const explosion of this.store.explosions) {
      const alpha = Math.max(0, 1 - (now - explosion.startedAt) / EXPLOSION_DISPLAY_MS);
      for (const cell of explosion.cells) {
        const px = cell.x * c;
        const py = cell.y * c;
        g.rect(px + c * 0.04, py + c * 0.04, c * 0.92, c * 0.92).fill({ color: 0xff6d00, alpha });
        g.rect(px + c * 0.22, py + c * 0.22, c * 0.56, c * 0.56).fill({ color: 0xffe082, alpha });
      }
    }
  }

  // ── Joueurs ────────────────────────────────────────────────────────────

  private syncPlayers(deltaMs: number): void {
    const players = this.store.players;
    for (const [id, sprite] of this.playerSprites) {
      if (!players.has(id)) {
        sprite.root.destroy({ children: true });
        this.playerSprites.delete(id);
      }
    }
    for (const [id, player] of players) {
      let sprite = this.playerSprites.get(id);
      if (!sprite) {
        sprite = this.createPlayer(player);
        this.playerLayer.addChild(sprite.root);
        this.playerSprites.set(id, sprite);
      }
      this.animatePlayer(sprite, player, deltaMs);
    }
  }

  private createPlayer(player: PlayerState): PlayerSprite {
    const c = this.cellSize;
    const color = playerColor(this.store.playerIndex(player.id));
    const isLocal = player.id === this.store.localPlayerId;
    const root = new Container();

    const shadow = new Graphics()
      .ellipse(0, c * 0.3, c * 0.3, c * 0.1)
      .fill({ color, alpha: isLocal ? 0.85 : 0.5 });

    let body: Sprite | Graphics;
    if (this.frames) {
      const sprite = new Sprite(this.frames.idle[0]);
      sprite.anchor.set(0.5, 0.5);
      sprite.scale.set((c * SPRITE_SCALE_FACTOR) / FRAME_SIZE);
      sprite.tint = color;
      body = sprite;
    } else {
      body = new Graphics().circle(0, 0, c * 0.32).fill(color).stroke({ width: 2, color: 0xffffff });
    }

    const label = new Text({
      text: isLocal ? `${player.name} (vous)` : player.name,
      style: {
        fontFamily: 'Arial',
        fontSize: Math.max(10, Math.round(c * 0.26)),
        fontWeight: 'bold',
        fill: isLocal ? 0xffe082 : 0xffffff,
        stroke: { color: 0x000000, width: 3 },
      },
    });
    label.anchor.set(0.5, 1);
    label.y = -c * 0.45;

    root.addChild(shadow, body, label);
    const { x, y } = this.cellCenter(player.position);
    root.position.set(x, y);
    return { root, body, label, x, y, facing: 1, frameIndex: 0, frameTimer: 0, walking: false };
  }

  private animatePlayer(sprite: PlayerSprite, player: PlayerState, deltaMs: number): void {
    const target = this.cellCenter(player.position);
    const dx = target.x - sprite.x;
    const dy = target.y - sprite.y;
    const distance = Math.hypot(dx, dy);
    const step = (this.cellSize * deltaMs) / STEP_TWEEN_MS;

    if (distance > this.cellSize * 3 || distance <= step) {
      sprite.x = target.x;
      sprite.y = target.y;
    } else {
      sprite.x += (dx / distance) * step;
      sprite.y += (dy / distance) * step;
    }
    if (Math.abs(dx) > 0.5) sprite.facing = dx < 0 ? -1 : 1;
    sprite.root.position.set(sprite.x, sprite.y);
    // Les personnages plus bas à l'écran passent devant.
    sprite.root.zIndex = sprite.y;

    const walking = distance > 0.5;
    if (walking !== sprite.walking) {
      sprite.walking = walking;
      sprite.frameIndex = 0;
      sprite.frameTimer = 0;
    }

    if (this.frames && sprite.body instanceof Sprite) {
      const frames = walking ? this.frames.walk : this.frames.idle;
      const frameMs = walking ? 70 : 140;
      sprite.frameTimer += deltaMs;
      while (sprite.frameTimer >= frameMs) {
        sprite.frameTimer -= frameMs;
        sprite.frameIndex = (sprite.frameIndex + 1) % frames.length;
      }
      sprite.body.texture = frames[sprite.frameIndex % frames.length];
      const scale = (this.cellSize * SPRITE_SCALE_FACTOR) / FRAME_SIZE;
      sprite.body.scale.set(scale * sprite.facing, scale);
    }

    sprite.root.alpha = player.alive ? 1 : 0.25;
    sprite.label.visible = player.alive;
  }

  // ── Utilitaires ────────────────────────────────────────────────────────

  private cellCenter(position: Position): { x: number; y: number } {
    return {
      x: position.x * this.cellSize + this.cellSize / 2,
      y: position.y * this.cellSize + this.cellSize / 2,
    };
  }

  private place(target: Container, position: Position): void {
    const { x, y } = this.cellCenter(position);
    target.position.set(x, y);
  }
}

/** Découpe une planche de sprites horizontale en images de 100×100 px. */
function splitSpritesheet(texture: Texture, frameCount: number): Texture[] {
  return Array.from(
    { length: frameCount },
    (_, i) =>
      new Texture({
        source: texture.source,
        frame: new Rectangle(i * FRAME_SIZE, 0, FRAME_SIZE, FRAME_SIZE),
      }),
  );
}

/** Charge les animations du soldat ; `null` si les images sont indisponibles. */
async function loadCharacterFrames(): Promise<CharacterFrames | null> {
  try {
    const [idle, walk] = (await Promise.all([
      Assets.load(soldierIdlePath),
      Assets.load(soldierWalkPath),
    ])) as [Texture, Texture];
    return { idle: splitSpritesheet(idle, 6), walk: splitSpritesheet(walk, 8) };
  } catch (error) {
    console.warn('Sprites indisponibles, affichage simplifié des joueurs :', error);
    return null;
  }
}
