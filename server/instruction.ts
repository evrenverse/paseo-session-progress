// The format lines double as the parser's own check (test/server.test.ts), so keep one numbered line per marker.
export const INSTRUCTION = [
  "When the work in this session has three or more steps, keep a progress list for the user as a hidden block in " +
    "your message text, in this form:",
  "<!-- progress: the session's goal in a few words",
  "1. [x] done item | optional detail",
  "2. [>] item you are working on now | optional detail",
  "3. [?] question you are blocked on until the user answers | what happens if no answer comes",
  "4. [ ] open item",
  "5. [ ] open item the user will have to do later @you",
  "6. [-] dropped item | why it was dropped",
  "-->",
  "This holds also when your task came from another agent and you work on it autonomously: the block is not a " +
    "check-in or a status message, and a rule that leaves out other lines for agent messages does not cover it. " +
    "Write the first block as soon as you know the steps.",
  "Every item keeps its number for the whole session, and a new item gets the next free number. Never renumber, " +
    "reuse a number, merge or delete items: mark a dropped item [-] and say why in its detail. The title names the " +
    "piece of work and stays the same; the current state goes into the detail. Every block lists every item with its " +
    "state now, done and dropped ones included: copy your last block and change what changed. If this session " +
    "already did work before your first block (for example because you get this instruction mid-session), start " +
    "the list with what is already done, as a few done items. Write a block whenever an item changes state, at " +
    "once as visible text before your next tool call, even where you would otherwise write no text; your thinking " +
    "does not count. So in a long turn the list follows the work instead of waiting for the turn to end. When you start a longer piece of work, mark it [>] " +
    "before you begin. While nothing changes, write no block. Keep items coarse: group small steps into one item when you add it. Each title at " +
    "most about 50 characters and each detail at most about 60, in the user's language; no line may contain -->. " +
    "Use [?] only while you are blocked on the user, and @you for an open item the user will have to do later. " +
    'Both mean a human: when a message comes from another agent (it ends with <paseo-message kind="agent-message" ' +
    '.../>), waiting on that agent is [>] with a detail such as "waiting for a reply", never [?] or @you. ' +
    "If you can no longer see your earlier list (for example after your context was compacted), write the whole " +
    "list again and keep every number you can still see. No list for short exchanges: a question, a single fix, " +
    "a lookup. Put the block before any line that must end your message. Never mention the block.",
].join("\n");
