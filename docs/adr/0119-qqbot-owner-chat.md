# 0119. QQ private chat for the desktop owner

Status: Accepted in AgentNoi

A QQ app can receive messages from many people. Access to its app credentials identifies the bot. To verify the owner, the desktop shows a random code for five minutes. The first matching private message binds the sender. When Tencent provides the scanner's open ID, the sender must match it. Group traffic and attachments never enter the inbox.

The host uses [Tencent's Node SDK](https://github.com/tencent-connect/qqbot-nodejs) for an outbound WebSocket and text replies. An owner can scan for a dedicated bot or explicitly choose the existing [DSH desktop plugin](https://github.com/tencent-connect/dsh-qqbot). For reuse, the owner pauses that plugin first. The host reads that profile on each connection and checks the saved app ID. It leaves DSH's settings and secrets in place. Pause survives a restart so the owner can hand the bot back.

QQ joins the conversation described in [0118](0118-desktop-owner-channel.md). The desktop keeps a complete local record. The QQ link tracks only deliveries made during its session. Each interactive reply uses a short, single-use code for the current text version. The host marks QQ actions as companion input. Actions requiring an original paired-channel receipt stay on the original transport. Losing the phone connection leaves local work running.
