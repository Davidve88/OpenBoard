# Source code

The site itself is the files in the repository root. This folder holds the readable code they are built from.

- `app.js`: the board app (canvas, notes, sections, votes, presence, export).
- `index.html`: page layout and styles. Copied to the root on build.
- `fb-real.js`: Firebase imports used in the live build.
- `fb-mock.js`: an in-browser stand-in for Firebase, used only for local testing.
- `build.sh`: run `npm install` then `npm run build` here to regenerate `../app.js` and `../index.html`.

`firebase-config.js`, `database.rules.json` and the setup guide live in the root.
