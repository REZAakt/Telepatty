---
title: "How do messages arrive in Telepatty?"
description: "A simple look at message encryption and what relays do while your friend is offline."
date: 2026-09-24
category: notes
cover: /media/cover-message-route.svg
author: "REZA"
tags: ["messages", "encryption", "privacy"]
---

#text
## Messages are encrypted before they leave

When you send a message to a friend, Telepatty encrypts its contents on your device. Relays help deliver it without seeing the readable text. Your intended recipient can open it with their key.

## What does a relay do?

Think of a relay as a temporary mailbox. If your friend is offline, a relay can hold the encrypted message until they open the app again. Telepatty uses public relays for offline delivery so it can operate without a central accounts or messages database.

A relay can see some delivery information, such as roughly when a message was sent, how much data it carried, and which mailbox it was addressed to. Encryption keeps the conversation itself private.

## Who can send you messages?

A conversation starts after you accept a friend request. Messages from strangers stay out of your chat list, and friend requests are rate-limited to reduce repeat requests.

#callout
info
Encryption protects what you say in a conversation. Keep your browser and device secure too, because someone with access to them could see what you can see.
