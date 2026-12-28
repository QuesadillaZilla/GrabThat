// The stamps that come with GrabThat (PRD ED-49), in groups, with the words they're found by. The
// drawings are our own. A stamp's value in a document is its id here, or the emoji itself; your own
// stamps are `own:*` (see pictures.ts).

export const STAMP_GROUPS = ["Marks", "Arrows", "Pointers", "People", "Things", "Badges", "Emoji"] as const;
export type StampGroup = (typeof STAMP_GROUPS)[number];

/** A one-color drawing in a box of 24 by 24. */
export type Art = {
  d: string;
  /** "line": drawn with a line. "solid": filled in. "edge": filled in, with a white edge to stand
   *  out on anything. */
  look: "line" | "solid" | "edge";
};
export type Stamp = { id: string; name: string; group: StampGroup; words: string; art?: Art; badge?: string };

/** How thick the lines of a drawing are. */
export const ART_LINE = 2.3;
/** What a stamp that takes a color starts with. */
export const STAMP_COLOR = "#FF3B30";

type Row = [id: string, name: string, words: string, d: string, look?: Art["look"]];
const drawn = (group: StampGroup, rows: Row[], also = ""): Stamp[] => rows.map(([id, name, words, d, look = "line"]) => ({ id: `art:${id}`, name, group, words: words + also, art: { d, look } }));
/** The ones with colors of their own (drawn in render.ts). */
const full = (group: StampGroup, rows: [id: string, name: string, words: string][]): Stamp[] => rows.map(([id, name, words]) => ({ id: `icon:${id}`, name, group, words }));
const badges = (rows: [text: string, words: string][]): Stamp[] =>
  rows.map(([text, words]) => ({ id: `badge:${text}`, name: text === "OK" ? text : text[0] + text.slice(1).toLowerCase(), group: "Badges", words: `badge label tag ${words}`, badge: text }));
const emoji = (rows: [string, string, string][]): Stamp[] => rows.map(([id, name, words]) => ({ id, name, group: "Emoji", words: `emoji ${words}` }));

const HAND = "M9 12.5V4.2a1.6 1.6 0 0 1 3.2 0V9.5l.3-.1a1.5 1.5 0 0 1 2.6.6 1.5 1.5 0 0 1 2.5.8 1.4 1.4 0 0 1 2.4 1V16c0 3.5-2 5.5-5.5 5.5h-1.5c-2.2 0-3.5-1-4.5-2.7L4.8 14.3c-.9-1.6 1-2.9 2.2-1.7z";
const ARROW = "M6 2.5V19l4-3.8 2.7 6.2 2.8-1.2-2.7-6.1H18.5z";

export const STAMPS: Stamp[] = [
  ...full("Marks", [
    ["check", "Green check", "tick yes done ok right correct pass"],
    ["cross", "Red cross", "no wrong x close delete fail"],
    ["warning", "Warning", "caution alert danger triangle"],
    ["info", "Info", "information about note i"],
    ["question", "Question", "help what ask"],
    ["star", "Gold star", "favorite best rate"],
    ["heart", "Pink heart", "love like favorite"],
    ["block", "No entry", "stop forbidden block ban"],
  ]),
  ...drawn("Marks", [
    ["check", "Check", "tick yes done ok right correct", "M4 13l5 5L20 6"],
    ["cross", "Cross", "no wrong x close delete", "M6 6l12 12M18 6L6 18"],
    ["question", "Question mark", "help what ask", "M8 8.5a4 4 0 1 1 6 3.5c-1.3.8-2 1.5-2 3M12 19.5v.01"],
    ["exclaim", "Exclamation mark", "important warning alert bang", "M12 4v10.5M12 19.5v.01"],
    ["star", "Star", "favorite best rate", "M12 3l2.6 5.6 6 .7-4.5 4.1 1.2 6L12 16.4l-5.3 3 1.2-6-4.5-4.1 6-.7z", "solid"],
    ["heart", "Heart", "love like favorite", "M12 20C5 15 3 11.5 3 8.5A4.6 4.6 0 0 1 12 7a4.6 4.6 0 0 1 9 1.5c0 3-2 6.5-9 11.5z", "solid"],
    ["plus", "Plus", "add more new", "M12 5v14M5 12h14"],
    ["minus", "Minus", "less remove subtract", "M5 12h14"],
    ["flag", "Flag", "mark goal milestone", "M6 21V4h12l-3 4 3 4H6"],
    ["ring", "Circle", "round ring around", "M12 3.5a8.5 8.5 0 1 0 .01 0z"],
    ["dot", "Dot", "point bullet spot", "M12 6a6 6 0 1 0 .01 0z", "solid"],
    ["square", "Empty box", "checkbox square to do unchecked", "M5 4h14a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1z"],
    ["boxed", "Checked box", "checkbox tick done square", "M5 4h14a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1zM8 12.2l3 3 5.5-6"],
    ["burst", "Burst", "highlight new flash attention look", "M12 2.5v4M12 17.5v4M2.5 12h4M17.5 12h4M5.3 5.3l2.8 2.8M15.9 15.9l2.8 2.8M5.3 18.7l2.8-2.8M15.9 8.1l2.8-2.8"],
    ["bolt", "Bolt", "lightning fast power energy", "M13.5 2.5L5 13.5h5.5L9.5 21.5 19 10h-6z", "solid"],
    ["scribble", "Underline", "scribble wavy squiggle", "M3 13c2-3 3.5-3 4.5 0s2.5 3 4.5 0 3.5-3 4.5 0 2.5 3 4.5 0"],
  ]),
  ...drawn("Arrows", [
    ["right", "Right arrow", "next forward", "M4 12h15M13 6l6 6-6 6"],
    ["left", "Left arrow", "back previous", "M20 12H5M11 6l-6 6 6 6"],
    ["up", "Up arrow", "top above", "M12 20V5M6 11l6-6 6 6"],
    ["down", "Down arrow", "bottom below", "M12 4v15M6 13l6 6 6-6"],
    ["upright", "Up and right", "diagonal external arrow", "M6 18L18 6M9 6h9v9"],
    ["downright", "Down and right", "diagonal arrow", "M6 6l12 12M18 9v9H9"],
    ["wide", "Wide arrow", "block big right", "M3 9h9V4.5L21 12l-9 7.5V15H3z", "solid"],
    ["curve", "Curved arrow", "turn around bend forward redo", "M4 18c0-8 6-11 15-10M14 3l5 5-5 5"],
    ["back", "Curved back arrow", "undo return reply bend", "M20 18c0-8-6-11-15-10M10 3L5 8l5 5"],
    ["refresh", "Refresh", "reload again loop sync", "M20 12a8 8 0 1 1-2.5-5.8M20 3v5h-5"],
    ["swap", "Swap", "exchange both ways switch", "M4 8.5h15M15 4.5l4 4-4 4M20 16H5M9 12l-4 4 4 4"],
    ["across", "Left and right", "both ways width horizontal", "M3 12h18M7 7.5L2.7 12 7 16.5M17 7.5l4.3 4.5-4.3 4.5"],
    ["tall", "Up and down", "both ways height vertical", "M12 3v18M7.5 7L12 2.7 16.5 7M7.5 17l4.5 4.3 4.5-4.3"],
    ["move", "Move", "drag all directions", "M12 3v18M3 12h18M9 5.5L12 2.5l3 3M9 18.5l3 3 3-3M5.5 9l-3 3 3 3M18.5 9l3 3-3 3"],
    ["grow", "Expand", "bigger enlarge full screen", "M14 4h6v6M20 4l-7 7M10 20H4v-6M4 20l7-7"],
    ["enter", "Return", "enter newline key", "M20 5v7a2 2 0 0 1-2 2H5M9.5 9.5L5 14l4.5 4.5"],
    ["chevron", "Chevron", "next right angle", "M9 4.5l7.5 7.5L9 19.5"],
    ["skip", "Double chevron", "fast forward next", "M5 5l7 7-7 7M12.5 5l7 7-7 7"],
  ]),
  ...full("Pointers", [
    ["pointer", "Mac pointer", "mouse cursor arrow click"],
    ["hand", "Mac hand", "mouse cursor link click finger pointer"],
    ["text", "Mac text pointer", "mouse cursor type ibeam"],
    ["crosshair", "Mac crosshair", "mouse cursor target aim pointer"],
  ]),
  ...drawn("Pointers", [
    ["pointer", "Pointer", "mouse cursor arrow click", ARROW, "edge"],
    ["hand", "Hand", "mouse cursor link click finger pointer tap", HAND, "edge"],
    ["outline", "Outlined pointer", "mouse cursor arrow click", ARROW],
    ["click", "Click", "mouse cursor press pointer tap", "M10 10l10.5 4-4.7 1.8L14 20.5zM9 2.5v3M2.5 9h3M4.4 4.4l2.1 2.1M13.6 4.4l-2.1 2.1M4.4 13.6l2.1-2.1"],
    ["tap", "Tap", "touch finger press pointer", "M12 9a3 3 0 1 0 .01 0zM12 4.5a7.5 7.5 0 1 0 .01 0z"],
    ["target", "Target", "aim crosshair pointer goal", "M12 5a7 7 0 1 0 .01 0zM12 2v6M12 16v6M2 12h6M16 12h6"],
    ["mouse", "Mouse", "scroll wheel click pointer", "M12 3a5.5 5.5 0 0 1 5.5 5.5v7a5.5 5.5 0 0 1-11 0v-7A5.5 5.5 0 0 1 12 3zM12 7v3"],
  ]),
  ...drawn("People", [
    ["person", "Person", "user account profile", "M12 4a4 4 0 1 0 .01 0zM4 21c0-5 3-8 8-8s8 3 8 8"],
    ["people", "People", "users team group", "M9 5a3.5 3.5 0 1 0 .01 0zM2 20c0-4 2.5-6.5 7-6.5s7 2.5 7 6.5M16 5.3a3.2 3.2 0 0 1 0 6.2M18.5 14.3c2 .9 3.5 2.9 3.5 5.7"],
    ["addperson", "Add person", "user invite new join", "M9.5 5a3.5 3.5 0 1 0 .01 0zM2.5 20c0-4 2.5-6.5 7-6.5s7 2.5 7 6.5M19 8v6M16 11h6"],
    ["thumb", "Thumbs up", "yes like good approve", "M7 11l4-8c2 0 2.5 1.2 2 3l-.7 3H19c1.5 0 2.2 1 2 2.2l-1.3 7c-.2 1.2-1 1.8-2 1.8H7zM3 11h4v9H3z"],
    ["thumbdown", "Thumbs down", "no dislike bad reject", "M7 13l4 8c2 0 2.5-1.2 2-3l-.7-3H19c1.5 0 2.2-1 2-2.2l-1.3-7c-.2-1.2-1-1.8-2-1.8H7zM3 13h4V4H3z"],
    ["smile", "Smile", "happy face good", "M12 3a9 9 0 1 0 .01 0zM8.5 9.5v.01M15.5 9.5v.01M8 14c1.8 2.7 6.2 2.7 8 0"],
    ["frown", "Frown", "sad face bad unhappy", "M12 3a9 9 0 1 0 .01 0zM8.5 9.5v.01M15.5 9.5v.01M8 16.5c1.8-2.7 6.2-2.7 8 0"],
    ["eye", "Eye", "look see view watch visible", "M2 12c5-8.5 15-8.5 20 0-5 8.5-15 8.5-20 0zM12 9a3 3 0 1 0 .01 0z"],
    ["hidden", "Hidden", "eye private not visible", "M2 12c5-8.5 15-8.5 20 0-5 8.5-15 8.5-20 0zM12 9a3 3 0 1 0 .01 0zM4 20.5L20 3.5"],
    ["speech", "Speech", "talk comment message chat say", "M4 4h16v12h-8l-5 4.5V16H4z"],
  ]),
  ...drawn("Things", [
    ["lock", "Lock", "secure private closed password", "M5 11h14v10H5zM8 11V7.5a4 4 0 0 1 8 0V11M12 15v2.5"],
    ["unlock", "Unlock", "open unsecured password", "M5 11h14v10H5zM8 11V7a4 4 0 0 1 7.7-1.5M12 15v2.5"],
    ["key", "Key", "password access login", "M8 11.5a4.3 4.3 0 1 0 .01 0zM11 12.7L20 3.5M16.5 7l3.5 3.5"],
    ["gear", "Settings", "gear cog options preferences", "M12 9a3 3 0 1 0 .01 0zM12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1M12 5.5a6.5 6.5 0 1 0 .01 0z"],
    ["search", "Search", "find magnifier look zoom", "M10.5 4a6.5 6.5 0 1 0 .01 0zM15.5 15.5L20.5 20.5"],
    ["trash", "Trash", "delete remove bin garbage", "M4 6.5h16M9 6.5V3.5h6v3M6 6.5l1 14.5h10l1-14.5M10 11v6M14 11v6"],
    ["pencil", "Pencil", "edit write change", "M4 20l1-5L16.5 3.5l4 4L9 19zM13.5 6.5l4 4"],
    ["mail", "Mail", "email envelope message letter", "M3 5.5h18v13H3zM3 6.5l9 7 9-7"],
    ["calendar", "Calendar", "date day schedule", "M4 5h16v16H4zM4 10h16M8.5 2.5v4.5M15.5 2.5v4.5"],
    ["clock", "Clock", "time wait hour late", "M12 3a9 9 0 1 0 .01 0zM12 7v5.5l3.5 2"],
    ["bell", "Bell", "notification alert remind", "M5 17.5c1.5-1.5 1.5-3.5 1.5-7a5.5 5.5 0 0 1 11 0c0 3.5 0 5.5 1.5 7zM10 21h4"],
    ["pin", "Map pin", "location place where address", "M12 21.5C7.5 16.5 5 13 5 9.5a7 7 0 0 1 14 0c0 3.5-2.5 7-7 12zM12 7a2.5 2.5 0 1 0 .01 0z"],
    ["house", "House", "home main building", "M3 11.5L12 3.5l9 8M5.5 9.5V20.5h13V9.5M10 20.5v-6h4v6"],
    ["link", "Link", "url chain web address", "M10 14a4.5 4.5 0 0 0 6.5.3l3-3a4.5 4.5 0 0 0-6.4-6.4l-1.3 1.3M14 10a4.5 4.5 0 0 0-6.5-.3l-3 3a4.5 4.5 0 0 0 6.4 6.4l1.3-1.3"],
    ["clip", "Paper clip", "attach attachment file", "M20 11.5l-8.5 8.5a5 5 0 0 1-7-7L13.5 4a3.3 3.3 0 0 1 4.7 4.7l-8.7 8.7a1.6 1.6 0 0 1-2.3-2.3l7.8-7.8"],
    ["folder", "Folder", "files directory", "M3 5.5h6.5l2 2.5H21v11.5H3z"],
    ["file", "Document", "file page paper text", "M5.5 3h9l4.5 4.5V21h-13.5zM14 3v5h5M9 13h6M9 17h6"],
    ["picture", "Picture", "image photo", "M3 4.5h18v15H3zM3 16l5-5 4.5 4.5L15.5 12.5l5.5 5M15.5 8.5v.01"],
    ["cloud", "Cloud", "online upload weather sync", "M7 19h10.5a4.5 4.5 0 0 0 .5-9A6.5 6.5 0 0 0 5.6 11 4 4 0 0 0 7 19z"],
    ["download", "Download", "save get arrow down", "M12 3v12M7 10.5l5 5 5-5M4 20.5h16"],
    ["upload", "Upload", "send share arrow up", "M12 16V4M7 8.5l5-5 5 5M4 20.5h16"],
    ["cart", "Cart", "shop buy order basket", "M2.5 4h3l2.5 11.5h10.5L21 7.5H6.5M9.5 20v.01M17 20v.01"],
    ["card", "Bank card", "credit payment pay money", "M2.5 5.5h19v13h-19zM2.5 10h19M6 15h4"],
    ["tag", "Price tag", "label sale shop", "M3.5 3.5h8.5L21 12.5 12.5 21 3.5 12zM8 8v.01"],
    ["bulb", "Light bulb", "idea tip hint", "M9 17.5c0-2.5-3-3.5-3-8a6 6 0 0 1 12 0c0 4.5-3 5.5-3 8zM10 21h4"],
    ["bug", "Bug", "error problem insect", "M8 10a4 4 0 0 1 8 0v5a4 4 0 0 1-8 0zM9 6.5L7 4M15 6.5L17 4M8 12.5H3.5M20.5 12.5H16M8 16l-3.5 3M16 16l3.5 3"],
    ["play", "Play", "start video run", "M6 3.5L20 12 6 20.5z", "solid"],
    ["pause", "Pause", "stop wait video", "M7 5h2.5v14H7zM14.5 5H17v14h-2.5z", "solid"],
    ["chart", "Chart", "graph data statistics numbers", "M4 20.5h16M6.5 16v-4M12 16V5M17.5 16V9"],
    ["globe", "Globe", "web world internet language site", "M12 3a9 9 0 1 0 .01 0zM3 12h18M12 3c-5.5 5.5-5.5 12.5 0 18 5.5-5.5 5.5-12.5 0-18z"],
  ]),
  ...drawn("Things", [
    ["laptop", "Laptop", "computer mac macbook", "M5 5h14v11H5zM2 19.5h20"],
    ["screen", "Desktop screen", "computer monitor display imac", "M3 4h18v12H3zM12 16v4M8 20.5h8"],
    ["phone", "Phone", "iphone mobile cell", "M8 2.5h8a1.5 1.5 0 0 1 1.5 1.5v16a1.5 1.5 0 0 1-1.5 1.5H8A1.5 1.5 0 0 1 6.5 20V4A1.5 1.5 0 0 1 8 2.5zM11 18.5h2"],
    ["tablet", "Tablet", "ipad", "M5.5 3h13a1.5 1.5 0 0 1 1.5 1.5v15a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 19.5v-15A1.5 1.5 0 0 1 5.5 3zM10.5 18h3"],
    ["watch", "Watch", "time wrist", "M7 7h10v10H7zM8.5 7L9.5 2.5h5l1 4.5M8.5 17l1 4.5h5l1-4.5"],
    ["keyboard", "Keyboard", "type keys", "M2.5 6h19v12h-19zM6 10h.01M10 10h.01M14 10h.01M18 10h.01M8 14.5h8"],
    ["printer", "Printer", "paper print", "M7 9V3h10v6M7 17H3.5V9h17v8H17M7 14h10v7H7z"],
    ["camera", "Camera", "photo picture shot", "M3 7h4l2-3h6l2 3h4v13H3zM12 9.5a3.5 3.5 0 1 0 .01 0z"],
    ["mic", "Microphone", "audio record sound voice", "M12 3a3 3 0 0 1 3 3v5a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3zM5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21"],
    ["speaker", "Speaker", "audio sound volume loud", "M4 9.5h3.5L12 5.5v13l-4.5-4H4zM15.5 9a4 4 0 0 1 0 6M18 6.5a8 8 0 0 1 0 11"],
    ["wifi", "Wi-Fi", "wireless internet network signal", "M2.5 9a14 14 0 0 1 19 0M6 13a9 9 0 0 1 12 0M9.3 16.7a4 4 0 0 1 5.4 0M12 20v.01"],
    ["battery", "Battery", "power charge", "M3 8h15v8H3zM21 11v2M6 11v2M9.5 11v2"],
    ["plug", "Plug", "power cable electric", "M9 2.5V8M15 2.5V8M6 8h12v3a6 6 0 0 1-12 0zM12 17v4.5"],
  ], " devices"),
  ...full("Badges", [["new", "New", "badge label red"]]),
  ...badges([
    ["DONE", "finished complete ready"], ["TO DO", "todo task open"], ["IN PROGRESS", "doing working busy started"], ["OK", "yes good fine"],
    ["YES", "approve agree"], ["NO", "reject disagree"], ["BEFORE", "compare old"], ["AFTER", "compare new"],
    ["OLD", "outdated previous"], ["DRAFT", "unfinished sketch"], ["FINAL", "finished last"], ["APPROVED", "yes accepted"],
    ["REJECTED", "no declined"], ["FIXED", "solved repaired"], ["BUG", "error problem"], ["BETA", "test early"],
    ["URGENT", "important now hurry"], ["TIP", "hint advice"], ["NOTE", "remark comment"], ["HERE", "look this place"],
    ["CLICK", "press button tap"], ["PRIVATE", "secret confidential"], ["EXAMPLE", "sample demo"], ["FREE", "price sale"],
  ]),
  ...emoji([
    ["👍", "Thumbs up", "yes like good"], ["👎", "Thumbs down", "no dislike bad"], ["✅", "Check box", "tick done yes"], ["❌", "Red X", "cross no wrong"],
    ["⚠️", "Warning sign", "caution alert"], ["❓", "Red question", "help what"], ["❗", "Red exclamation", "important alert"], ["💡", "Bulb", "idea light tip"],
    ["🔥", "Fire", "hot flame"], ["⭐", "Yellow star", "favorite best"], ["❤️", "Red heart", "love like"], ["👀", "Eyes", "look see"],
    ["🎉", "Party", "celebrate congratulations"], ["🐛", "Caterpillar", "bug error"], ["🚀", "Rocket", "launch ship fast"], ["📌", "Pushpin", "pin mark place"],
    ["👉", "Pointing right", "finger hand arrow"], ["👈", "Pointing left", "finger hand arrow"], ["👆", "Pointing up", "finger hand arrow"], ["👇", "Pointing down", "finger hand arrow"],
    ["😀", "Grin", "smile happy face"], ["🤔", "Thinking", "wonder hmm face"], ["😬", "Grimace", "awkward oops face"], ["🙏", "Thanks", "please pray hands"],
    ["😂", "Laughing", "funny tears joy face"], ["😍", "Heart eyes", "love face"], ["😎", "Cool", "sunglasses face"], ["😢", "Crying", "sad tear face"],
    ["😡", "Angry", "mad face"], ["😱", "Shocked", "scream surprise face"], ["👏", "Clapping", "applause well done hands"], ["🙌", "Hands up", "hooray celebrate"],
    ["👋", "Waving", "hello hi bye hand"], ["💪", "Strong", "muscle arm"], ["💯", "Hundred", "100 perfect score"], ["🏆", "Trophy", "win prize best"],
    ["🎯", "Bullseye", "target goal aim"], ["⏰", "Alarm clock", "time late"], ["📅", "Desk calendar", "date day"], ["🔒", "Padlock", "lock secure private"],
    ["🔍", "Magnifying glass", "search find look"], ["💬", "Speech bubble", "comment chat message"], ["💰", "Money bag", "cash price cost"], ["🎁", "Gift", "present"],
    ["☕", "Coffee", "break cup tea"], ["🛑", "Stop sign", "halt no"], ["🚧", "Construction", "work in progress barrier"], ["✨", "Sparkles", "new shiny magic"],
  ]),
];

const byId = new Map(STAMPS.map((s) => [s.id, s]));
export const stampOf = (value: unknown) => byId.get(String(value));
/** Whether a stamp takes any color. */
export const takesColor = (value: unknown) => typeof value === "string" && (value.startsWith("art:") || value.startsWith("badge:"));

/** The stamps found by some words: each has to begin a word of the stamp's. Those with it in
 *  their name come first. */
export function findStamps(text: string): Stamp[] {
  const asked = text.toLowerCase().replaceAll("-", "").split(/\s+/).filter(Boolean);
  if (!asked.length) return [];
  const rank = (s: Stamp) => {
    const name = s.name.toLowerCase().replaceAll("-", "").split(" ");
    const all = [...name, ...s.words.split(" "), s.group.toLowerCase(), s.id];
    if (!asked.every((a) => all.some((w) => w.startsWith(a)))) return null;
    return asked.every((a) => name.includes(a)) ? 0 : asked.every((a) => name.some((w) => w.startsWith(a))) ? 1 : asked.every((a) => all.includes(a)) ? 2 : 3;
  };
  return STAMPS.flatMap((s) => {
    const r = rank(s);
    return r === null ? [] : [{ s, r }];
  })
    .sort((a, b) => a.r - b.r)
    .map(({ s }) => s);
}

export const RECENT_STAMPS = 6;
/** The stamps used last, the latest first. */
export const withStamp = (recent: string[], value: string) => [value, ...recent.filter((v) => v !== value)].slice(0, RECENT_STAMPS);
