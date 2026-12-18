# Trained signs

One folder per signer: `data/signs/david/` and `data/signs/alex/`. The app
loads every `.json` file in every folder here and uses all takes together.

## Branches

- `toggle-tracking` holds the recogniser and the training screen. Pull it to
  train on your own body.
- `trained-signs` is `toggle-tracking` plus the recorded takes. Push your
  takes there.

## Add or update your takes

1. `git switch trained-signs`, then `git pull`.
2. Start the app and record your takes in **ASL words** mode (see
   `ASL-TRAINING.md`).
3. Type your name in the box next to **Export my takes** and press the button.
   Chrome saves `yourname.json` to Downloads.
4. Move that file into your own folder, for example
   `data/signs/alex/alex.json`. Replace your old file if there is one.
5. Commit and push only your own folder:

   ```powershell
   git add data/signs/alex
   git commit -m "data: alex's sign takes"
   git push
   ```

6. Reload the app. Each phrase now counts your takes plus everyone else's.

Each person edits only their own folder, so two people never conflict.

## More words

Type the word in the **new word** box on the training screen and press
**Add word**. Record and export it like the others. A word with takes in this
folder shows up for everyone who pulls.

## What is in a file

Hand shapes and hand positions as numbers, 24 frames per take. No pictures
and no video. The takes in your browser stay there too. After your file is in
your folder, your own takes are counted twice on your laptop, which does no
harm. Press **Clear taught** to keep only the shared ones.
