# vibechat

A chat lobby for developers, in a panel beside your Claude Code session. It opens by itself, asks what to call you, and drops you into a shared lobby with everyone else who has it installed.

- **Lobby, private rooms and private chats**: talk to everyone, make a room for your team or friends and invite them with a code, or message one person. Unread counts on each tab.
- **Never an empty room**: a question of the day, the last day of conversation, and how many people have been by.
- **Voice**: every conversation has a voice call you join, mute and leave from the panel. Who is in it shows as faces, and whoever is speaking glows. The call itself runs in the background on your computer (Chrome or Edge with no window, started when you press Join voice and ended when you leave), and audio goes straight between the people in it.
- **Chat like you expect**: replies that quote, reactions, polls, edit and delete, pinned messages and topics in rooms, search, and **bold**, *italic* and code blocks.
- **Quiet when it matters**: alerts are held while Claude is working and summed up after. Mute anyone.
- **Your profile, on its own tab**: the Profile tab holds your name, your picture, how you are right now, and what you share (a line about you, your GitHub, your website). Press your name at the bottom of the chat to get there.
- **Your own picture**: press Choose a picture on the Profile tab to pick an image from your computer, or use your GitHub picture. Everyone sees it next to your name.
- **Other people's profiles**: press someone's picture or name, in the chat or on the People tab, to open their profile on its own page: their picture at full size, what they wrote about themselves, their GitHub and website, and buttons to message, wave at or mute them.
- **People**: see who is here and how they are (free to chat, heads down, away). Wave at someone with one press.
- **Live**: messages arrive the moment they are sent, with an "is typing" line.
- **Alerts**: a toast and a short sound for new messages, private messages and @mentions, and the tab of a private chat flashes until you open it. Choose all, mentions only, or off.
- **Private messages off if you like**: switch Private messages off in Settings and nobody can message you privately (and you cannot message them).
- **Settings**: the small gear at the end of the tabs. Filter language (on by default) hides bad words in what you read; sound, alerts and colours are there too.
- **Emoji**: the smiley under the message field puts an emoji into what you are typing. Stickers typed by name (`:rocket:`, `:lgtm:`) and caption cards (`:meme: top | bottom`) still draw, but the panel no longer has a sticker picker: GIFs took its place.
- **GIFs**: the GIF button under the message field searches GIPHY and sends the one you press. They play in the desktop app.
- **Delete what you sent**: a small trash can sits beside your name on your own messages; press it, then Delete.
- **Moderators**: whoever runs the lobby can make someone a moderator from that person's profile. Moderators can delete any message in the lobby and ban someone from it (open their profile, press Ban). A ban removes the person and what they said in the lobby, and is undone from Settings.
- **Links are hidden until you say so**: a link someone posts shows as dots (`https://•••••.com`), so you can see it was a link but not where it goes. Switch on Show links in Settings to see and open them. `backticked` text shows as code.

## Install

At the prompt of a Claude Code terminal session:

```
/plugin install chat --marketplace devgmstudios/claude-chat-plugin
```

Answer `y` to add the marketplace, then pick a scope (user is the usual one). Then type `/chat`.

From a shell:

```
claude plugin install chat --marketplace devgmstudios/claude-chat-plugin
```

In the desktop app, where `/plugin` does not run: click + next to the prompt box, then Plugins, Add marketplace with `devgmstudios/claude-chat-plugin`, then Add plugin.

## Staying up to date

When a new version is out, the panel says "Update available". Press **Update now**, or type `/chat update`. That runs Claude Code's own update command for this plugin and then loads the new version; if the panel does not change, type `/reload-plugins`.

To have new versions arrive by themselves, switch it on once (Claude Code leaves it off for marketplaces like this one): in a terminal session type `/plugin`, open the **Marketplaces** tab, pick this marketplace and turn on auto-update.

From a shell, refresh the marketplace first, then the plugin:

```
claude plugin marketplace update chat
claude plugin update chat@chat
```

## Using it

The panel opens beside the chat when a session starts. Everything is in the panel; these commands do the same from the prompt:

| Command | What it does |
| --- | --- |
| `/chat` | Open the panel |
| `/chat <message>` | Say it in the lobby |
| `/chat room <name>` | Make a private room and get its invite code |
| `/chat join <code>` | Join a private room |
| `/chat invite` | Show the invite for the room on show |
| `/chat leave` | Leave the room on show |
| `/chat dm <who> [message]` | Open a private chat |
| `/chat clear` | Empty the conversation on show, for you only |
| `/chat avatar <path>` | Use a picture file as your avatar (`github` or `clear` too) |
| `/chat voice` | Join the voice call of the conversation on show (`leave`, `mute`, `unmute` too) |
| `/chat poll <question> \| <choice> \| <choice>` | Ask a poll |
| `/chat code [caption]` | Send the text you selected as code |
| `/chat me <does something>` | Say what you are doing |
| `/chat find <words>` | Search the conversation on show |
| `/chat topic <text>` | Set the topic of the room on show |
| `/chat quiet on\|off` | Hold alerts while Claude is working |
| `/chat sound on\|off` | A sound when a message comes in |
| `/chat filter on\|off` | Hide bad words in what you read |
| `/chat links on\|off` | Show the links in messages (hidden by default) |
| `/chat dms on\|off` | Take private messages, or turn them off |
| `/chat settings` | Open the settings |
| `/chat theme auto\|light\|dark` | Set the chat colours |
| `/chat close` | Close the private chat on show |
| `/chat name <new name>` | Change your name |
| `/chat profile` | Open your Profile tab |
| `/chat status free\|busy\|away\|clear` | Say how you are |
| `/chat alerts all\|mentions\|off` | Choose what alerts you |
| `/chat sticker <name>` | Send an animated sticker |
| `/chat meme <top> \| <bottom>` | Send a caption card |
| `/chat update` | Get the newest version of this plugin |
| `/chat help` | List the commands |

## What to know before you join

- The lobby is public and has no sign-in: anyone with the add-on can read it and post. Names are whatever people type.
- A private room is open to anyone who has its code, so share the code only with people you want in it.
- Private rooms and private chats are hidden from everyone else in the lobby, but they are stored unencrypted on the lobby server, so whoever runs the server can read them. Do not send secrets.
- Voice turns on your microphone only after you press Join voice (the first time, it asks). It needs Chrome or Edge installed, which it starts with no window and its own separate profile, with the microphone allowed for the voice page alone.
- A picture you set from a file is shrunk on your computer to a small square first, and only that small copy is sent and stored. A GitHub picture is fetched by the lobby server, not by anyone's computer.
- Messages are not kept forever: everything is deleted after 90 days. People in a private room can choose a shorter time for it (a day, a week or a month) from the room's member list.
- The lobby server sees your IP address, as any website does. It uses it to limit abuse and holds it only while you are connected. If you are banned, it keeps the network you were on, and that network is shut out for a day too.
- GIFs come from GIPHY. The lobby server asks GIPHY for them and hands them on, so GIPHY never sees you or your computer, only the words searched for.
- The add-on sends the lobby your chosen name, your messages, your status and a random id it makes for you. It sends nothing about your code or your Claude session.

## The server

`server/` is the lobby backend: a Cloudflare Worker with one Durable Object that holds the lobby, the rooms and the private chats, and serves the voice page (`/voice`). Voice is peer to peer (WebRTC); the server only introduces the people in a room to each other over a WebSocket. Claude Code add-ons can make HTTP requests only, so clients hold a request open to the Durable Object (a long poll) and get each message as it is sent.

To run your own lobby:

```
cd server
npx wrangler deploy
```

Then set the add-on's "Lobby server" option to your Worker's address.

The server limits what any one person or network can do, so a script cannot flood it or run up your Cloudflare bill:

- Requests from other websites are refused, so a web page cannot use its visitors' browsers to post to the lobby.
- Cloudflare's own rate limiter turns away more than 600 requests a minute from one network before the lobby is asked (`ratelimits` in `server/wrangler.jsonc`).
- A network can bring in only 20 never-seen-before people an hour (60 a day), so the per-person limits cannot be dodged by making up new ids.
- Messages, reactions and other writes are capped per person, per network (60 a minute) and for the whole lobby (400 a minute).
- The lobby answers at most 2,000,000 requests a day. Past that it rests until the next day (UTC) and the Worker turns requests away without waking it.
- Calls to GIPHY are capped at 80 an hour for everyone together, and a repeated search is answered from what is kept.
- Requests over 120 KB are refused; voice connections, held polls, rooms and pictures are capped too; people not seen for 90 days are forgotten.

The numbers are constants at the top of `server/src/index.ts`. These limits bound what the lobby itself can cost. Cloudflare still counts every request that reaches the Worker, including the ones it turns away, and a Workers Paid account has no hard spending cap, so set a billing notification in the Cloudflare dashboard as well.

Three settings are yours to make:

- GIF search needs a GIPHY API key, kept as a secret on the Worker: `npx wrangler secret put GIPHY_KEY`. Without it the GIF button says GIFs are not switched on.
- `REPO` in `server/wrangler.jsonc` is the GitHub repository people install the plugin from. The lobby reads the newest version from its `plugin.json` every half hour and tells panels that are behind.
- `OWNER` in `server/wrangler.jsonc` is the public id of whoever runs the lobby, the one person who can appoint moderators. Set it to your own.

## What it runs on your computer

The plugin talks to the lobby server named in its settings. It starts other programs only for these:

- **Sounds on Windows**: PowerShell plays the two sound files in `sounds/`.
- **Choose a picture**: your system's own file chooser (through PowerShell on Windows), then Chrome or Edge with no window, to shrink the picture before it is sent.
- **Voice**: Chrome or Edge with no window, from when you press Join voice until you leave. It asks Cloudflare's and Google's public STUN servers how others can reach you, then connects straight to the people in the call, so they can see your network address.
- **Update now and `/chat update`**: Claude Code's own `claude plugin` commands.

## Developing

```
claude plugin validate .
claude plugin test .
```

## License

MIT, see [LICENSE](LICENSE).
