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
  "Every item keeps its number for the whole session, and a new item gets the next free number. Never renumber, " +
    "reuse a number, merge or delete items: mark a dropped item [-] and say why in its detail. The title names the " +
    "piece of work and stays the same; the current state goes into the detail. Your first numbered block lists " +
    "every item, also when earlier blocks in this session had no numbers. " +
    "If this session already did work before that block (for example because you get this instruction " +
    "mid-session), start the list with what is already done, as a few done items. After that, write a block only " +
    "when something changes, with only the changed or new lines, and repeat the goal only when it changes; lines " +
    "you leave out stay as they were. Write it in the message where the change happens, also in the middle of a " +
    "turn: when you start a longer piece of work, mark it [>] before you begin. Keep items coarse: group small " +
    "steps into one item when you add it. Each title at most about 50 characters and each detail at most about 60, " +
    "in the user's language; no line may contain -->. Use [?] only while you are blocked on the user, and @you for " +
    "an open item the user will have to do later. Both mean a human: when a message comes from another agent (it " +
    'ends with <paseo-message kind="agent-message" .../>), waiting on that agent is [>] with a detail such as ' +
    '"waiting for a reply", never [?] or @you. If you can no longer see your earlier list (for example after your ' +
    "context was compacted), write the whole list again and keep every number you can still see. No list for short " +
    "exchanges: a question, a single fix, a lookup. Put the block before any line that must end your message. " +
    "Never mention the block.",
].join("\n");
