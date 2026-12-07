# Client Bomberman Arena (Electron + TypeScript + PixiJS)

Le client affiche le jeu et capte les entrées du joueur. Il ne contient
**aucune règle de jeu** : collisions, explosions et victoire sont décidées par
le serveur, le client se contente d'afficher l'état qu'il reçoit.

## Lancer le client

```bash
# 1. Serveur (dans backend/)
npm install
npm run dev            # écoute sur http://localhost:3000

# 2. Client (dans client/)
npm install
npm run dev            # ouvre la fenêtre Electron
```

- **Jouer en ligne** (`R`) : rejoint une salle d'attente sur le serveur. La
  partie démarre quand 2 à 4 joueurs sont présents et tous prêts.
- **Entraînement hors ligne** (`H`) : lance l'interface avec un faux serveur
  local (voir *Mocking*), sans réseau.
- **Paramètres** (`E`) : nom du joueur et adresse du serveur (pour jouer à
  plusieurs postes, par ex. `http://192.168.1.10:3000`). L'adresse par défaut
  peut aussi être fixée au build avec `VITE_SERVER_URL`.

Commandes en jeu : `ZQSD` / `WASD` / flèches pour se déplacer, `Espace` pour
poser une bombe, `Échap` pour le menu.

## Architecture : bus d'événements

Le code du rendu (`src/renderer/src/`) est découpé en couches qui ne se
connaissent pas : elles communiquent uniquement par un **bus d'événements
typé** (`core/EventBus.ts`, catalogue dans `core/events.ts`).

```
            intent:move / intent:plant-bomb / intent:ready
 Clavier ──────────────────────────────┐
 (input/KeyboardInput)                 ▼
                                   ┌────────┐   messages Socket.IO   ┌─────────┐
 Boutons ── intent:ready ────────► │  BUS   │ ◄───── net:* ───────── │ Réseau  │ ◄──► Serveur
 (ui/WaitingRoomView)              └────────┘ ────── intent:* ─────► │ (GameClient)
                                       │ net:*                       └─────────┘
                                       ▼
                                 model/GameStore ── store:changed ──► Vues
                                 (état local)                          render/GameRenderer (PixiJS)
                                                                       ui/HudView, ui/WaitingRoomView,
                                                                       ui/EndScreenView
```

| Dossier     | Rôle                                                                      |
| ----------- | ------------------------------------------------------------------------- |
| `protocol/` | Types des messages échangés avec le serveur (miroir du backend).          |
| `core/`     | Bus d'événements et catalogue des événements.                             |
| `network/`  | `SocketGameClient` (vrai serveur) et `MockGameClient` (faux serveur).     |
| `model/`    | `GameStore` : applique les messages `net:*` et publie `store:changed`.     |
| `input/`    | `KeyboardInput` : traduit le clavier en intentions `intent:*`.            |
| `render/`   | `GameRenderer` : dessine le `GameStore` avec PixiJS, à chaque image.      |
| `ui/`       | Vues HTML : salle d'attente, HUD, fin de partie, paramètres.              |
| `app/`      | `GameSession` assemble les couches ; `settings` gère les préférences.     |
| `menu/`     | Menu principal, menu Échap et navigation entre les écrans.               |

Conséquences :

- le rendu ne connaît pas la socket, et le réseau ne connaît pas PixiJS ;
- seul `GameSession` choisit la source de données : remplacer le serveur par
  un mock ne touche ni au rendu ni aux entrées.

## Mocking (interface hors ligne)

`network/MockGameClient.ts` implémente la même interface `GameClient` que le
client réseau et publie les mêmes événements `net:*`, avec des données
fabriquées localement : salle d'attente avec un bot déjà prêt, grille générée,
bot qui se déplace au hasard, bombes, explosions et bonus. Ses règles sont
volontairement simplifiées ; il sert à développer et tester l'interface sans
serveur.

## Tests

```bash
npm run test:unit          # tests unitaires (bus, modèle, clavier, réseau, mock, paramètres)

# Scénario de bout en bout contre un vrai serveur (ignoré sans SERVER_URL) :
SERVER_URL=http://localhost:3000 npm run test:integration
```

Les tests tournent sous Node, sans navigateur : la logique testée (bus,
modèle, entrées, réseau) ne dépend ni du DOM ni de PixiJS. La socket est
remplacée par une fausse socket dans `SocketGameClient.test.ts`.
