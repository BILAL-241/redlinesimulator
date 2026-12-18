# Live Sessions (no separate service)

Requires Node.js 18 or newer. Start this copy of Red Line with `./start-live-sessions.sh`. It creates a host key on first run, then starts the same game server as before. Keep the key local and don't share it. The server has to stay running for your session.

1. Open [http://localhost:8080/admin](http://localhost:8080/admin) on the computer running the game.
2. Start your existing Cloudflare tunnel pointed at port 8080 and send players its current **game** link. Do not send the host key.
3. In the admin panel, enter the key shown in your terminal, choose a room code, a map, and a duration. Click **Create room & notify players**.
4. Players on your current tunnel game link see the bell light up, then tap **Join session**. Choose the same map and room by using the bell yourself. For active game tabs, announcements update within a few seconds.
5. Click **End session** when done. The notice otherwise disappears at expiry or on server shutdown. Ending the announcement does not forcibly disconnect drivers already in a room.

Players on the separate Vercel version won't see the announcement: that static copy isn't connected to your changing tunnel. It is untouched. No Worker, DNS changes, new payment method, or extra account is needed.
