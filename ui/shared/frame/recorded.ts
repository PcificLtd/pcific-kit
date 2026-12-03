/**
 * Recorded answers, in the same shapes the live API returns, for a shop
 * trying a tool before it has a session. One watch runs through every tool,
 * so the studio's whole journey reads as one listing: photos, a draft, a
 * check, a buyer's question and the trust strip.
 */

export const WATCH_PHOTOS = [
  { id: "photo-front", src: "/static/demo/watch-front.jpg", alt: "The watch from the front" },
  { id: "photo-dial", src: "/static/demo/watch-dial.jpg", alt: "The dial up close" },
  { id: "photo-caseback", src: "/static/demo/watch-caseback.jpg", alt: "The case back" },
  { id: "photo-clasp", src: "/static/demo/watch-clasp.jpg", alt: "The clasp" },
];

export const SELLER_NOTES = "Rolex Explorer II 226570, white dial, bought new in 2021, box and papers, light desk wear on the clasp.";

export const RECORDED_PIXEL_TRACE_CODE = "PCF-IMG-7Q4KXD-28MRTA";

export const ORBIT_QUESTIONS = [
  { id: "q1", question: "Has the watch been serviced since you bought it?", field: "/service_history", options: ["Never serviced", "Serviced by Rolex", "Serviced elsewhere"] },
  { id: "q2", question: "Do you still have the original receipt?", field: "/receipt", options: ["Yes", "No"] },
  { id: "q3", question: "Is the bracelet the original, with every link?", field: "/description", options: [] },
];

export const ORBIT_DRAFT = {
  title: "Rolex Explorer II 226570, white Polar dial, full set, 2021",
  description: "Rolex Explorer II reference 226570 with the white Polar dial, bought new in 2021 and never serviced. Comes with the original box, papers and receipt. Light desk wear on the clasp; the case and crystal are clean. Original bracelet with every link.",
  condition: "Very good",
  price: "8450",
};

export const ORBIT_PRICE = { quickSale: "£7,950", recommended: "£8,450", patient: "£8,900", sources: 6 };

export const ORBIT_FAQ = [
  { question: "Does it come with the box and papers?", answer: "Yes. The original box, warranty card and receipt are included." },
  { question: "Has it been serviced?", answer: "No. It has not been serviced since it was bought new in 2021." },
  { question: "Is the bracelet complete?", answer: "Yes. It is the original bracelet with every link." },
];

export type Verdict = { name: string; meaning: "pass" | "review" | "block" };

export type Fix = { field?: string; target?: "field" | "photos"; importance: string; problem: string; fix: string };

export type SellerQuestion = { id: string; question: string; field?: string | null };

export type ReviewView = {
  score: number;
  verdict: Verdict;
  summary: string;
  fixes: Fix[];
  buyerQuestions: string[];
  sellerQuestions: SellerQuestion[];
};

export const FIRST_REVIEW: ReviewView = {
  score: 6,
  verdict: { name: "Caution", meaning: "review" },
  summary: "A clear reference and dial, but the listing does not say whether the watch has been serviced or whether the bracelet is complete.",
  fixes: [
    { field: "/description", importance: "important", problem: "Service history is not stated.", fix: "Say whether and where the watch has been serviced." },
    { field: "/description", importance: "useful", problem: "It does not say whether the bracelet has every link.", fix: "Say how many links are included." },
  ],
  buyerQuestions: ["Can you share a photo of the papers with the serial number covered?"],
  sellerQuestions: [
    { id: "q1", question: "Has the watch been serviced since you bought it?", field: "/description" },
    { id: "q2", question: "Does the bracelet have every original link?", field: "/description" },
  ],
};

export const SECOND_REVIEW: ReviewView = {
  score: 9,
  verdict: { name: "Looks good", meaning: "pass" },
  summary: "Complete and consistent: reference, dial, year, full set, service history and bracelet are all stated.",
  fixes: [],
  buyerQuestions: ["Can you share a photo of the papers with the serial number covered?"],
  sellerQuestions: [],
};

export const SELLER_ANSWERS = {
  q1: "Never serviced. It runs within a few seconds a day.",
  q2: "Yes, every original link is included.",
} satisfies Record<string, string>;

export type AskBlock =
  | { type: "text"; text: string; sources: number[] }
  | { type: "quote"; text: string; source: number }
  | { type: "page"; title: string; url: string };

/** A source as the buyer sees it: a document and its section, this listing, or a web page with its link. */
export type AskSource = { number: number; label: string; url?: string };

export type AskAnswer = { blocks: AskBlock[]; sources: AskSource[]; status: "answered" | "not_covered"; supportLink?: string };

export const ASK_AI_NOTICE = "AI written. Check the details with the shop before you buy.";

export const ASK_SUGGESTIONS = ["Can I return it if it doesn't fit?", "Is it the full set?", "How fast is delivery?"];

export const ASK_ANSWERS = {
  "Can I return it if it doesn't fit?": {
    status: "answered",
    blocks: [
      { type: "text", text: "Yes. You can return it within 30 days of delivery, as long as it comes back unworn and in its original box.", sources: [1] },
      { type: "quote", text: "Return any item within 30 days of delivery for a full refund, unworn and in its original packaging.", source: 1 },
      { type: "text", text: "The bracelet can be sized by a jeweller first, but the shop asks you to keep every removed link so the return is complete.", sources: [1, 2] },
      { type: "page", title: "Returns policy", url: "#returns" },
    ],
    sources: [
      { number: 1, label: "Returns policy, Who can return" },
      { number: 2, label: "This listing" },
    ],
  },
  "Is it the full set?": {
    status: "answered",
    blocks: [
      { type: "text", text: "Yes. The listing says it comes with the original box, papers and receipt from 2021.", sources: [1] },
      { type: "text", text: "The bracelet is the original with every link, so nothing needs to be bought to make it complete.", sources: [1] },
    ],
    sources: [{ number: 1, label: "This listing" }],
  },
  "How fast is delivery?": {
    status: "answered",
    blocks: [
      { type: "text", text: "Watches ship insured by next-day tracked delivery, and arrive within one working day when ordered before 2pm.", sources: [1] },
      { type: "text", text: "Someone needs to sign for it, so choose an address where a person will be in.", sources: [1] },
    ],
    sources: [{ number: 1, label: "Delivery and insurance, Next-day delivery" }],
  },
} satisfies Record<string, AskAnswer>;

/** The recorded answer to a question, or the honest "not covered" one. */
export function recordedAnswer(question: string): AskAnswer {
  return Object.entries(ASK_ANSWERS).find(([asked]) => asked === question)?.[1] ?? ASK_NOT_COVERED;
}

/** A recorded seller answer by question id. */
export function recordedSellerAnswer(id: string): string {
  return Object.entries(SELLER_ANSWERS).find(([question]) => question === id)?.[1] ?? "Yes.";
}

export const ASK_NOT_COVERED: AskAnswer = {
  status: "not_covered",
  blocks: [{ type: "text", text: "Nothing the shop has written covers that yet. The shop can tell you directly.", sources: [] }],
  sources: [],
  supportLink: "#contact",
};

export type RecordedChatMessage = {
  id: string;
  senderId: string;
  senderName: string;
  text: string;
  maskedText: string;
  warn?: boolean;
  label?: string;
  createdAt: string;
};

export const CHAT_DEMO_SENDER = "buyer_41";

export const CHAT_DEMO_READER_WARNING = {
  title: "Keep your chat and payment on Threadloop",
  body: "Contact details in this conversation were hidden to protect you. Paying or talking outside Threadloop removes buyer protection.",
  label: "Contact detail hidden",
};

export const CHAT_DEMO_INITIAL: RecordedChatMessage[] = [
  {
    id: "demo-1",
    senderId: "seller_9",
    senderName: "Hannah (Seller)",
    text: "Hi! Yes, the Explorer II is still available and comes with the original box and papers.",
    maskedText: "Hi! Yes, the Explorer II is still available and comes with the original box and papers.",
    createdAt: "10:12",
  },
  {
    id: "demo-2",
    senderId: "seller_9",
    senderName: "Hannah (Seller)",
    text: "If you want extra photos, text me on [phone number].",
    maskedText: "If you want extra photos, text me on [phone hidden].",
    warn: true,
    label: CHAT_DEMO_READER_WARNING.label,
    createdAt: "10:13",
  },
];

export const CHAT_DEMO_PROMPTS = {
  normal: "Is the warranty card dated 2021 as well?",
  masked: "Great, you can email me receipts at [email address].",
  confirm: "Would you take £8,200 by PayPal friends and family instead?",
  blocked: "Send it to my PayPal directly and skip checkout.",
};
