# Mini Golf Party v13

Complete deployable build.

## Key fixes

- Hole 7, 8 and 9 use the uploaded V2 boundary overlays.
- Hole 9 has 300% shot range while keeping the power meter speed unchanged.
- Red/out/tree zones add +1 once per shot and use bunker-speed friction instead of stopping dead.
- Slow balls near the cup are captured into the hole.
- Post-landing trajectory dots are white for better contrast.
- Start/hole detection uses connected components to pick the pink square and compact yellow cup marker.

## Structure

- `public/maps/hole1.png` to `hole9.png`: visible clean artwork.
- `public/zones/hole1.png` to `hole9.png`: invisible physics masks.

## Run

```bash
npm install
npm start
```

Do not upload `node_modules` to GitHub.
