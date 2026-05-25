---
description: Socket subsystem — per-transport divergences in open/broadcast/recv semantics across UDP, Unix, and ThreadChannel
paths:
  - "software/deimos/src/socket/**"
---

# Socket subsystem — non-obvious patterns

The `Socket` trait has three transports (UDP, Unix, ThreadChannel) whose edge-case behavior
diverges in ways the trait signature doesn't reveal. Don't assume a behavior generalizes across
them.

## Double-`open()` is safe on UDP, an error on Unix

`UdpSocket::open()` closes and reopens if already open; `UnixSocket::open()` returns `Err` and
requires a prior `close()`. The normal close-then-open reconnect works on both — only a direct
double-`open` caller sees the difference.

## A successful `broadcast()` does not mean delivery

`UdpSocket::broadcast()` returns `Ok` if **any** target send succeeds, `Err` only if **all** fail —
so a partial failure reads as success. `UnixSocket::broadcast()` returns `Ok` even when the
peripheral socket dir is missing or empty (zero packets sent — intentional, since peripherals may
not have registered yet). Either way, don't treat `Ok` as a delivery confirmation.

## ThreadChannelSocket silently truncates an undersized recv buffer

Where `socket::orchestrator`'s `recv` returns `Err` if the payload exceeds the buffer,
`ThreadChannelSocket::recv` copies what fits and reports the truncated length — no error. For
in-process (HOOTL) use, size the controller's buffer to the largest expected packet; nothing will
flag a mismatch. Its `broadcast` also injects a default (zeroed) `PeripheralId`, which HOOTL
peripherals strip but a stricter id-validating peripheral could reject.

## In-process arrival timestamps are jittery

UDP/Unix stamp the arrival `Instant` at the kernel recv boundary; `ThreadChannelSocket` stamps it
after the channel receive, so in-process scheduling jitter makes HOOTL timestamps unfit for the
sub-µs alignment claim (which is hardware-only).
