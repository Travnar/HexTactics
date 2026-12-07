# Room password and kick (short design)

**Why:** hosting online means forwarding a port, and anyone who finds it can join an open seat. Travis wants a way to keep strangers out of games with friends, and to remove someone who got in.

**Goals:** an optional room password checked by the host; a Kick button for the host in the lobby.
**Non-goals:** encryption, accounts, ban lists, guess limits.

## Room password
- The Play online screen has one optional **Room password** box, used both when hosting and when joining. It is not saved between sessions.
- Empty when hosting: anyone may join, as before.
- `Hello` carries the password (Protocol version 3). The host keeps its password in `HostSession`, never in the `Lobby` that is sent to players.
- A wrong password is refused with "Wrong room password." and the connection closes. The check comes after the version check and before joining or rejoining, so a rejoin mid-match needs it too.

## Kick
- In the lobby, the host sees **Kick** beside every other human seat.
- `HostSession.Kick(seat)`: the player gets `Refused("The host removed you from the lobby.")`, is disconnected, and the seat opens again, as when a player leaves (a turn draft is cancelled the same way).
- Lobby only: there is no kick during a match. Strangers can only get in through the lobby.

## Approaches
- Password in `Hello` (chosen): one round trip, and the host refuses before the player sees anything.
- A challenge after connecting: lets the joiner retype without reconnecting, but adds a message exchange for little gain among friends.

## Calls made
Not saved between sessions; no ban list (the password is the lock); the password travels as plain text.
