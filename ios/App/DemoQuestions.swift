// IDs are stored in drafts, recordings and history. Keep them stable across app updates.
extension Card {
    static let samples: [Card] = [
        demo("pin", "Rust", "What does Pin protect in Rust, and when would moving a value break something?"),
        demo("drop", "Rust", "When does Rust call Drop? Walk through an example with two resources."),
        demo("borrow", "Rust", "How would you explain borrowing to someone who has only used a garbage collector?"),

        demo("seat", "System design", "Two people tap the last seat at once. Who gets it?",
             reason: "Walk me through both requests. At what exact step does one of them lose?"),
        demo("payment", "System design", "The bank took the money. Your server timed out. What happens when the buyer tries again?",
             reason: "The buyer has switched phones. How would you tell a retry from a second purchase?"),
        demo("gate", "System design", "Two gates scan copies of the same ticket while the venue is offline. What can you still guarantee?",
             reason: "People are waiting outside. Which risk would you accept, and what would you tell the staff?"),

        demo("interrupt", "Thinking aloud", "When should your agent interrupt you instead of saving a question for your walk?",
             reason: "Think of the last time an agent broke your concentration. What could it safely have done on its own?"),
        demo("maybe", "Thinking aloud", "You floated three ideas on a walk. How should your agent know which one to build?",
             reason: "What would you say differently if you were still exploring?"),
        demo("return", "Thinking aloud", "What’s one idea you keep meaning to come back to?",
             reason: "What would you want to find on your desk tomorrow to make it easy to pick up again?"),

        demo("handle", "AT Protocol", "I changed my Bluesky handle. How does my phone know those old answers are still mine?",
             reason: "The old handle now belongs to someone else. Walk through what you would look up before showing a cached answer."),
        demo("host", "AT Protocol", "If I move to a new PDS, how does an app find me again?",
             reason: "The app has been offline for a month. What can it trust from its last session?"),
        demo("audience", "AT Protocol", "I want an agent to read my interview answers but never my journal. Where do you draw the boundary?",
             reason: "Imagine the agent can ask the server for everything it has permission to read. What would it get?"),
        demo("ownership", "AT Protocol", "What do I actually own if somebody else runs my server?",
             reason: "The host tells you it closes on Friday. What would you want to be able to take with you?"),
        demo("no-index", "AT Protocol", "Could this app keep working if every public search index went offline?",
             reason: "Trace one private question from the agent to the phone and back. Which services are on that path?"),

        demo("index", "Databases", "Why might a database ignore an index you built for this exact query?",
             reason: "The same query asks for one day of orders or an entire year. What would you look for in each query plan?"),
        demo("on-call", "Databases", "Two doctors each see the other on call. Both sign off. How did the database let that happen?",
             reason: "They updated different rows. Sketch the order of reads and writes, then protect the rule that someone must stay on call."),
        demo("replica", "Databases", "You change your profile photo, refresh, and see the old one. Where would you look first?",
             reason: "The old photo appears only on some requests. How would you distinguish a stale cache from a lagging replica?"),
        demo("pagination", "Databases", "New posts keep arriving as you scroll. How do you avoid showing the same post twice?",
             reason: "Two posts have the same timestamp. What would you put in the cursor?"),
        demo("migration", "Databases", "How would you rename a column while old and new servers are both taking traffic?",
             reason: "Talk through the deployment in order. Halfway through, you have to roll back."),

        demo("first-byte", "Networking", "You tap a link on a new phone. What happens before the first byte of the page arrives?",
             reason: "Now open the same link a second time. Which steps could disappear?"),
        demo("wifi", "Networking", "Your call survives the switch from Wi-Fi to mobile data. What had to change underneath it?",
             reason: "The other person hears a short gap. Which parts of the call need to survive the switch?"),
        demo("lag", "Networking", "Why can a game feel laggy on a connection that downloads a movie in seconds?",
             reason: "What would you measure during a match that a download speed test might miss?"),
        demo("backpressure", "Networking", "A server produces messages twice as fast as a phone can read them. Where do they go?",
             reason: "Compare live location updates with chat messages. Which ones can you afford to drop?"),
        demo("live", "Networking", "How would you get a live score to a million phones when a goal goes in?",
             reason: "Half the fans reconnect at once. What do they need to receive first?"),

        demo("delegate", "Agent design", "What’s the smallest piece of work you’d trust an agent to ship while you sleep?",
             reason: "Name one thing it can decide, one thing it must verify, and one reason it should stop."),
        demo("context", "Agent design", "An agent needs a decision from you tomorrow. What should it save while the problem is fresh?",
             reason: "Imagine reading the question halfway through a walk with no editor or chat history."),
        demo("conflict", "Agent design", "Two agents recommend opposite fixes for the same bug. How would you settle it?",
             reason: "Design one experiment whose result would make you change your mind."),
        demo("tests", "Agent design", "The agent wrote the feature and all its tests. What mistake could still pass every test?",
             reason: "Pick a feature you know well. Where would you find an independent example of correct behavior?"),
        demo("stale", "Agent design", "You answered a question yesterday. Today the code has changed. Should the agent still act on your answer?",
             reason: "What would you attach to the question so the agent could tell when the answer has gone stale?"),

        demo("first-minute", "Product sense", "A friend opens your app for the first time. What should they be able to do in one minute?",
             reason: "They skip every explanation. How would they discover the part that makes the app worth keeping?"),
        demo("fewer", "Product sense", "People spend half as much time in the app after a redesign. Did it work?",
             reason: "Tell two stories that fit the same number. What observation would distinguish them?"),
        demo("cut", "Product sense", "If you had to remove one feature from a product you love, which would it be?",
             reason: "Who would miss it most? How would those people get the same job done?"),
        demo("quiet", "Product sense", "What would make a reminder feel welcome on a busy day?",
             reason: "Think of a notification you dismissed this week. What would have made that moment a better one?"),
        demo("interview", "Product sense", "Someone says they’d love to use your idea. What would you ask them next?",
             reason: "Try to learn what they did the last time they had the problem, without pitching your solution."),

        demo("moon", "Everyday puzzles", "Why does the Moon seem to follow you when you walk?",
             reason: "Compare the Moon with a nearby lamppost and a distant building as you move."),
        demo("mirror", "Everyday puzzles", "Why does a mirror seem to swap left and right but leave up and down alone?",
             reason: "Imagine holding a sheet of transparent paper with a word written on it. Which way would you turn it?"),
        demo("queue", "Everyday puzzles", "Why does the other checkout line always seem to move faster?",
             reason: "Invent a fair way to test that feeling over ten trips to the store."),
        demo("bike", "Everyday puzzles", "When you lean into a turn on a bike, what keeps you from falling over?",
             reason: "Imagine taking the same bend more slowly. What would you change about the way you lean?"),
        demo("ice", "Everyday puzzles", "A glass is full to the brim with ice water. Will it overflow when the floating ice melts?",
             reason: "Make a prediction first. Then try the same thought experiment with a pebble frozen inside the ice.")
    ]

    private static func demo(_ id: String, _ notebook: String, _ prompt: String, reason: String? = nil) -> Card {
        Card(id: "demo-" + id, notebook: notebook, prompt: prompt, createdAt: "", reason: reason)
    }

    var sample: Bool { id.hasPrefix("demo-") }
}
