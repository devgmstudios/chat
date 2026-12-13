# vibechat

A chat lobby for developers, in a panel beside your Claude Code session. It opens by itself, asks what to call you, and drops you into a shared lobby with everyone else who has it installed.

- **Lobby, private rooms and private chats**: talk to everyone, make a room for your team or friends and invite them with a code, or message one person. Unread counts on each tab.
- **Never an empty room**: a question of the day, the last day of conversation, and how many people have been by.
- **Voice**: every conversation has a voice call you join, mute and leave from the panel. The call itself runs in the background on your computer (Chrome or Edge with no window, started when you press Join voice and ended when you leave), and audio goes straight between the people in it.
- **Chat like you expect**: replies that quote, reactions, polls, edit and delete, pinned messages and topics in rooms, search, and **bold**, *italic* and code blocks.
- **Quiet when it matters**: alerts are held while Claude is working and summed up after. Mute anyone.
- **Your profile, on its own tab**: the Profile tab holds your name, your picture, how you are right now, and what you share (a line about you, your GitHub, your website). Press your name at the bottom of the chat to get there.
- **Your own picture**: press Choose a picture on the Profile tab to pick an image from your computer, or use your GitHub picture. Everyone sees it next to your name.
- **Other people's profiles**: press someone's picture or name, in the chat or on the People tab, to open their profile on its own page: their picture at full size, what they wrote about themselves, their GitHub and website, and buttons to message, wave at or mute them.
- **People**: see who is here and how they are (free to chat, heads down, away). Wave at someone with one press.
- **Live**: messages arrive the moment they are sent, with an "is typing" line.
- **Alerts**: a toast and a short sound for new messages, private messages and @mentions, and the tab of a private chat flashes until you open it. Choose all, mentions only, or off.
- **Settings**: the small gear at the end of the tabs. Filter language (on by default) hides bad words in what you read; sound, alerts and colours are there too.
- **Stickers and caption cards**: animated SVG stickers (`:rocket:`, `:lgtm:`, `:party:` ...) and two-line meme cards (`:meme: top | bottom`). They animate in the desktop app and show as words in a terminal.
- **Links and code**: web links are clickable and `backticked` text shows as code.

## Install

At the prompt of a Claude Code terminal session:

```
/plugin install chat --marketplace devgmstudios/chat
```

Answer `y` to add the marketplace, then pick a scope (user is the usual one). Then type `/chat`.

From a shell:

```
claude plugin install chat --marketplace devgmstudios/chat
```

In the desktop app, where `/plugin` does not run: click + next to the prompt box, then Plugins, Add marketplace with `devgmstudios/chat`, then Add plugin.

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
| `/chat settings` | Open the settings |
| `/chat theme auto\|light\|dark` | Set the chat colours |
| `/chat close` | Close the private chat on show |
| `/chat name <new name>` | Change your name |
| `/chat profile` | Open your Profile tab |
| `/chat status free\|busy\|away\|clear` | Say how you are |
| `/chat alerts all\|mentions\|off` | Choose what alerts you |
| `/chat sticker <name>` | Send an animated sticker |
| `/chat meme <top> \| <bottom>` | Send a caption card |
| `/chat help` | List the commands |

## What to know before you join

- The lobby is public and has no sign-in: anyone with the add-on can read it and post. Names are whatever people type.
- A private room is open to anyone who has its code, so share the code only with people you want in it.
- Private rooms and private chats are hidden from everyone else in the lobby, but they are stored unencrypted on the lobby server, so whoever runs the server can read them. Do not send secrets.
- Voice turns on your microphone only after you press Join voice (the first time, it asks). It needs Chrome or Edge installed, which it starts with no window and its own separate profile, with the microphone allowed for the voice page alone.
- A picture you set from a file is shrunk on your computer to a small square first, and only that small copy is sent and stored. A GitHub picture is fetched by the lobby server, not by anyone's computer.
- The add-on sends the lobby your chosen name, your messages, your status and a random id it makes for you. It sends nothing about your code or your Claude session.

## The server

`server/` is the lobby backend: a Cloudflare Worker with one Durable Object that holds the lobby, the rooms and the private chats, and serves the voice page (`/voice`). Voice is peer to peer (WebRTC); the server only introduces the people in a room to each other over a WebSocket. Claude Code add-ons can make HTTP requests only, so clients hold a request open to the Durable Object (a long poll) and get each message as it is sent.

To run your own lobby:

```
cd server
npx wrangler deploy
```

Then set the add-on's "Lobby server" option to your Worker's address.

## Developing

```
claude plugin validate .
claude plugin test .
```
