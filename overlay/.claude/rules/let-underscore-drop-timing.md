---
description: Bindings starting with `_` keep the value alive; bare `let _ =` drops immediately. The difference matters for sync primitives.
paths:
  - "software/**/*.rs"
  - "firmware/**/*.rs"
---

# `let _name` vs `let _ =` — drop timing

Two superficially-identical Rust bindings have different semantics, and the
difference is invisible in the IDE but observable in the program:

```rust
let _x   = make_thing();   // binds — Drop runs at end of scope
let _    = make_thing();   //  pattern — Drop runs at the semicolon
```

Only the bare `_` pattern is special. Any name starting with `_` (`_x`, `_unused`,
`_keepalive`) is a normal binding; the leading underscore only suppresses the
unused-variable warning. The compiler does not look at the name.

For types whose `Drop` impl is trivial (most plain data) the two compile to the
same thing. For types whose `Drop` impl manipulates atomics, channels, locks,
sockets, or files, the two are semantically different programs.

## Why this matters in Deimos

- **`Drop` on a `crossbeam_channel::Sender` decrements the sender count.** The
  channel becomes disconnected only when the count hits zero. A stray
  `let _tx = sender_clone` keeps the channel alive past the death of the
  thread you intended to be the last sender, so the receiver's
  `try_recv()` never reports `Disconnected` and any "thread died" health
  state becomes unreachable. `deimos_console::receiver::spawn` is built around
  exactly this: it moves the only `Sender` into the recv thread and hands the
  caller just the `Receiver`, so when the thread exits the sender drops and the
  UI observes `Disconnected`. A clone retained by the caller would defeat that.
- **`Drop` on a `MutexGuard` releases the lock.** `let _ = m.lock()` releases
  the lock instantly; the critical section is empty. `let _guard = m.lock()`
  holds it until end of scope.
- **`Drop` on a `JoinHandle` does not join** (Rust deliberately detaches), so
  `let _h = thread::spawn(…)` and `let _ = thread::spawn(…)` *do* compile to
  the same thing. JoinHandles aren't an example of this footgun, despite
  looking like one. (`scoped` handles ARE — they join on drop.)
- **`Drop` on a `File` flushes and closes.** `let _ = open_file()` closes
  immediately; `let _f = open_file()` keeps the FD until end of scope.

## How to apply this in code review

When you see `let _name = expr`, the intent is "I want this alive until end of
scope but I don't need to reference it." Confirm that's what's wanted.

When you see `let _ = expr`, the intent is "I want to discard the result right
now." Confirm the type's `Drop` is meaningless or that immediate-drop is what's
wanted.

The two intents are easy to swap by accident — including by AI agents that
will happily refactor one into the other. **Treat the change between them as
a behavior change, not a stylistic edit.**

Specific things to grep for in review of any code touching threads, channels,
locks, files, sockets, or other RAII handles:

- `let _\w` (underscore-prefix binding): is the lifetime extension intentional?
- `let _ =` on a return type that has a meaningful `Drop`: is the immediate
  drop intentional? (Clippy has `let_underscore_lock` and
  `let_underscore_must_use` for some of these but they don't catch everything.)
- A pattern of returning a sender from a spawn helper "for symmetry": ask
  whether the caller actually needs to send. If not, don't return it — that
  removes the chance to bind it wrong. (This is exactly why
  `deimos_console::receiver::spawn` returns no `Sender`.)
