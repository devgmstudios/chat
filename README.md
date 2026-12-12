# vibechat

A chat lobby for developers, in a panel beside your Claude Code session. It opens by itself, asks what to call you, and drops you into a shared lobby with everyone else who has it installed.

- **Lobby and private chats**: talk to everyone, or open a private chat with one person. Unread counts on each tab.
- **People**: see who is here and how they are (free to chat, heads down, away). Wave at someone with one press.
- **Live**: messages arrive the moment they are sent, with an "is typing" line.
- **Alerts**: a toast for new messages, private messages and @mentions. Choose all, mentions only, or off.
- **Stickers and caption cards**: animated SVG stickers (`:rocket:`, `:lgtm:`, `:party:` ...) and two-line meme cards (`:meme: top | bottom`). They animate in the desktop app and show as words in a terminal.
- **Links and code**: web links are clickable and `backticked` text shows as code.

## Install

At the prompt of a Claude Code terminal session:

```
/plugin install vibechat --marketplace devgmstudios/vibechat
```

Answer `y` to add the marketplace, then pick a scope (user is the usual one).

From a shell:

```
claude plugin install vibechat --marketplace devgmstudios/vibechat
```

In the desktop app, where `/plugin` does not run: click + next to the prompt box, then Plugins, Add marketplace with `devgmstudios/vibechat`, then Add plugin.

## Using it

The panel opens beside the chat when a session starts. Everything is in the panel; these commands do the same from the prompt:

| Command | What it does |
| --- | --- |
| `/vibechat` | Open the panel |
| `/vibechat <message>` | Say it in the lobby |
| `/vibechat dm <who> [message]` | Open a private chat |
| `/vibechat close` | Close the private chat on show |
| `/vibechat name <new name>` | Change your name |
| `/vibechat status free\|busy\|away\|clear` | Say how you are |
| `/vibechat alerts all\|mentions\|off` | Choose what alerts you |
| `/vibechat sticker <name>` | Send an animated sticker |
| `/vibechat meme <top> \| <bottom>` | Send a caption card |
| `/vibechat help` | List the commands |

## What to know before you join

- The lobby is public and has no sign-in: anyone with the add-on can read it and post. Names are whatever people type.
- Private chats are private from other people in the lobby, but they are stored unencrypted on the lobby server, so whoever runs the server can read them. Do not send secrets.
- The add-on sends the lobby your chosen name, your messages, your status and a random id it makes for you. It sends nothing about your code or your Claude session.

## The server

`server/` is the lobby backend: a Cloudflare Worker with one Durable Object that holds the room. Claude Code add-ons can make HTTP requests only, so clients hold a request open to the Durable Object (a long poll) and get each message as it is sent.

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
