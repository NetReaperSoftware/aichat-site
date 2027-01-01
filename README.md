# AiChat site

A website where signed-in users chat with AI characters. It runs on one PC, and can be shared from there through Tailscale.

- `web/`: React front end. Reads and changes the user's own chats directly in Supabase.
- `backend/`: Express server. Checks the login, builds prompts, and streams replies from KoboldCpp.
- `supabase/migrations/`: tables, access rules and functions.

The prompts in character cards are private: the system prompt, writing rules and example dialogue never reach the browser. Everyone signed in can read a card's description, personality, scenario and first message on the details screen. Paragraphs in the description that start with a label, such as `Background:`, get their own heading there. The backend reads the cards from `../characters`, outside this repository (or from `CHARACTERS_DIR`).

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

## Go live

`npm run live` builds the site and serves everything on one address, http://127.0.0.1:3100. It refuses to start while public sign-ups are on in Supabase. [Tailscale](https://tailscale.com) then gives that address HTTPS and a name:

- `tailscale serve 3100`: only for devices in your own Tailscale network.
- `tailscale funnel 3100`: for everyone on the internet. Only accounts that you added in Supabase can log in.

Both stop when you close them. Never share port 5001 (the model) or 5173 (the development server).

## Check

| Command | What it does |
| --- | --- |
| `npm run typecheck` | Checks the types in both parts |
| `npm test` | Runs the tests, with stand-ins for Supabase and the model |
| `npm run build` | Builds the front end into `web/dist`, for `npm run live` |

## Characters made by users

Users fill in a form, and only they can see the result. The database keeps the answers, and `backend/src/services/characterForm.ts` turns them into a Character Card V2 with the site's own writing rules. The chosen rating, SFW or 18+, decides the default system prompt and instructions (`RATING_PROMPTS`). Changing those rules there changes every created character, also existing ones. These characters must be 18 or older. The finished card can be downloaded.

## Stars

Users can give each character one to five stars on the details screen. The average is also on the character cards. Everyone signed in sees the average and the number of ratings, but not who gave them. This is separate from a card's `rating`, which is SFW or 18+.

## How replies work

- Replies are sent as one JSON object per line: `saved`, `waiting`, `writing`, `token`, then `done` or `error`.
- The model writes one reply at a time. Others wait in line, with one active reply per user.
- Stopping, or leaving the chat, keeps what was written so far.
- Characters know the user's name and short description, which are part of the profile and used in every chat.
- A chat has no, one or two characters. With two, the prompt leaves out their scenarios, and each reply is written for one of them: whoever the message names, or else whoever did not speak last. A card can hold a shorter `data.extensions.aichat.group_description` for these chats.
- An 18+ character only shares a chat with characters whose card says `"adult": true` or is 18+ too.
- Each chat can have its own temperature, reply length, repetition penalty and Min P. Empty values follow the defaults.
- Defaults and limits are in `backend/src/config.ts`.
