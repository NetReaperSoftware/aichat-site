# AiChat site

A website where signed-in users chat with AI characters. This version runs on one PC only.

- `web/`: React front end. Reads and changes the user's own chats directly in Supabase.
- `backend/`: Express server. Checks the login, builds prompts, and streams replies from KoboldCpp.
- `supabase/migrations/`: tables, access rules and functions.

Character cards are private. The backend reads them from `../characters`, outside this repository (or from `CHARACTERS_DIR`).

In a card, `data.extensions.aichat` holds the `tagline` and the `rating`: `"sfw"` or `"nsfw"`. A card without a rating, or with an `nsfw` tag, counts as 18+. Suggested `tags` are listed in `web/src/tags.ts`; others work too.

## Set up

Needs Node 24 or newer, and KoboldCpp on `127.0.0.1:5001`.

1. Run `npm install`.
2. Create a Supabase project. Turn off public sign-ups, and add the accounts under Authentication > Users.
3. Run the files in `supabase/migrations/` in the SQL Editor, in order.
4. Copy `.env.example` to `.env` in both `backend/` and `web/`, and fill in the project URL and **publishable** key. Never use the secret or `service_role` key.
5. Run `npm run check-access` and log in with two accounts. It confirms that neither can reach the other's chats.

## Run

In two terminals: `npm start --workspace backend` and `npm run dev --workspace web`. Then open http://127.0.0.1:5173.

`npm run preview` shows the site without Supabase. Its accounts and chats are kept in memory only.

## Check

| Command | What it does |
| --- | --- |
| `npm run typecheck` | Checks the types in both parts |
| `npm test` | Runs the tests, with stand-ins for Supabase and the model |
| `npm run build` | Builds the front end into `web/dist` |

## How replies work

- Replies are sent as one JSON object per line: `saved`, `waiting`, `writing`, `token`, then `done` or `error`.
- The model writes one reply at a time. Others wait in line, with one active reply per user.
- Stopping, or leaving the chat, keeps what was written so far.
- Characters know the user's name and short description, which are part of the profile and used in every chat.
- A chat has no, one or two characters. With two, the prompt leaves out their scenarios, and each reply is written for one of them: whoever the message names, or else whoever did not speak last. A card can hold a shorter `data.extensions.aichat.group_description` for these chats.
- An 18+ character only shares a chat with characters whose card says `"adult": true` or is 18+ too.
- Each chat can have its own temperature, reply length, repetition penalty and Min P. Empty values follow the defaults.
- Defaults and limits are in `backend/src/config.ts`.
