# Run Modes

## FR

### Web development

```bash
npm run dev
```

- API: `http://127.0.0.1:8787`
- Admin: `http://127.0.0.1:4173`
- Player: `http://127.0.0.1:4173/player?instance=1`

### Web production-like runtime

```bash
npm run build
npm run prod
```

### Electron admin (dev)

```bash
npm run desktop
```

### Electron admin (renderer build + local run)

```bash
npm run desktop:win
```

### Electron player (fullscreen)

```bash
npm run desktop:player
```

### Player Debian depuis une console sans bureau

```bash
dk-player-kiosk
```

Le paquet Debian lance l'application Electron sur l'écran connecté. Sans session
graphique déjà ouverte, le lanceur démarre Xorg minimal via `xinit`; aucun
bureau complet, Cage ou Chromium séparé n'est utilisé.

### Windows packaging

- `npm run package:admin:win`
- `npm run package:player:win`

## EN

The project currently supports three runtime families:

- web runtime for development and Node.js deployments,
- Electron admin for local Windows supervision,
- Electron player for dedicated fullscreen signage playback.

Use `npm run dev`, `npm run desktop`, or `npm run desktop:player` depending on the surface you need to validate.

On Debian without a desktop environment, launch the packaged Electron Player
from a local console using `dk-player-kiosk`. It starts a minimal Xorg session
with `xinit` when needed; no separate Cage or Chromium installation is used.
