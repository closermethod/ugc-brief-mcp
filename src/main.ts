#!/usr/bin/env node
/**
 * UGC Brief MCP Server v1.0
 * By Elisabeth Hitz — the production layer for UGC creators after they land a deal.
 *
 * 7 tools that turn a brand brief into a clear, deliverable-ready plan: interpret the
 * brief, scope the deliverables, build a shot list, pick the right UGC ad format, and
 * catch the red flags before you sign or shoot.
 *
 * Creator-deals-mcp handles the money and the negotiation. This server handles the
 * WORK: what you actually shoot, in what format, to what spec, with what revisions.
 *
 * This MCP does NOT discuss or set rates — pricing is a separate conversation that
 * happens after the brand replies, never in the brief-reading stage.
 *
 * DISCLAIMER: Structured UGC-production frameworks based on documented creator practice.
 * Always confirm deliverables, usage, and revisions in writing before shooting.
 */

import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";

const MCP_META = {
  server: "ugc-brief-mcp",
  version: "1.0.1",
  last_verified: "2026-Q3",
  author: "Elisabeth Hitz",
  homepage: "https://elisabethhitz.com",
  github: "https://github.com/closermethod/ugc-brief-mcp",
  family_note: "Part of the closermethod creator MCP family. Pairs with creator-deals-mcp (deal terms), content-hooks-mcp (organic hooks), and outbound-engine-mcp (landing the deal).",
  scope_note: "This server plans the WORK, not the money. It never sets or quotes rates."
} as const;

// =====================================================
// UGC AD FORMATS
// =====================================================
const UGC_FORMATS: Record<string, any> = {
  testimonial: {
    what: "You, talking to camera, as a real user sharing a genuine result or opinion.",
    when_to_use: "Trust-building, mid/bottom-funnel, review-style campaigns.",
    structure: ["Relatable opener (who you are / your problem)", "The turn (found the product)", "Specific result or moment", "Soft recommendation"],
    watch_out: "Vague praise reads as fake. Anchor on one specific, believable detail."
  },
  problem_solution: {
    what: "Show the annoying problem first, then the product as the fix.",
    when_to_use: "Performance/paid, top-of-funnel, products that kill a specific friction.",
    structure: ["Agitate the exact annoying moment (0-3s)", "'Then I found...' (product as discovery)", "Show it working in real use", "Result + one CTA"],
    watch_out: "The first 2s must land the problem before the brand name appears."
  },
  unboxing: {
    what: "First-impression reveal of the product as it arrives.",
    when_to_use: "Launches, gifting, aesthetic/packaging-forward brands.",
    structure: ["The arrival / anticipation", "The reveal", "First real reaction + detail", "What you'll use it for"],
    watch_out: "Genuine reaction beats scripted excitement. Show one real detail others miss."
  },
  demo_tutorial: {
    what: "Show how the product works, step by step.",
    when_to_use: "Products with a learning curve or a satisfying 'how'.",
    structure: ["Show the end result FIRST", "Steps, each shown not described", "The satisfying payoff", "Where to get it"],
    watch_out: "Show the result before the steps or viewers won't trust the steps."
  },
  get_ready_with_me: {
    what: "Integrate the product naturally into a routine (GRWM, day-in-life).",
    when_to_use: "Lifestyle integration, beauty, wellness, everyday products.",
    structure: ["Set the scene / occasion", "Natural product moment in context", "Why it earns its spot in your routine", "Soft mention"],
    watch_out: "The product should feel discovered mid-routine, not the whole point."
  },
  comparison: {
    what: "Product vs. the old way, or vs. what you used before.",
    when_to_use: "Switching campaigns, differentiation, 'why this over that'.",
    structure: ["The old way and its friction", "The switch", "Side-by-side difference", "The verdict"],
    watch_out: "Never name a competitor unless the brief explicitly allows it."
  },
  hook_test_pack: {
    what: "Multiple hook variations on the same core body, for paid testing.",
    when_to_use: "Performance briefs that want to test creative angles.",
    structure: ["3-5 different opening hooks", "Same 20-second body", "Same CTA", "Deliver as separate cuts"],
    watch_out: "The brief usually wants the hooks as SEPARATE files for ad testing, not one video."
  }
};

// =====================================================
// BRIEF INTERPRETATION
// =====================================================
const BRIEF_CHECKLIST = [
  { field: "deliverables", question: "How many videos/photos, which format, what length each?" },
  { field: "usage", question: "Organic only, paid ads, whitelisting? For how many days/where?" },
  { field: "exclusivity", question: "Any competitor lockout? How narrow, how long?" },
  { field: "revisions", question: "How many revision rounds included? (Confirm a number.)" },
  { field: "raw_vs_edited", question: "Raw footage, lightly edited, or fully edited? Are project files requested?" },
  { field: "specs", question: "Aspect ratio (9:16 / 1:1 / 4:5), resolution, captions on/off, music?" },
  { field: "hooks_angles", question: "Do they want multiple hook variations for testing, or one video?" },
  { field: "talking_points", question: "Must-say claims, must-avoid claims, disclosure requirements (#ad)?" },
  { field: "timeline", question: "Shoot-by and delivery-by dates? Does payment key off delivery?" },
  { field: "brand_assets", question: "Product provided? Brand guidelines, logo, key art, hashtags?" }
];

const BRIEF_RED_FLAGS = [
  { flag: "unlimited_revisions", patterns: ["unlimited revisions", "until we're happy", "as many rounds", "revise until"], meaning: "Unlimited revisions is an open-ended time sink. Cap at 2 rounds in writing before you shoot." },
  { flag: "perpetual_usage", patterns: ["in perpetuity", "forever", "all channels indefinitely", "unlimited usage"], meaning: "Perpetual usage is the most mispriced term in UGC. Time-box it (30/60/90 days). This is a deal-terms issue — see creator-deals-mcp." },
  { flag: "spec_first", patterns: ["free test", "on spec", "sample first", "trial video", "unpaid test"], meaning: "Paid-quality work for free anchors you at zero. Not a production question — decline or counter (creator-deals-mcp)." },
  { flag: "raw_files_grab", patterns: ["project files", "raw files", "source files", "editable files"], meaning: "Raw/project files = they can make infinite derivatives forever. Separate line item, or decline." },
  { flag: "vague_deliverables", patterns: ["some videos", "a few pieces", "content for our channels", "whatever works"], meaning: "Undefined deliverables become disputes. Pin exact counts, formats, and lengths before you agree." },
  { flag: "scope_creep_addon", patterns: ["also include", "while you're at it", "quick extra", "and maybe"], meaning: "Additions after agreement need re-scoping in writing. Every add has a number." }
];

function interpretBrief(text: string) {
  const lower = text.toLowerCase();
  const detected: any = {};
  // deliverable count hints
  const numMatch = text.match(/(\d+)\s*(videos?|reels?|clips?|pieces?|assets?|photos?)/i);
  detected.deliverable_hint = numMatch ? `${numMatch[1]} ${numMatch[2]}` : "NOT SPECIFIED — ask for exact count";
  const aspect = (text.match(/(9:16|1:1|4:5|16:9)/g) || []);
  detected.aspect_ratio = aspect.length ? [...new Set(aspect)] : "NOT SPECIFIED — ask (usually 9:16 for TikTok/Reels)";
  detected.usage = /paid|whitelist|amplif|meta ads|tiktok ads|boost/i.test(lower) ? "PAID usage mentioned — confirm channels + duration, this affects the deal" : "No paid usage mentioned — confirm organic-only vs paid";
  detected.disclosure = /#ad|sponsored|paid partnership|disclosure/i.test(lower) ? "Disclosure mentioned — good" : "Disclosure NOT mentioned — you must still disclose (#ad) per FTC/ASA";
  const flags = BRIEF_RED_FLAGS.filter(rf => rf.patterns.some(p => lower.includes(p)));
  const missing = BRIEF_CHECKLIST.filter(c => {
    // crude: flag as missing if the field keyword isn't clearly present
    const kw = c.field.split("_")[0];
    return !lower.includes(kw) && !(c.field === "deliverables" && numMatch);
  }).map(c => c.question);
  return {
    detected,
    red_flags: flags.map(f => ({ flag: f.flag, meaning: f.meaning })),
    questions_to_ask_before_agreeing: missing.slice(0, 8),
    next_step: "Reply to the brand confirming the specifics above IN WRITING before you shoot. Undefined = future dispute."
  };
}

// =====================================================
// SHOT LIST BUILDER
// =====================================================
function buildShotList(format: string) {
  const f = UGC_FORMATS[format];
  if (!f) return null;
  return {
    format,
    beats: f.structure,
    shot_list_template: f.structure.map((beat: string, i: number) => ({
      shot: i + 1,
      beat,
      capture: "1-2 takes, vary framing (close + wide) so the editor has options",
      duration: i === 0 ? "0-3s — this is the hook, shoot it 3 ways" : "3-8s"
    })),
    coverage_rule: "Always shoot: the hook 3 ways, one clean product close-up, one 'in use' wide, and a reaction shot. Extra coverage saves a reshoot.",
    watch_out: f.watch_out
  };
}

// =====================================================
// MCP SERVER
// =====================================================
const server = new Server({ name: "ugc-brief-mcp", version: "1.0.1" }, { capabilities: { tools: {} } });

server.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: [
    {
      name: "interpret_brief",
      description: "Paste a brand's UGC brief. Returns detected deliverables/specs/usage/disclosure, red flags (unlimited revisions, perpetual usage, spec work, raw-file grabs), and the exact questions to confirm in writing before agreeing.",
      inputSchema: { type: "object", properties: { brief: { type: "string", description: "The full brand brief text" } }, required: ["brief"] }
    },
    {
      name: "get_brief_checklist",
      description: "The 10-point checklist every UGC brief must answer before you shoot: deliverables, usage, exclusivity, revisions, raw-vs-edited, specs, hooks, talking points, timeline, brand assets.",
      inputSchema: { type: "object", properties: {} }
    },
    {
      name: "get_ugc_formats",
      description: "The core UGC ad formats with structure and when to use each: testimonial, problem_solution, unboxing, demo_tutorial, get_ready_with_me, comparison, hook_test_pack. Omit format for all.",
      inputSchema: { type: "object", properties: { format: { type: "string", enum: Object.keys(UGC_FORMATS) } } }
    },
    {
      name: "build_shot_list",
      description: "Given a UGC format, returns a beat-by-beat shot list template with coverage rules (shoot the hook 3 ways, get product close-up + in-use wide + reaction). Formats: testimonial, problem_solution, unboxing, demo_tutorial, get_ready_with_me, comparison, hook_test_pack.",
      inputSchema: { type: "object", properties: { format: { type: "string", enum: Object.keys(UGC_FORMATS) } }, required: ["format"] }
    },
    {
      name: "scope_deliverables",
      description: "Turn a vague ask into a defined deliverable list. Returns the exact fields to lock (count, format, length, aspect, revisions, raw-vs-edited, usage window) so nothing is left open to interpretation.",
      inputSchema: { type: "object", properties: {} }
    },
    {
      name: "check_brief_red_flags",
      description: "Scan a brief or message for production/scope red flags: unlimited revisions, perpetual usage, spec-first requests, raw-file grabs, vague deliverables, post-agreement scope creep. Returns flags + what to do.",
      inputSchema: { type: "object", properties: { text: { type: "string" } }, required: ["text"] }
    },
    {
      name: "get_full_pack",
      description: "The complete UGC-brief library in one payload: formats, brief checklist, red flags. For full agent context.",
      inputSchema: { type: "object", properties: {} }
    }
  ]
}));

server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const { name, arguments: args } = request.params;
  const a = args as any;
  const wrap = (obj: any) => ({ content: [{ type: "text" as const, text: JSON.stringify({ ...obj, _meta: MCP_META }, null, 2) }] });

  if (name === "interpret_brief") {
    if (!a.brief) return wrap({ error: "Provide the brief text as 'brief'." });
    return wrap(interpretBrief(a.brief));
  }
  if (name === "get_brief_checklist") return wrap({ rule: "Every unanswered item is a future dispute. Confirm all 10 in writing before shooting.", checklist: BRIEF_CHECKLIST });
  if (name === "get_ugc_formats") {
    if (a.format) { const f = UGC_FORMATS[a.format]; return f ? wrap({ format: a.format, ...f }) : wrap({ error: "Unknown format. See enum." }); }
    return wrap({ formats: UGC_FORMATS });
  }
  if (name === "build_shot_list") {
    const s = buildShotList(a.format);
    return s ? wrap(s) : wrap({ error: "Unknown format. See enum." });
  }
  if (name === "scope_deliverables") {
    return wrap({
      rule: "Lock every field below in writing before you agree. 'We'll figure it out' is where deals go wrong.",
      fields_to_lock: BRIEF_CHECKLIST,
      confirm_message_shape: "Confirming so we're aligned: [N] x [format], [length] each, [aspect], [X] revision rounds, [raw/edited], usage [organic/paid] for [duration]. Delivery by [date]. Sound right?"
    });
  }
  if (name === "check_brief_red_flags") {
    if (!a.text) return wrap({ error: "Provide the text as 'text'." });
    const lower = a.text.toLowerCase();
    const flags = BRIEF_RED_FLAGS.filter(rf => rf.patterns.some(p => lower.includes(p)));
    return wrap({ red_flags_found: flags.map(f => ({ flag: f.flag, meaning: f.meaning })), verdict: flags.length === 0 ? "CLEAN — still confirm deliverables in writing." : flags.length >= 2 ? "MULTIPLE flags — re-scope in writing before agreeing." : "One flag — address it before you shoot." });
  }
  if (name === "get_full_pack") return wrap({ pack: "UGC Brief MCP — Complete Library v1.0", author: "Elisabeth Hitz", modules: { ugc_formats: UGC_FORMATS, brief_checklist: BRIEF_CHECKLIST, red_flags: BRIEF_RED_FLAGS.map(r => ({ flag: r.flag, meaning: r.meaning })) } });
  return wrap({ error: "Unknown tool" });
});

const transport = new StdioServerTransport();
await server.connect(transport);
