import { Application, Assets, Container, Graphics, Rectangle, Sprite, Text, Texture } from 'pixi.js';
import soldierIdlePath from '../assets/sprites/Soldier_Idle.png';
import soldierWalkPath from '../assets/sprites/Soldier_Walk.png';
import { cellKey, EXPLOSION_DISPLAY_MS, type GameStore } from '../model/GameStore';
import type { PlayerState, Position, PowerUpKind, TileKind } from '../protocol/types';
import { BOARD, playerColor, POWER_UP_STYLES } from './palette';

/** Taille (px) d'une image des planches de sprites du soldat. */
const FRAME_SIZE = 100;
/** Le soldat n'occupe qu'une petite partie de son image : facteur d'agrandissement. */
const SPRITE_SCALE_FACTOR = 4.4;
/** Espace (px) réservé en haut de l'écran au HUD. */
const HUD_TOP_PX = 72;
/** Marge (px) autour du plateau. */
const MARGIN_PX = 28;
/** Durée (ms) que met un personnage à glisser d'une case à la suivante. */
const STEP_TWEEN_MS = 110;
/** Part de la case occupée par la face supérieure d'un bloc (le reste est sa face avant). */
const BLOCK_TOP = 0.76;

/** Images d'animation du personnage. */
interface CharacterFrames {
  idle: Texture[];
  walk: Texture[];
}

/** Représentation graphique d'un joueur et son état d'animation. */
interface PlayerSprite {
  root: Container;
  body: Sprite | Graphics;
  tag: Container;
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
  body: Container;
  spark: Graphics;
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
  private readonly frameLayer = new Graphics();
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
      backgroundColor: BOARD.background,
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

    // Les étiquettes utilisent la police de l'interface : on attend qu'elle soit prête.
    await document.fonts?.load('900 16px Rubik').catch(() => undefined);
    this.frames = await loadCharacterFrames();
    if (this.disposed) return;

    this.playerLayer.sortableChildren = true;
    this.board.addChild(
      this.frameLayer,
      this.tilesLayer,
      this.powerUpLayer,
      this.bombLayer,
      this.explosionLayer,
      this.playerLayer,
    );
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

    this.drawFrame(width, height);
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

  /** Socle de l'arène : contour épais et ombre portée, sous la grille. */
  private drawFrame(width: number, height: number): void {
    const c = this.cellSize;
    const w = width * c;
    const h = height * c;
    const pad = Math.max(4, c * 0.12);
    this.frameLayer
      .clear()
      .roundRect(-pad, -pad + c * 0.25, w + pad * 2, h + pad * 2, pad * 2)
      .fill(BOARD.ink)
      .roundRect(-pad, -pad, w + pad * 2, h + pad * 2, pad * 2)
      .fill(BOARD.ink);
  }

  private drawTiles(): void {
    const grid = this.store.grid;
    if (!grid) return;
    const g = this.tilesLayer;
    g.clear();

    const isBlock = (x: number, y: number): boolean => {
      const tile = grid.tiles[y]?.[x];
      return tile === 'indestructible_wall' || tile === 'destructible_wall';
    };

    // 1. Herbe en damier, avec quelques touffes.
    for (let y = 0; y < grid.height; y++) {
      for (let x = 0; x < grid.width; x++) this.drawGrass(g, x, y);
    }
    // 2. Ombre portée des blocs sur l'herbe (lumière venant du haut à gauche).
    for (let y = 0; y < grid.height; y++) {
      for (let x = 0; x < grid.width; x++) {
        if (isBlock(x, y)) this.drawBlockShadow(g, x, y, !isBlock(x + 1, y), !isBlock(x, y + 1));
      }
    }
    // 3. Blocs.
    for (let y = 0; y < grid.height; y++) {
      for (let x = 0; x < grid.width; x++) {
        const tile = grid.tiles[y][x];
        const border = x === 0 || y === 0 || x === grid.width - 1 || y === grid.height - 1;
        this.drawBlock(g, tile, x, y, border);
      }
    }
    this.drawnGridVersion = this.store.gridVersion;
  }

  private drawGrass(g: Graphics, x: number, y: number): void {
    const c = this.cellSize;
    const px = x * c;
    const py = y * c;
    g.rect(px, py, c, c).fill((x + y) % 2 === 0 ? BOARD.grassA : BOARD.grassB);
    if ((x * 7 + y * 13) % 5 === 0) {
      const tx = px + c * 0.3;
      const ty = py + c * 0.62;
      g.moveTo(tx, ty)
        .lineTo(tx + c * 0.06, ty - c * 0.14)
        .moveTo(tx + c * 0.12, ty)
        .lineTo(tx + c * 0.14, ty - c * 0.16)
        .moveTo(tx + c * 0.24, ty)
        .lineTo(tx + c * 0.2, ty - c * 0.12)
        .stroke({ width: Math.max(1, c * 0.04), color: BOARD.grassTuft, cap: 'round' });
    }
  }

  private drawBlockShadow(g: Graphics, x: number, y: number, right: boolean, below: boolean): void {
    const c = this.cellSize;
    const shadow = { color: BOARD.shadow, alpha: 0.28 };
    if (right) g.rect((x + 1) * c, y * c + c * 0.2, c * 0.16, c * 0.8).fill(shadow);
    if (below) g.rect(x * c + c * 0.16, (y + 1) * c, c * 0.84, c * 0.18).fill(shadow);
  }

  private drawBlock(g: Graphics, tile: TileKind, x: number, y: number, border: boolean): void {
    const c = this.cellSize;
    const px = x * c;
    const py = y * c;
    const line = Math.max(1, c * 0.045);
    const topH = c * BLOCK_TOP;

    if (tile === 'indestructible_wall') {
      const top = border ? BOARD.rampartTop : BOARD.stoneTop;
      const front = border ? BOARD.rampartFront : BOARD.stoneFront;
      g.rect(px, py + topH, c, c - topH).fill(front);
      g.roundRect(px, py, c, topH, c * 0.08).fill(top);
      if (!border) {
        // Plaque rivetée : biseau clair et quatre rivets.
        const inset = c * 0.14;
        g.roundRect(px + inset, py + inset * 0.8, c - inset * 2, topH - inset * 1.6, c * 0.06)
          .stroke({ width: line, color: BOARD.stoneLight, alpha: 0.9 });
        for (const [rx, ry] of [
          [0.24, 0.2],
          [0.76, 0.2],
          [0.24, 0.56],
          [0.76, 0.56],
        ]) {
          g.circle(px + c * rx, py + c * ry, c * 0.035).fill(BOARD.stoneFront);
        }
      }
      g.rect(px, py, c, c).stroke({ width: line, color: BOARD.ink, alignment: 1 });
    } else if (tile === 'destructible_wall') {
      g.rect(px, py + topH, c, c - topH).fill(BOARD.brickFront);
      g.rect(px, py, c, topH).fill(BOARD.brickTop);
      // Joints de briques en quinconce.
      const rows = 3;
      const rowH = topH / rows;
      for (let r = 1; r < rows; r++) g.moveTo(px, py + r * rowH).lineTo(px + c, py + r * rowH);
      for (let r = 0; r < rows; r++) {
        const offset = r % 2 === 0 ? 0.5 : 0.25;
        const xs = r % 2 === 0 ? [offset] : [offset, offset + 0.5];
        for (const fx of xs) g.moveTo(px + c * fx, py + r * rowH).lineTo(px + c * fx, py + (r + 1) * rowH);
      }
      g.stroke({ width: line, color: BOARD.mortar, alpha: 0.85 });
      g.moveTo(px, py + topH).lineTo(px + c, py + topH).stroke({ width: line, color: BOARD.ink, alpha: 0.6 });
      g.rect(px, py, c, c).stroke({ width: line, color: BOARD.ink, alignment: 1 });
    }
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
      // Le badge flotte légèrement au-dessus de sa case.
      const phase = this.elapsedMs / 260 + powerUp.position.x * 1.7;
      const badge = sprite.children[1];
      badge.y = Math.sin(phase) * this.cellSize * 0.05 - this.cellSize * 0.04;
    }
  }

  private createPowerUp(kind: PowerUpKind): Container {
    const c = this.cellSize;
    const size = c * 0.74;
    const line = Math.max(1.5, c * 0.05);
    const root = new Container();
    const shadow = new Graphics().ellipse(0, size * 0.48, size * 0.42, size * 0.12).fill({ color: BOARD.shadow, alpha: 0.35 });
    const badge = new Container();
    const panel = new Graphics()
      .roundRect(-size / 2, -size / 2 + c * 0.05, size, size, size * 0.24)
      .fill(BOARD.ink)
      .roundRect(-size / 2, -size / 2, size, size, size * 0.24)
      .fill(POWER_UP_STYLES[kind].color)
      .stroke({ width: line, color: BOARD.ink })
      .roundRect(-size / 2 + line * 1.5, -size / 2 + line * 1.5, size - line * 3, size * 0.28, size * 0.14)
      .fill({ color: 0xffffff, alpha: 0.25 });
    badge.addChild(panel, drawPowerUpIcon(kind, size * 0.62, line));
    root.addChild(shadow, badge);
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
        sprite = this.createBomb(bomb.seenAt, bomb.fuseMs);
        this.place(sprite.root, bomb.position);
        this.bombLayer.addChild(sprite.root);
        this.bombSprites.set(id, sprite);
      }
      // La bombe gonfle de plus en plus vite et rougit à l'approche de l'explosion.
      const progress = Math.min(1, (now - sprite.seenAt) / sprite.fuseMs);
      const pulse = Math.sin((now / 1000) * (5 + progress * 16) * Math.PI);
      sprite.body.scale.set(1 + pulse * (0.04 + progress * 0.08), 1 - pulse * (0.03 + progress * 0.05));
      const glowing = progress > 0.7 && pulse > 0;
      (sprite.body.children[0] as Graphics).tint = glowing ? 0xff7a6b : 0xffffff;
      sprite.spark.visible = Math.floor(now / 70) % 2 === 0 || progress < 0.2;
      sprite.spark.scale.set(0.8 + ((now / 90) % 1) * 0.5);
    }
  }

  private createBomb(seenAt: number, fuseMs: number): BombSprite {
    const c = this.cellSize;
    const r = c * 0.32;
    const line = Math.max(1.5, c * 0.05);
    const root = new Container();
    const shadow = new Graphics().ellipse(0, c * 0.36, r * 1.05, r * 0.32).fill({ color: BOARD.shadow, alpha: 0.4 });
    const body = new Container();
    body.y = c * 0.06;
    const sphere = new Graphics()
      .circle(0, 0, r)
      .fill(BOARD.bomb)
      .stroke({ width: line, color: BOARD.ink })
      .circle(-r * 0.35, -r * 0.35, r * 0.28)
      .fill({ color: 0xffffff, alpha: 0.4 })
      .circle(-r * 0.15, -r * 0.6, r * 0.1)
      .fill({ color: 0xffffff, alpha: 0.6 });
    const cap = new Graphics()
      .roundRect(-r * 0.28, -r * 1.18, r * 0.56, r * 0.42, r * 0.08)
      .fill(BOARD.bombCap)
      .stroke({ width: line, color: BOARD.ink });
    cap.rotation = 0.35;
    const fuse = new Graphics()
      .moveTo(r * 0.38, -r * 1.02)
      .quadraticCurveTo(r * 0.7, -r * 1.6, r * 1.05, -r * 1.3)
      .stroke({ width: line * 1.2, color: BOARD.fuse, cap: 'round' });
    const spark = drawStar(r * 0.36, BOARD.spark, BOARD.sparkHot);
    spark.position.set(r * 1.05, -r * 1.3);
    body.addChild(sphere, cap, fuse, spark);
    root.addChild(shadow, body);
    return { root, body, spark, seenAt, fuseMs };
  }

  // ── Explosions ─────────────────────────────────────────────────────────

  /** Flammes en croix : chaque case se relie à ses voisines touchées par la même bombe. */
  private drawExplosions(): void {
    const g = this.explosionLayer;
    g.clear();
    const now = performance.now();
    const c = this.cellSize;
    const layers = [
      { width: 0.92, color: BOARD.flameOuter },
      { width: 0.62, color: BOARD.flameMid },
      { width: 0.3, color: BOARD.flameCore },
    ];

    for (const explosion of this.store.explosions) {
      const t = Math.min(1, (now - explosion.startedAt) / EXPLOSION_DISPLAY_MS);
      const life = 1 - t;
      // Les flammes jaillissent (15 % du temps), puis se rétractent.
      const swell = t < 0.15 ? 0.6 + (t / 0.15) * 0.4 : 1 - ((t - 0.15) / 0.85) * 0.5;
      const cells = new Set(explosion.cells.map(cellKey));
      const has = (x: number, y: number): boolean => cells.has(`${x},${y}`);

      for (const layer of layers) {
        const w = c * layer.width * Math.min(1, swell);
        for (const cell of explosion.cells) {
          const cx = cell.x * c + c / 2;
          const cy = cell.y * c + c / 2;
          const left = has(cell.x - 1, cell.y);
          const right = has(cell.x + 1, cell.y);
          const up = has(cell.x, cell.y - 1);
          const down = has(cell.x, cell.y + 1);
          if (left || right) {
            const x0 = left ? cell.x * c : cx - w / 2;
            const x1 = right ? (cell.x + 1) * c : cx + w / 2;
            g.roundRect(x0, cy - w / 2, x1 - x0, w, w / 2);
          }
          if (up || down) {
            const y0 = up ? cell.y * c : cy - w / 2;
            const y1 = down ? (cell.y + 1) * c : cy + w / 2;
            g.roundRect(cx - w / 2, y0, w, y1 - y0, w / 2);
          }
          g.circle(cx, cy, w / 2);
        }
        g.fill({ color: layer.color, alpha: Math.min(1, life * 1.6) });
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
    const line = Math.max(1.5, c * 0.045);
    const root = new Container();

    const ground = new Graphics()
      .ellipse(0, c * 0.32, c * 0.34, c * 0.12)
      .fill({ color: BOARD.shadow, alpha: 0.35 })
      .ellipse(0, c * 0.32, c * 0.34, c * 0.12)
      .stroke({ width: line * 1.4, color, alpha: isLocal ? 1 : 0.8 });

    let body: Sprite | Graphics;
    if (this.frames) {
      const sprite = new Sprite(this.frames.idle[0]);
      sprite.anchor.set(0.5, 0.5);
      sprite.scale.set((c * SPRITE_SCALE_FACTOR) / FRAME_SIZE);
      sprite.tint = color;
      body = sprite;
    } else {
      body = new Graphics().circle(0, 0, c * 0.32).fill(color).stroke({ width: line, color: BOARD.ink });
    }

    const tag = this.createNameTag(isLocal ? 'VOUS' : player.name, isLocal ? 0xffd23f : color);
    tag.y = -c * 0.62;

    root.addChild(ground, body, tag);
    const { x, y } = this.cellCenter(player.position);
    root.position.set(x, y);
    return { root, body, tag, x, y, facing: 1, frameIndex: 0, frameTimer: 0, walking: false };
  }

  /** Étiquette de nom en forme de pastille, avec une petite pointe vers le joueur. */
  private createNameTag(text: string, color: number): Container {
    const c = this.cellSize;
    const tag = new Container();
    const label = new Text({
      text,
      style: {
        fontFamily: 'Rubik, Arial, sans-serif',
        fontSize: Math.max(11, Math.round(c * 0.24)),
        fontWeight: '900',
        fill: BOARD.ink,
      },
    });
    label.anchor.set(0.5);
    const padX = c * 0.12;
    const w = label.width + padX * 2;
    const h = label.height + c * 0.04;
    const line = Math.max(1.5, c * 0.04);
    const pill = new Graphics()
      .moveTo(-c * 0.07, h / 2 - 1)
      .lineTo(0, h / 2 + c * 0.09)
      .lineTo(c * 0.07, h / 2 - 1)
      .fill(BOARD.ink)
      .roundRect(-w / 2, -h / 2, w, h, h / 2)
      .fill(color)
      .stroke({ width: line, color: BOARD.ink });
    tag.addChild(pill, label);
    return tag;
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

    // L'étiquette flotte doucement ; un joueur éliminé devient un fantôme grisé.
    sprite.tag.y = -this.cellSize * 0.62 + Math.sin(this.elapsedMs / 300) * this.cellSize * 0.03;
    sprite.root.alpha = player.alive ? 1 : 0.3;
    sprite.tag.visible = player.alive;
    if (sprite.body instanceof Sprite && !player.alive) sprite.body.tint = 0x777777;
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

/** Étincelle à huit branches (bout de la mèche). */
function drawStar(radius: number, color: number, glow: number): Graphics {
  const points: number[] = [];
  for (let i = 0; i < 16; i++) {
    const r = i % 2 === 0 ? radius : radius * 0.45;
    const a = (i / 16) * Math.PI * 2;
    points.push(Math.cos(a) * r, Math.sin(a) * r);
  }
  return new Graphics().circle(0, 0, radius * 0.9).fill({ color: glow, alpha: 0.45 }).poly(points).fill(color);
}

/** Icône d'un bonus, centrée sur (0, 0), dans un carré de `size` px. */
function drawPowerUpIcon(kind: PowerUpKind, size: number, line: number): Graphics {
  const s = size / 2;
  const g = new Graphics();
  if (kind === 'extra_bomb') {
    g.moveTo(s * 0.25, -s * 0.5)
      .quadraticCurveTo(s * 0.5, -s * 0.95, s * 0.8, -s * 0.75)
      .stroke({ width: line, color: BOARD.fuse, cap: 'round' })
      .circle(-s * 0.08, s * 0.12, s * 0.62)
      .fill(BOARD.bomb)
      .stroke({ width: line, color: BOARD.ink })
      .circle(-s * 0.3, -s * 0.1, s * 0.16)
      .fill({ color: 0xffffff, alpha: 0.5 })
      .circle(s * 0.8, -s * 0.75, s * 0.16)
      .fill(BOARD.spark);
  } else if (kind === 'increase_range') {
    g.moveTo(0, -s)
      .bezierCurveTo(s * 0.35, -s * 0.45, s * 0.85, -s * 0.15, s * 0.7, s * 0.45)
      .bezierCurveTo(s * 0.55, s * 0.95, -s * 0.55, s * 0.95, -s * 0.7, s * 0.45)
      .bezierCurveTo(-s * 0.8, 0, -s * 0.45, -s * 0.2, -s * 0.3, -s * 0.55)
      .bezierCurveTo(-s * 0.1, -s * 0.3, -s * 0.05, -s * 0.6, 0, -s)
      .closePath()
      .fill(BOARD.flameOuter)
      .stroke({ width: line, color: BOARD.ink })
      .moveTo(0, -s * 0.15)
      .bezierCurveTo(s * 0.25, s * 0.1, s * 0.45, s * 0.3, s * 0.3, s * 0.55)
      .bezierCurveTo(s * 0.15, s * 0.8, -s * 0.15, s * 0.8, -s * 0.3, s * 0.55)
      .bezierCurveTo(-s * 0.45, s * 0.3, -s * 0.2, s * 0.1, 0, -s * 0.15)
      .closePath()
      .fill(BOARD.flameMid);
  } else {
    g.poly([s * 0.2, -s, -s * 0.65, s * 0.15, -s * 0.05, s * 0.15, -s * 0.25, s, s * 0.7, -s * 0.2, s * 0.08, -s * 0.2])
      .fill(BOARD.flameMid)
      .stroke({ width: line, color: BOARD.ink });
  }
  return g;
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
