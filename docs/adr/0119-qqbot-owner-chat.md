# 0119. QQ private chat for the desktop owner

Status: Accepted in AgentNoi. [ADR 0125](0125-dedicated-qq-bot.md) replaces the shared login option.

A QQ app can receive messages from many people. Access to its app credentials identifies the bot. To verify the owner, the desktop shows a random code for five minutes. The first matching private message binds the sender. When Tencent provides the scanner's open ID, the sender must match it. Group traffic and attachments never enter the inbox.

The host uses [Tencent's Node SDK](https://github.com/tencent-connect/qqbot-nodejs) for an outbound WebSocket and text replies. The owner scans or enters credentials for a dedicated bot. Connection pause survives restart.

QQ joins the conversation described in [0118](0118-desktop-owner-channel.md). The desktop keeps a complete local record. The QQ link tracks only deliveries made during its session. Each interactive reply uses a short, single-use code for the current text version. The host marks QQ actions as companion input. Actions requiring an original paired-channel receipt stay on the original transport. Losing the phone connection leaves local work running.
