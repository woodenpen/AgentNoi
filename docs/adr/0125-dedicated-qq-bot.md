# 0125. Give AgentNoi a dedicated QQ bot

Status: Accepted in AgentNoi. Amends [0119](0119-qqbot-owner-chat.md).

Two assistants using the same QQ bot can compete for events and duplicate replies. The owner now scans a mobile QQ code or enters a dedicated AppID and AppSecret in the local setup form. Both paths require a five-minute private message proof. The host stores the secret only after proof and deletes it on unlink. The QR, proof and secret stay out of the conversation.

The host retires legacy shared bindings before opening a gateway and remembers the old app ID as a reserved fingerprint. An installation may reserve other app IDs locally. The check runs on setup, resume and restart. The host never imports another client's login. A canceled or refreshed scan cannot finish an earlier connection.

The supervisor's model service remains independent of the QQ connection. Desktop tasks continue when QQ is paused or unlinked.
