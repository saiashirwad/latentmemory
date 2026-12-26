// IDs are stored in drafts, recordings and history. Keep them stable across updates.
extension Card {
    static let samples: [Card] = [
        demo("pin", "Rust", "What does Pin protect in Rust, and when would moving a value break something?",
             hint: "A struct holds a pointer into **itself**. If you move the struct, where does that pointer point?",
             answer: """
                `Pin<P>` protects the **pointee**. For a value that relies on pinning, safe code can’t move it out of its address before it’s dropped.

                Imagine a future that keeps a reference into its own state across `.await`. Moving that state could leave the reference pointing at the old address.

                You can still move a `Pin<Box<T>>` handle. The allocation stays put. For `T: Unpin`, pinning adds no restriction on moving the value.
                """),
        demo("drop", "Rust", "When does Rust call Drop? Walk through an example with two resources.",
             hint: "You open a file, then acquire a lock. Both are local variables in one scope. Trace an early `return`.",
             answer: """
                Rust runs **drop glue** when an owned value is dropped. For a type that implements `Drop`, this calls `drop(&mut self)` before dropping its fields.

                Local variables in one scope drop in **reverse declaration order**. If you open a file and then acquire a lock guard, returning releases the guard before closing the file.

                ```mermaid
                flowchart TD
                    A[Leave scope] --> B[Release lock]
                    B --> C[Close file]
                ```

                Calling `drop(guard)` releases it earlier. Moving it into another owner transfers responsibility for dropping it.
                """),
        demo("borrow", "Rust", "How would you explain borrowing to someone who has only used a garbage collector?",
             hint: "You pass a string to a function that only needs its length. Who owns the string when the function returns?",
             answer: """
                Borrowing lets a function **use a value without taking ownership**. The owner remains responsible for dropping it. The compiler checks that the reference stays valid while it’s used.

                ```rust
                let name = String::from("Ada");
                let view = &name;
                println!("{view}");
                drop(name);
                ```

                You can share several `&T` references or have one exclusive `&mut T` to the same data at a time. Here the borrow ends after its last use, so dropping `name` is valid.
                """),

        demo("seat", "System design", "Two people tap the last seat at once. Who gets it?",
             hint: """
                Both buyers see **Free**. Has either one actually reserved the seat?

                ```mermaid
                sequenceDiagram
                    participant A as Buyer A
                    participant S as Seats
                    participant B as Buyer B
                    A->>S: Check 12A
                    S-->>A: Free
                    B->>S: Check 12A
                    S-->>B: Free
                ```
                """,
             answer: """
                The first **committed claim** wins. Check availability and reserve the seat in one atomic write.

                ```mermaid
                sequenceDiagram
                    participant A as Buyer A
                    participant S as Seats
                    participant B as Buyer B
                    A->>S: Claim 12A
                    S-->>A: Reserved
                    B->>S: Claim 12A
                    S-->>B: Taken
                ```

                One way to do that in SQL is a conditional update.

                ```sql
                UPDATE seats SET holder = :buyer
                WHERE id = '12A' AND holder IS NULL
                RETURNING id;
                ```

                If no row comes back, the seat is taken. Confirm the reservation only after commit.
                """),
        demo("payment", "System design", "The bank took the money. Your server timed out. What happens when the buyer tries again?",
             hint: "The buyer has switched phones. How would you tell a retry from a second purchase?",
             answer: "A timeout leaves the outcome **unknown**. Persist one payment attempt per order. Reuse its idempotency key on retries, including from another phone. Check the provider’s status or reconcile a webhook before starting a new charge."),
        demo("gate", "System design", "Two gates scan copies of the same ticket while the venue is offline. What can you still guarantee?",
             hint: "People are waiting outside. Which risk would you accept, and what would you tell the staff?",
             answer: "Disconnected gates can each reject local duplicates. Neither can see what the other accepted. To guarantee one entry, assign each ticket to **one gate** in advance, or require shared coordination. Otherwise reconcile duplicates when connectivity returns."),

        demo("interrupt", "Thinking aloud", "When should your agent interrupt you instead of saving a question for your walk?",
             hint: "Think of the last time an agent broke your concentration. What could it safely have done on its own?"),
        demo("maybe", "Thinking aloud", "You floated three ideas on a walk. How should your agent know which one to build?",
             hint: "What would you say differently if you were still exploring?"),
        demo("return", "Thinking aloud", "What’s one idea you keep meaning to come back to?",
             hint: "What would you want to find on your desk tomorrow to make it easy to pick up again?"),

        demo("handle", "AT Protocol", "I changed my Bluesky handle. How does my phone know those old answers are still mine?",
             hint: "The old handle now belongs to someone else. Walk through what you would look up before showing a cached answer.",
             answer: "Key the cache by **DID**. A handle can change hands. Resolve the current handle, verify that the DID document claims it, and check that the authenticated DID matches the cache owner before opening that account’s data."),
        demo("host", "AT Protocol", "If I move to a new PDS, how does an app find me again?",
             hint: "The app has been offline for a month. What can it trust from its last session?",
             answer: "Keep the **DID**. Resolve its current DID document and read the PDS service endpoint. Rediscover authorization there and sign in again if needed. Never forward a credential meant for the old host to a new one."),
        demo("audience", "AT Protocol", "I want an agent to read my interview answers but never my journal. Where do you draw the boundary?",
             hint: "Imagine the agent can ask the server for everything it has permission to read. What would it get?",
             answer: "Put the journal and the interview material in **separate Spaces**. Grant the agent read access only to the interview Space. A notebook filter in a client doesn’t restrict what an authorized reader can request."),
        demo("ownership", "AT Protocol", "What do I actually own if somebody else runs my server?",
             hint: "The host tells you it closes on Friday. What would you want to be able to take with you?",
             answer: "You can keep an independent export of the records. Moving your identity also depends on control of the **DID**. Verify that you can restore the records and move the identity before relying on either."),
        demo("no-index", "AT Protocol", "Could this app keep working if every public search index went offline?",
             hint: "Trace one private question from the agent to the phone and back. Which services are on that path?",
             answer: "Yes, if you can still resolve the account and reach its PDS. Both clients read and write the **same personal Space** directly. A search service is outside that path."),

        demo("index", "Databases", "Why might a database ignore an index you built for this exact query?",
             hint: "The same query asks for one day of orders or an entire year. What would you look for in each query plan?",
             answer: "The planner estimates **total cost**. Looking up most rows through an index can take more work than a sequential scan. Compare the estimated and actual row counts, pages read and timings with `EXPLAIN ANALYZE`."),
        demo("on-call", "Databases", "Two doctors each see the other on call. Both sign off. How did the database let that happen?",
             hint: "They updated different rows. Sketch the order of reads and writes, then protect the rule that someone must stay on call.",
             answer: "This is **write skew**. Both transactions read the same snapshot and update different rows. Each sees someone else on call. Run the check and update in a serializable transaction with retries, or lock a shared roster row before checking."),
        demo("replica", "Databases", "You change your profile photo, refresh, and see the old one. Where would you look first?",
             hint: "The old photo appears only on some requests. How would you distinguish a stale cache from a lagging replica?",
             answer: """
                Trace the **version** returned by each layer. Bypass the cache and compare the primary with the replica.

                ```mermaid
                flowchart TD
                    A[Write] --> B[Primary]
                    B -->|Replication| C[Replica]
                    C --> D[Read]
                ```

                If the replica lags, route the user’s next read to the primary or wait until that replica has applied the write.
                """),
        demo("pagination", "Databases", "New posts keep arriving as you scroll. How do you avoid showing the same post twice?",
             hint: "Two posts have the same timestamp. What would you put in the cursor?",
             answer: "Use a **stable order** such as `created_at DESC, id DESC`. Put both fields from the last item in your cursor. The next page starts strictly below that pair. Newer inserts won’t shift the boundary."),
        demo("migration", "Databases", "How would you rename a column while old and new servers are both taking traffic?",
             hint: "Talk through the deployment in order. Halfway through, you have to roll back.",
             answer: """
                1. Add the new column and keep the old one.
                2. Write both, backfill old rows, and check for drift.
                3. Switch reads after all writers agree.
                4. Drop the old column after the rollback window closes.
                """),

        demo("first-byte", "Networking", "You tap a link on a new phone. What happens before the first byte of the page arrives?",
             hint: "Now open the same link a second time. Which steps could disappear?",
             answer: "A cold HTTPS request typically resolves the hostname, establishes a secure connection, sends the HTTP request, then waits for the server’s first response byte. A warm request can reuse **DNS, a connection or the response itself**."),
        demo("wifi", "Networking", "Your call survives the switch from Wi-Fi to mobile data. What had to change underneath it?",
             hint: "The other person hears a short gap. Which parts of the call need to survive the switch?",
             answer: "The phone’s address and network path can change while the **call identity** stays the same. For example, a WebRTC client can find a new path with ICE and keep the call alive. A jitter buffer can hide a short gap."),
        demo("lag", "Networking", "Why can a game feel laggy on a connection that downloads a movie in seconds?",
             hint: "What would you measure during a match that a download speed test might miss?",
             answer: "A download measures **throughput**. A game depends on how quickly and consistently small updates arrive. Check round-trip time, jitter, packet loss and delays under load."),
        demo("backpressure", "Networking", "A server produces messages twice as fast as a phone can read them. Where do they go?",
             hint: "Compare live location updates with chat messages. Which ones can you afford to drop?",
             answer: "Messages pile up in queues until a limit is reached. Apply **backpressure** with a bounded queue and a signal to slow the producer. Coalesce stale positions. Persist chat messages and resume from the last acknowledged ID."),
        demo("live", "Networking", "How would you get a live score to a million phones when a goal goes in?",
             hint: "Half the fans reconnect at once. What do they need to receive first?",
             answer: "Publish a versioned update once, then fan it out through regional gateways. On reconnect send the latest **snapshot** and resume changes from its version. Spread retries over time to avoid another spike."),

        demo("delegate", "Agent design", "What’s the smallest piece of work you’d trust an agent to ship while you sleep?",
             hint: "Name one thing it can decide, one thing it must verify, and one reason it should stop."),
        demo("context", "Agent design", "An agent needs a decision from you tomorrow. What should it save while the problem is fresh?",
             hint: "Imagine reading the question halfway through a walk with no editor or chat history."),
        demo("conflict", "Agent design", "Two agents recommend opposite fixes for the same bug. How would you settle it?",
             hint: "Design one experiment whose result would make you change your mind."),
        demo("tests", "Agent design", "The agent wrote the feature and all its tests. What mistake could still pass every test?",
             hint: "Pick a feature you know well. Where would you find an independent example of correct behavior?"),
        demo("stale", "Agent design", "You answered a question yesterday. Today the code has changed. Should the agent still act on your answer?",
             hint: "What would you attach to the question so the agent could tell when the answer has gone stale?"),

        demo("first-minute", "Product sense", "A friend opens your app for the first time. What should they be able to do in one minute?",
             hint: "They skip every explanation. How would they discover the part that makes the app worth keeping?"),
        demo("fewer", "Product sense", "People spend half as much time in the app after a redesign. Did it work?",
             hint: "Tell two stories that fit the same number. What observation would distinguish them?"),
        demo("cut", "Product sense", "If you had to remove one feature from a product you love, which would it be?",
             hint: "Who would miss it most? How would those people get the same job done?"),
        demo("quiet", "Product sense", "What would make a reminder feel welcome on a busy day?",
             hint: "Think of a notification you dismissed this week. What would have made that moment a better one?"),
        demo("interview", "Product sense", "Someone says they’d love to use your idea. What would you ask them next?",
             hint: "Try to learn what they did the last time they had the problem, without pitching your solution."),

        demo("moon", "Everyday puzzles", "Why does the Moon seem to follow you when you walk?",
             hint: "Compare the Moon with a nearby lamppost and a distant building as you move.",
             answer: "The effect is **motion parallax**. As you walk, the direction to a nearby lamppost changes quickly. The same step barely changes the direction to the Moon, so it seems to travel with you."),
        demo("mirror", "Everyday puzzles", "Why does a mirror seem to swap left and right but leave up and down alone?",
             hint: "Imagine holding a sheet of transparent paper with a word written on it. Which way would you turn it?",
             answer: "A flat mirror reverses the axis **perpendicular to its surface**. A hand pointing toward the mirror appears to point back. Left and right seem swapped because we imagine turning around to face ourselves."),
        demo("queue", "Everyday puzzles", "Why does the other checkout line always seem to move faster?",
             hint: "Invent a fair way to test that feeling over ten trips to the store.",
             answer: "If three identical lines have random independent delays, your line is fastest only about **one time in three**. Comparing it with the best alternative makes it feel slow. Pick one comparison line in advance and time both."),
        demo("bike", "Everyday puzzles", "When you lean into a turn on a bike, what keeps you from falling over?",
             hint: "Imagine taking the same bend more slowly. What would you change about the way you lean?",
             answer: "Leaning aligns the force from the road with your center of mass so the bike doesn’t tip over. Its inward component turns you. On level ground, `tan θ = v² / (r g)`, so the same turn at lower speed needs **less lean**."),
        demo("ice", "Everyday puzzles", "A glass is full to the brim with ice water. Will it overflow when the floating ice melts?",
             hint: "Make a prediction first. Then try the same thought experiment with a pebble frozen inside the ice.",
             answer: "**No**, assuming fresh water and floating ice. The ice already displaces its own weight in water. After melting, that same mass of water fills the displaced volume. A pebble that sinks displaces less water than it did while floating, so the level falls."),
    ]

    private static func demo(_ id: String, _ notebook: String, _ prompt: String, hint: String, answer: String? = nil) -> Card {
        Card(id: "demo-" + id, notebook: notebook, prompt: prompt, createdAt: "", hint: hint, answer: answer)
    }

    var sample: Bool { id.hasPrefix("demo-") }
}
