// The voice room: one page, served by the Worker, that a browser opens from
// the chat panel. A Claude Code add-on has no microphone, so the call runs
// here instead. The people in a room connect to each other directly
// (WebRTC, peer to peer); the lobby object only introduces them, over a
// WebSocket. No audio passes through the server.
//
// The room and the name come in the address's fragment (after the #), which
// a browser never sends to a server, so neither ends up in a log.
export const VOICE_PAGE = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>vibechat voice</title>
<style>
  :root { color-scheme: dark; }
  * { box-sizing: border-box; }
  body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: #1e1f22; color: #dbdee1;
    font: 15px/1.4 system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif; }
  main { width: min(520px, 94vw); background: #2b2d31; border-radius: 16px; padding: 24px; box-shadow: 0 12px 40px #0008; }
  h1 { margin: 0; font-size: 20px; display: flex; align-items: center; gap: 10px; }
  h1 .dot { width: 10px; height: 10px; border-radius: 50%; background: #80848e; }
  h1 .dot.on { background: #23a55a; }
  #status { margin: 6px 0 18px; color: #949ba4; font-size: 13px; }
  #people { display: grid; grid-template-columns: repeat(auto-fill, minmax(110px, 1fr)); gap: 12px; min-height: 120px; }
  .person { background: #313338; border-radius: 12px; padding: 14px 8px; text-align: center; border: 2px solid transparent; transition: border-color .12s; }
  .person.speaking { border-color: #23a55a; }
  .avatar { width: 52px; height: 52px; border-radius: 50%; margin: 0 auto 8px; display: grid; place-items: center; font-weight: 800; font-size: 22px; color: #fff; }
  .name { font-weight: 600; font-size: 13px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .note { font-size: 11px; color: #949ba4; min-height: 15px; }
  .bar { display: flex; gap: 10px; margin-top: 20px; }
  button { flex: 1; border: 0; border-radius: 10px; padding: 12px; font: inherit; font-weight: 700; cursor: pointer; color: #fff; background: #5865f2; }
  button:hover { filter: brightness(1.08); }
  button.quiet { background: #4e5058; }
  button.danger { background: #da373c; }
  button:disabled { opacity: .5; cursor: default; }
  #hint { margin-top: 14px; font-size: 12px; color: #949ba4; }
</style>
</head>
<body>
<main>
  <h1><span class="dot" id="dot"></span><span id="title">vibechat voice</span></h1>
  <div id="status">Press Join to turn on your microphone.</div>
  <div id="people"></div>
  <div class="bar">
    <button id="join">Join voice</button>
    <button id="mute" class="quiet" hidden>Mute</button>
    <button id="leave" class="danger" hidden>Leave</button>
  </div>
  <div id="hint">Keep this tab open while you talk: it is your microphone. Mute and leave from the chat panel. Audio goes straight between the people in the room, not through a server. Up to 8 people. On some office or school networks a direct connection is blocked and you will not hear each other.</div>
</main>
<script>
(() => {
  const params = new URLSearchParams(location.hash.slice(1));
  const room = (params.get('room') || 'lobby').slice(0, 16);
  const title = (params.get('title') || (room === 'lobby' ? 'lobby' : 'private room')).slice(0, 40);
  const myName = (params.get('name') || 'guest').slice(0, 24);
  const ticket = (params.get('ticket') || '').slice(0, 64);
  const auto = params.get('auto') === '1';
  const HUES = ['#5865f2', '#3ba55d', '#faa81a', '#eb459e', '#ed4245', '#00a8fc', '#1abc9c', '#e67e22'];
  const hue = name => { let s = 0; for (const c of name) s = (s * 31 + c.charCodeAt(0)) % 9973; return HUES[s % HUES.length]; };
  const $ = id => document.getElementById(id);
  $('title').textContent = 'Voice: ' + title;
  document.title = 'vibechat voice: ' + title;

  let socket, stream, myId = '', muted = false;
  const peers = new Map(); // id -> { name, pc, audio, el, muted }
  const ICE = { iceServers: [{ urls: 'stun:stun.cloudflare.com:3478' }, { urls: 'stun:stun.l.google.com:19302' }] };

  const status = text => { $('status').textContent = text; };
  const card = (id, name, isMe) => {
    const el = document.createElement('div');
    el.className = 'person'; el.dataset.id = id;
    const avatar = document.createElement('div'); avatar.className = 'avatar'; avatar.style.background = hue(name);
    avatar.textContent = (Array.from(name.trim())[0] || '?').toUpperCase();
    const label = document.createElement('div'); label.className = 'name'; label.textContent = isMe ? name + ' (you)' : name;
    const note = document.createElement('div'); note.className = 'note';
    el.append(avatar, label, note); $('people').append(el);
    return el;
  };
  const note = (el, text) => { el.querySelector('.note').textContent = text; };

  // Lights a card's edge while that person's audio is above a whisper.
  const audioContext = () => (window.__ctx ||= new (window.AudioContext || window.webkitAudioContext)());
  const watch = (media, el, onChange) => {
    try {
      const analyser = audioContext().createAnalyser(); analyser.fftSize = 256;
      audioContext().createMediaStreamSource(media).connect(analyser);
      const data = new Uint8Array(analyser.frequencyBinCount);
      const tick = () => {
        if (!el.isConnected) return;
        analyser.getByteFrequencyData(data);
        let sum = 0; for (const v of data) sum += v;
        const on = sum / data.length > 18;
        if (on !== el.classList.contains('speaking')) { el.classList.toggle('speaking', on); if (onChange) onChange(on); }
        setTimeout(tick, 120);
      };
      tick();
    } catch {}
  };

  const send = message => { if (socket && socket.readyState === 1) socket.send(JSON.stringify(message)); };

  const connect = (id, name, isCaller) => {
    const pc = new RTCPeerConnection(ICE);
    const el = card(id, name, false);
    const audio = new Audio(); audio.autoplay = true;
    const peer = { name, pc, audio, el };
    peers.set(id, peer);
    for (const track of stream.getTracks()) pc.addTrack(track, stream);
    pc.onicecandidate = e => { if (e.candidate) send({ type: 'signal', to: id, data: { candidate: e.candidate } }); };
    pc.ontrack = e => { audio.srcObject = e.streams[0]; audio.play().catch(() => {}); watch(e.streams[0], el); };
    pc.onconnectionstatechange = () => {
      note(el, pc.connectionState === 'connected' ? '' : pc.connectionState === 'failed' ? 'could not connect' : 'connecting...');
    };
    note(el, 'connecting...');
    if (isCaller) {
      pc.createOffer().then(offer => pc.setLocalDescription(offer)).then(() => send({ type: 'signal', to: id, data: { sdp: pc.localDescription } })).catch(() => note(el, 'could not connect'));
    }
    return peer;
  };

  const drop = id => {
    const peer = peers.get(id); if (!peer) return;
    peer.pc.close(); peer.audio.srcObject = null; peer.el.remove(); peers.delete(id);
  };

  const hear = async message => {
    if (message.type === 'joined') {
      myId = message.id;
      $('dot').classList.add('on');
      status(message.peers.length === 0 ? 'You are in. Go back to Claude: this tab can stay in the background.' : 'Connected. Go back to Claude: this tab can stay in the background.');
      // The newcomer calls everyone already in the room.
      for (const peer of message.peers) connect(peer.id, peer.name, true);
    } else if (message.type === 'peer-joined') {
      status('Connected.');
      // They will call; be ready for it.
      if (!peers.has(message.id)) connect(message.id, message.name, false);
    } else if (message.type === 'peer-left') {
      drop(message.id);
    } else if (message.type === 'state') {
      const peer = peers.get(message.id); if (peer) note(peer.el, message.muted ? 'muted' : '');
    } else if (message.type === 'control') {
      // The chat panel's buttons.
      if (message.action === 'leave') leave(false);
      else if ((message.action === 'mute') !== muted) $('mute').onclick();
    } else if (message.type === 'refused') {
      status(message.why === 'full' ? 'This voice room is full (8 people).' : 'This room does not exist any more.');
      leave(true);
    } else if (message.type === 'signal') {
      const peer = peers.get(message.from); if (!peer) return;
      const { sdp, candidate } = message.data || {};
      try {
        if (sdp) {
          await peer.pc.setRemoteDescription(sdp);
          if (sdp.type === 'offer') {
            await peer.pc.setLocalDescription(await peer.pc.createAnswer());
            send({ type: 'signal', to: message.from, data: { sdp: peer.pc.localDescription } });
          }
        } else if (candidate) {
          await peer.pc.addIceCandidate(candidate);
        }
      } catch {}
    }
  };

  const leave = keepStatus => {
    for (const id of [...peers.keys()]) drop(id);
    if (socket) { socket.onclose = null; socket.close(); socket = undefined; }
    if (stream) { for (const track of stream.getTracks()) track.stop(); stream = undefined; }
    $('people').textContent = '';
    $('dot').classList.remove('on');
    $('join').hidden = false; $('join').disabled = false; $('mute').hidden = true; $('leave').hidden = true;
    if (!keepStatus) status('You left. Press Join to come back.');
  };

  $('join').onclick = async () => {
    $('join').disabled = true;
    status('Asking for your microphone...');
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true }, video: false });
    } catch {
      status('The microphone was not allowed. Allow it for this page and press Join again.');
      $('join').disabled = false;
      return;
    }
    audioContext().resume().catch(() => {});
    muted = false; $('mute').textContent = 'Mute';
    // The panel is told when this person starts and stops speaking.
    watch(stream, card('me', myName, true), on => send({ type: 'speaking', on: on && !muted }));
    status('Connecting...');
    socket = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/voice/ws');
    socket.onopen = () => send({ type: 'join', room, name: myName, ticket });
    socket.onmessage = e => { try { hear(JSON.parse(e.data)); } catch {} };
    socket.onclose = () => { status('The connection dropped. Press Join to reconnect.'); leave(true); };
    $('join').hidden = true; $('mute').hidden = false; $('leave').hidden = false;
  };
  $('mute').onclick = () => {
    muted = !muted;
    for (const track of stream.getAudioTracks()) track.enabled = !muted;
    $('mute').textContent = muted ? 'Unmute' : 'Mute';
    const mine = document.querySelector('[data-id="me"]'); if (mine) note(mine, muted ? 'muted' : '');
    send({ type: 'state', muted });
  };
  $('leave').onclick = () => leave(false);
  // Opened from the chat panel, it joins without a press.
  if (auto) $('join').onclick();
  addEventListener('pagehide', () => leave(true));
})();
</script>
</body>
</html>
`
