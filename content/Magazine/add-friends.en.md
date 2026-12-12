---
title: "Add a friend, accept a request, and start chatting"
description: "A step-by-step guide to sharing an invite, verifying a friend’s fingerprint, accepting a request, and sending your first message."
date: 2026-09-22
category: notes
cover: /media/cover-friends.svg
author: "REZA"
tags: ["friends", "invites", "QR", "guide"]
---

#text

## Start with an invite

Telepatty uses invites to connect people. Share yours directly with someone you want to chat with. An invite gives them the public address they need to send you a friend request.

### Find your invite

Open **Friends → My invite**. In the invite link, Telepatty puts your details after the `#`. Browsers leave that part out of the web request when opening the link.

- **QR code** works when you can show someone your screen in person.
- **Invite link** works in another messenger and opens the confirmation screen.
- **Friend code** starts with `npub` and is handy when you can only share plain text.

On supported phones, **Share invite** opens the system share sheet.

### Add someone

Paste their link or code into the field at the top of **Friends** and tap **Add friend**. Telepatty lets you know if the code is invalid or belongs to you.

You can also tap **Scan QR**. Telepatty explains why it needs the camera and uses it while the scanner is open. If you skip camera access, you can still paste the code. Opening an invite link someone sends you takes you to the confirmation screen.

### Verify the fingerprint

The confirmation screen shows your contact’s display name and a fingerprint made up of six groups of five digits. Compare those digits in person or over a call. If they match, tap **Send friend request**.

### Check a pending request

Your request appears under **Requests → Outgoing** as **Waiting for acceptance**. You can cancel it while it is pending. If you’re already friends, Telepatty offers a shortcut to the conversation. An invalid code never sends a request.

### Respond to an incoming request

Open **Requests** to see who is waiting for your reply.

- **Accept** adds them to your list, sends a confirmation, and opens up a conversation.
- **Decline** tells the sender you declined.
- **Ignore** clears the request on your device.
- **Block** drops future messages, receipts, and requests from that identity silently.

Once someone is in your friends list, you can rename them, pin the conversation, mute it, or archive it. These choices apply on your device.

### Send your first message

Open the conversation and type a message. The status beside it shows whether it’s pending, sent, delivered, or read. Messages can wait in the local queue when your connection is down. Encrypted messages can also wait on a relay for a friend who is offline.

You can reply to an earlier message using its reply action on desktop or by swiping it on mobile. Photos, videos, and files up to 5 MB use a direct connection and require both of you to be online. You can also set a message timer from the conversation menu or block a contact from your friends list.

#callout
info
Friend requests and confirmations travel as encrypted messages. The two people decide when to connect.

#quote
An invite puts you in charge of who gets your address.

| The Telepatty team

#source
Project guide and source code | https://github.com/REZAakt/Telepatty
