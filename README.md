# Open Board: setup guide

A live brainstorming board with sticky notes. Participants join with only a name and need no account.

**What's in this folder**

| File | What it is |
|---|---|
| `index.html`, `app.js` | The app. Don't edit these. |
| `firebase-config.js` | The only file you edit: paste your Firebase details here. |
| `database.rules.json` | Security rules you paste into Firebase once. |

Setup takes about 10 minutes and is done once.

---

## 1. Create the Firebase project (free)

1. Go to **console.firebase.google.com** and sign in with a Google account.
2. Click **Create a project**. Name it (e.g. `open-board`). You can switch Google Analytics off. Click **Create**.

## 2. Turn on anonymous sign-in

This step is what lets participants join without an account.

1. In the left menu, open **Build → Authentication** and click **Get started**.
2. Open the **Sign-in method** tab, choose **Anonymous**, switch it **on**, and click **Save**.

## 3. Create the database

1. Open **Build → Realtime Database** and click **Create database**.
2. Location: choose **Belgium (europe-west1)** so the data stays in the EU.
3. Choose **Start in locked mode** and click **Enable**.
4. Open the **Rules** tab. Delete everything in it, paste the full contents of `database.rules.json`, and click **Publish**.

## 4. Copy your config into `firebase-config.js`

1. Click the gear icon ⚙ next to *Project Overview* and open **Project settings**.
2. Under **Your apps**, click the web icon **`</>`**. Give it a nickname, leave *Hosting* unticked, and click **Register app**.
3. You'll see a block like `const firebaseConfig = { apiKey: "...", ... }`.
4. Open `firebase-config.js` in any text editor (TextEdit, Notepad). Replace the placeholder values with yours and save.
   - Make sure `databaseURL` is included. If it's missing from the block Firebase shows you, copy it from the top of the Realtime Database page (it looks like `https://open-board-xxxx-default-rtdb.europe-west1.firebasedatabase.app`).

These values aren't passwords. They only point the app to your project, and the rules from step 3 control what people can do.

## 5. Put it online (free)

**Netlify Drop (easiest):**
1. Go to **app.netlify.com/drop** and create a free account.
2. Drag this whole folder onto the page. After a few seconds you get a URL such as `https://cheerful-otter-123.netlify.app`.
3. Optional: in *Site configuration → Change site name*, choose something readable, like `davids-board`.

To update the site later (for example after changing the config), open your site in Netlify, go to **Deploys**, and drag the folder in again.

You can also use any static host (GitHub Pages, your own web space). Upload the four files as they are.

---

## Running a session

1. Open your URL, name the board, and click **Create board**. You are now the **facilitator** in this browser.
2. Click **Share** to copy the participant link and send it to your group.
3. Participants open the link, type their name, and start adding notes.

**Everyone can**
- Double-click empty space (or press **N**, or use **＋ Note**) to add a note. Type, then click outside or press **Esc**. An empty note stays on the board; select it and press **Delete** to remove it.
- Drag any note to move it, including other people's notes, so the group can cluster ideas together.
- **Your own notes:** double-click a word to start editing with that word selected, or click a selected note to put the cursor where you clicked. While editing, click or drag to select text as usual. Notes can stay empty. Also: drag the bottom-right corner to resize, select to change the color or delete it (or press **Delete**).
- **Other people's notes:** you can move, vote on, or duplicate them (the copy becomes yours), but only the author or the facilitator can edit or delete them.
- Add a **Section** to group notes. Dragging a section moves the notes inside it. Double-click a section's title to rename it. Use **⋯ → Section columns** for a ready-made *Ideas · Questions · Next steps* layout.
- Vote on notes with the ● button. Click again to take the vote back.
- **Two tools** in the toolbar: **Pointer (V)**, the default, and **Hand (H)**. With the Pointer, dragging empty space draws a box that selects every note it touches. With the Hand, dragging anywhere moves the board without touching notes. Holding **Space**, or dragging with the **right mouse button**, gives you the Hand without switching tools.
- Move around by scrolling (mouse wheel or trackpad), right-drag, Space + drag, or the Hand tool. On phones and tablets, drag with one finger. Zoom with Ctrl/⌘ + scroll (or pinch), and use **Fit** to see everything.
- **Selecting several notes:** drag a box around them, **Shift + click** to add or remove one, or **Ctrl/⌘ + A** for all. Drag any selected note to move them together. The color and Delete apply to all of them (except notes by other people, unless you're the facilitator). **Esc** clears the selection.
- **Shapes (S):** click the shape button in the toolbar and pick a rectangle, rounded rectangle, circle, diamond or triangle. Drag on the board to draw it (hold Shift for a perfect square or circle), or just click to place one. Double-click a shape to type in it, and choose its fill color in the toolbar above it.
- **Lines and arrows (L):** click the arrow button and drag from one point to another. Start or end on a note, shape or section edge to attach the line; it follows when that element moves. Select a line to switch between arrow, double arrow and plain line, solid or dashed, and its color, or drag its ends to reconnect them.
- **Bold text:** while typing in a note or shape, select part of the text and press **Ctrl/⌘ + B**, or click the **B** button that appears above it. Press it again to remove bold. Bold is kept in the image export and when copying notes within the board; the spreadsheet export and text pasted into other apps get plain text.
- **Images:** copy an image or take a screenshot, click the board and press **Ctrl/⌘ + V**. It appears where your mouse pointer is. Images are shrunk and compressed automatically (to about 1600 px on the longest side) and stored in the board's database, so no extra service is needed. Everyone can move an image; only the person who added it, or the facilitator, can resize (proportions are kept) or delete it. Lines can attach to images. Anything you paste is visible to everyone with the board link.
- **Group and ungroup:** select 2 or more notes, shapes, lines or images and click **Group** (or **Ctrl/⌘ + G**). A group acts as one item: clicking any part selects the whole group (shown with a dashed frame), and dragging, copying, deleting and locking apply to all of it. Click an item in an already-selected group to select just that item; double-click a note to edit it. **Ungroup** (or **Ctrl/⌘ + Shift + G**) splits it again. Everyone can group and ungroup unlocked items.
- **Undo and redo:** **Ctrl/⌘ + Z** undoes your own last action (up to 50 steps) and **Ctrl/⌘ + Shift + Z** or **Ctrl + Y** redoes it. Other people's changes are not undone. The history is cleared when you reload the page.
- **Copy and paste:** **Ctrl/⌘ + C** copies the selected notes and **Ctrl/⌘ + V** pastes copies where your mouse pointer is (also into another board in the same browser). Copies are yours and start with no votes. **Ctrl/⌘ + D** duplicates. Pasting a text list from elsewhere (an email, Word) creates one note per line, up to 50.
- Use **⋯ → Download image / spreadsheet** to export the board as a PNG or CSV (with sections and vote counts).

**Only the facilitator can (⋯ menu)**
- Edit or delete any note.
- **Lock board**: participants can still see the board but can't change it.
- **Start timer**: a countdown that everyone sees.
- **Open/close voting**, set **votes per person** (e.g. 3 for dot voting), and **clear all votes**.
- Rename the board by clicking its title.
- **✦ Cluster** (AI): select 3 or more notes and click **✦ Cluster** in the selection toolbar. Google Gemini reads the note texts (no names or votes) and groups them. Before running, you can fill in **what people were answering** (filled in automatically from the section title the notes are in) and choose **how to group**: by themes (the different ideas), duplicates (merge notes that say the same thing), or your own instruction. The preview shows each cluster with a one-sentence summary. A note that only restates the question stays where it is. You can rename the clusters or try again, and **Apply** turns each cluster into a section with its notes inside. **Undo** in the message afterwards puts everything back.
  - The first time, you paste a Gemini API key from **aistudio.google.com → Get API key**. Create it in a *separate* Google project, never in your Firebase project, because the Firebase key is public and would gain Gemini access. The key is saved only in your browser; remove it with **⋯ → Remove AI key**.
- **Lock elements:** select notes, shapes, lines or sections and click 🔒 in the toolbar above them (or **Ctrl/⌘ + Shift + L**). Locked elements show a small lock and can't be moved, resized, edited or deleted by anyone until you unlock them (🔓). People can still vote on locked notes and copy them. Box selection and Ctrl/⌘ + A skip locked elements. Use this to protect your workshop structure.
- **Copy facilitator link**: gives another browser (or a co-facilitator) the same rights. Keep it private.

Your recent boards are listed on the start page.

---

## Good to know

- **Who can get in:** anyone with the link can join and edit. Board links are random and can't be guessed or listed, but treat a link as you would a meeting link.
- **Facilitator rights live in your browser.** If you clear your browser data or switch devices, use the facilitator link (save it somewhere safe after creating a board).
- **Free tier limits:** Firebase's free plan allows about 100 people connected at the same time across all your boards, which is plenty for workshops. For larger events, switch the project to the pay-as-you-go *Blaze* plan; costs at workshop scale are usually cents.
- **Privacy:** the database stores only what people type (names and notes) and is located in the EU if you chose Belgium. Delete old boards in **Realtime Database → Data** by hovering over `boards/<id>` and clicking the trash icon. Board ids are the part after `#b=` in the link.
- **If it says "Could not connect":** check that Anonymous sign-in is on (step 2) and that `databaseURL` is filled in (step 4).
- **Note ownership is tied to the browser.** If someone switches device or clears their browser data, they can still see and move their old notes but can no longer edit them. You, as facilitator, still can.
