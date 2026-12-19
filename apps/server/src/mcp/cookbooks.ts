/**
 * Cookbooks: how to do common WhatsApp jobs well, written for agents. Served as MCP resources
 * (waba://cookbook/<name>), as MCP prompts (cookbook_<name>), and on the site (/cookbook/<name>).
 * Keep them practical: steps with tool names, numbers to watch, and what to tell the human.
 */
export interface Cookbook {
  name: string;
  title: string;
  /** Short name for the docs sidebar. */
  label: string;
  /** What it's about, shown as a tag on the cookbook index. */
  topic: string;
  summary: string;
  /** What a prompt built from this cookbook asks the agent to do. */
  task: string;
  body: string;
}

const campaigns: Cookbook = {
  name: "campaigns",
  title: "Run a broadcast that doesn't hurt the number",
  label: "Broadcasts",
  topic: "Marketing",
  summary: "Pick the audience, choose or write the template, test on a small batch, then let the server ramp up. What to watch and when to stop.",
  task: "Help me send a WhatsApp broadcast",
  body: `# Run a broadcast that doesn't hurt the number

A broadcast sends one approved template to many people. waba.cloud does the sending (test batch, pacing, automatic pause); you decide who gets what, and you keep the human informed.

## 1. Agree the goal and the audience

Ask the human, in one or two questions:
- What is this for (an offer, an announcement, a reminder, an update)? That decides the template category: anything promotional is MARKETING.
- Who should get it, and why would *they* want it? Good audiences are narrow and recent: bought in the last 90 days, asked about this product, opted in this month. "Everyone we have" is the audience that gets numbers blocked.

Then build the list from their system (CRM, store, spreadsheet). For each person you need an international number and their template variables (first name, order number, …).

## 2. Check consent and the do-not-contact list

- MARKETING needs a recorded opt-in per person. If they collected consent elsewhere (checkout checkbox, signup form), import it with \`contact_import_opt_ins\`, including the source and date. Never invent consent.
- People on the do-not-contact list are skipped automatically. Don't try to work around it.

## 3. Pick or write the template

- \`template_list\` for approved templates. If none fits, follow the **templates** cookbook and wait for approval (minutes to 24 hours).
- Fill variables per person; generic messages ("Dear customer") read worse and get reported more.
- Check \`marketing_messages_status\`. If the WABA isn't on the Marketing Messages API, suggest onboarding (\`marketing_messages_onboard\`): Meta optimises delivery there and reports clicks, and it retires marketing on Cloud API from 2027-04-13 for new workspaces and 2027-10-13 for everyone. Sends route there automatically once onboarded.

## 4. Draft, preflight, get a yes

1. \`broadcast_create\` with a clear \`name\`, the template, and up to 5,000 recipients. Add more with \`broadcast_add_recipients\`.
2. Read \`preflight\`: how many will be sent, how many skipped and why, how many days it takes at the daily limit.
3. Show the human: the message as recipients will see it, the audience and count, who's skipped, the timing, and that Meta bills them per delivered marketing message. Ask for a clear yes.
4. For a first send to a new audience, set \`approve_after_test: true\` so it stops after the test batch.

## 5. Start and watch

\`broadcast_start\` (or with \`scheduled_at\`, in the audience's daytime). The server:
- sends a test batch (5%, 20 to 100 people) and watches it for 15 minutes;
- then ramps from 10 a minute, doubling every 10 minutes, within the account's limits;
- pauses itself if failures pass 15% or opt-outs pass 3% (you can tighten \`rules\`).

Check \`broadcast_get\` after the test batch and report back in plain words: delivered, read, replied, opted out. Listen for \`broadcast.paused\` and \`quality.warning\` events.

**Healthy numbers for marketing:** delivery above 90%, reads above 40%, opt-outs well under 1%. Utility messages read higher.

## 6. If it pauses itself

Tell the human the reason from \`pause_reason\` and what it means. Don't resume without a yes. Usual fixes:
- Failures (131026): bad or old numbers. Remove them; check where the list came from.
- Meta holding back marketing (131049): people get too many marketing messages. Wait a day, retry later, target more engaged people.
- Meta withholding marketing over template quality or max price (131066, from March 2027): rewrite the template or use another; don't resend it unchanged.
- Opt-outs: the message or audience is off. Stop, narrow the audience, rewrite.

\`broadcast_resume\` restarts at half the previous rate.

## 7. Afterwards

Summarise results with \`broadcast_get\` and \`quality_report\`. Handle replies (see **replies**). People who replied STOP are already on the do-not-contact list.

## Don'ts

- Don't loop \`message_send\` for bulk sends. Use broadcasts.
- Don't send marketing to people who haven't opted in, or more often than they'd expect (weekly at most for most businesses).
- Don't resend to people who didn't read the last one the same day.
`,
};

const templates: Cookbook = {
  name: "templates",
  title: "Write templates that get approved and get read",
  label: "Templates",
  topic: "Templates",
  summary: "Choosing the category, variables and samples, buttons, and the rejections that trip most people up.",
  task: "Help me write a WhatsApp message template",
  body: `# Write templates that get approved and get read

Templates are needed for any message the business starts outside a customer's 24-hour window. Meta reviews each one.

## Choose the category honestly

- **UTILITY:** about something the person already started: an order, a booking, an account, a payment. No promotion inside it at all. "Your order shipped. Track it here."
- **MARKETING:** anything promotional, or anything not tied to a specific transaction: offers, launches, newsletters, "we miss you".
- **AUTHENTICATION:** one-time codes only, with Meta's fixed wording.

If a utility template contains promotion, Meta changes it to MARKETING (\`template.category_updated\`), which changes the price and requires opt-in. Pick the honest one up front.

## Structure

- **Header** (optional): short text, or an image, video or document. A relevant image lifts reads for marketing.
- **Body:** up to 1,024 characters, but aim for 2 to 4 short lines. Put the point in the first line; that's what shows in the notification.
- **Footer** (optional): small grey text, e.g. "Reply STOP to unsubscribe" for marketing.
- **Buttons** (optional): quick replies ("Yes, book it", "Not now"), a URL, or a phone number. Button text is short (around 20 characters).

## Variables

- Use \`{{1}}\`, \`{{2}}\` (or named variables) for what changes per person: name, order number, date.
- Every variable needs a realistic example (\`template_validate\` tells you which).
- Don't start or end the body with a variable, don't put two next to each other, and don't use so many that the message is mostly variables. These are the most common rejections.

## Process

1. Draft with the human. Show them exactly what customers will see, with example values filled in.
2. \`template_validate\`, fix everything it reports.
3. \`template_create\` after the human approves. Meta allows 100 creations an hour per account; waba.cloud has its own daily cap.
4. Wait for \`template.status_updated\`. If REJECTED, read the reason, fix and resubmit under a new name (you can't edit a rejected template into approval).

## Good examples

Utility, order update:
> Hi {{1}}, your order {{2}} is on its way and should arrive by {{3}}. Track it with the button below.

Marketing, specific offer:
> {{1}}, the running shoes you looked at are 20% off until Sunday. Want us to hold a pair in your size?
> [Show me] [Not interested]

## After approval

Templates have a quality score. If recipients block or ignore one, Meta pauses it (first for hours, then longer, then disables it). Watch \`quality_report\` templates and \`template.quality_updated\`. A paused template means: change the audience or rewrite, don't just resend.
`,
};

const formatting: Cookbook = {
  name: "formatting",
  title: "Format WhatsApp messages well",
  label: "Formatting",
  topic: "Messaging",
  summary: "Bold, italics, lists, length, emoji, buttons and media: what works in a chat, what doesn't.",
  task: "Help me write a WhatsApp message that reads well",
  body: `# Format WhatsApp messages well

WhatsApp is a chat, not email. Short, personal and scannable wins.

## Syntax

| Effect | Write |
|---|---|
| Bold | \`*bold*\` |
| Italic | \`_italic_\` |
| Strikethrough | \`~strike~\` |
| Monospace block | three backticks before and after the text |
| Inline code | one backtick before and after the text |
| Bulleted list | \`* item\` or \`- item\` at the start of a line |
| Numbered list | \`1. item\` |
| Quote | \`> text\` at the start of a line |

Markdown headings, tables and links with text (\`[label](url)\`) don't render: they show as raw characters. Paste URLs plainly; WhatsApp makes them tappable (set \`preview_url\` to show a link preview).

## Length and shape

- First line = the point. It's what the notification and chat list show.
- 2 to 4 short lines for most messages. Text messages can be long (up to 4,096 characters) but people don't read walls of text on a phone.
- One idea per message. A second message is better than a long one.
- Line breaks between ideas; bold only the one thing that matters (a date, an amount, an order number).

## Tone

- Write like a helpful person at the business, not a system: "Hi Ana, your table for 4 is confirmed for *Friday 8 pm*."
- Use the person's name and specifics. Avoid "Dear valued customer".
- Emoji: one or two that add meaning (✅ 📦 📅), not decoration in every line.
- Say who you are if they might not know: the business name is shown, but the context may not be.

## Interactive options (inside the 24h window)

- **Reply buttons:** up to 3, short titles (around 20 characters). Best for yes/no and simple choices.
- **Lists:** up to 10 options behind a button. Good for picking a time slot or a product.
- Buttons get more replies than "reply 1, 2 or 3".

## Media

- Images and documents with a short caption beat a long text: a receipt as a PDF, a product photo.
- Upload with \`media_upload\` and send the \`media_id\`, or pass a public \`link\`.

## Checklist before sending

- Would you read it if it arrived from a business at that time of day?
- Is the first line enough on its own?
- Is every variable filled with a real value (no "{{1}}", no "null")?
`,
};

const numberHealth: Cookbook = {
  name: "number-health",
  title: "Keep a number healthy, and recover a flagged one",
  label: "Number health",
  topic: "Quality",
  summary: "What Meta's quality rating and messaging limits mean, the signals to watch, and a recovery plan when quality drops.",
  task: "Check my WhatsApp number's health and tell me what to do",
  body: `# Keep a number healthy, and recover a flagged one

## How Meta judges a number

- **Quality rating** (green, yellow, red): based on how recipients reacted over roughly the last week, mainly blocks and spam reports, weighted towards recent messages.
- **Messaging limit:** how many people the business can start conversations with per 24 hours. It rises automatically when the business sends to more people with good quality; business verification raises the starting point.
- **Template quality:** each template is scored too, and low-quality templates get paused.

Replies to people who wrote first never count against the limit and rarely hurt quality. Business-initiated marketing is where the risk is.

## What to watch

\`quality_report\` gives you all of this, and \`quality.warning\` events arrive when something slips:
- Opt-outs above 1% of people messaged.
- Undeliverable numbers (error 131026) above 10%: a stale or bought list.
- Meta holding back marketing (131049): people are getting too many marketing messages, or Meta expects them to ignore yours.
- Meta withholding marketing over template quality or max price (131066, from March 2027).
- Reads under 25% for marketing.
- A rating of yellow, or any template with a medium or low score.

waba.cloud also restricts marketing on its own for 24 hours when failures or opt-outs are clearly too high, to stop the damage before Meta does.

## Prevent

- Send marketing only to people who opted in, recently, and who'd expect it.
- Keep frequency low. Space marketing at least several days apart per person.
- Prefer smaller, relevant audiences over big blasts.
- Use broadcasts (test batch, ramp, automatic pause) rather than sending all at once.
- Make it easy to stop: STOP works automatically; say so in marketing footers.

## Recover from yellow or red

1. **Stop marketing** from that number now (\`broadcast_pause\` on anything running). Keep replying to customers and sending expected utility messages.
2. **Find the cause** with \`quality_report\`: which template, which audience, when. Look at opt-outs and failures by template.
3. **Fix it:** remove cold or old contacts, rewrite the template to be more relevant, cut frequency.
4. **Wait about 7 days** of clean sending. The rating is a rolling window; it recovers on its own as old blocks age out.
5. **Restart small:** a broadcast to the most engaged people with \`approve_after_test: true\`, and watch the test batch.

Tell the human plainly what happened, what you changed and when it's safe to send marketing again. Don't promise a date; Meta decides.

## If the number is restricted or banned

Meta notifies through \`whatsapp_account.updated\` / \`whatsapp_account.alert\`. The human can request a review in WhatsApp Manager. Don't create a new number to get around it: that usually ends with the business account restricted.
`,
};

const replies: Cookbook = {
  name: "replies",
  title: "Handle replies and the 24-hour window",
  label: "Replies and the 24-hour window",
  topic: "Support",
  summary: "Reading inbound messages, replying in time, STOP and START, handing over to a person, and when you need a template.",
  task: "Help me handle my WhatsApp replies",
  body: `# Handle replies and the 24-hour window

## Get the messages

- \`events_poll\` with the stored cursor, or a webhook (\`webhook_create\`). Each \`message.received\` has the sender, the content, and \`reply_window_expires_at\`.
- \`message_list\` / \`contact_get\` give history and whether the window is open.

## The window

- When a customer writes, you can send anything (text, media, buttons) for **24 hours** after their last message. Service replies in that window are free.
- After that, only approved templates. If you're about to lose the window on an open issue, answer now or ask a question that invites a reply.
- Click-to-WhatsApp ads open a longer free window (72 hours) for the ad's conversation.

## Reply well

- Acknowledge quickly. \`message_mark_read\` with \`show_typing\` shows blue ticks and a typing indicator while you prepare an answer.
- Reply in-thread (\`reply_to\`) when answering a specific message.
- Keep the **formatting** cookbook in mind: short, specific, one idea per message.
- If you can't solve it, say so and hand over to a person the business names. Tell the customer when they'll hear back.

## STOP, START and complaints

- STOP-style replies (several languages) put the person on the do-not-contact list automatically, for marketing. You get \`contact.opted_out\`. Reply once, briefly, to confirm ("You won't get offers from us any more."). Don't argue or send anything else promotional.
- START lifts their own STOP (\`contact.opted_in\`).
- If someone is angry or says they never signed up, apologise, add them with \`suppression_add\` (\`reason: complaint\`, \`scope: all\`), and tell the human: it's a sign the list or the consent is wrong.
- "Delete my data" requests: confirm with the human, then \`contact_erase\`.

## Coexistence numbers

If the business also uses the WhatsApp Business app on the same number, their own replies from the phone arrive as \`message.echo\`. Check for an echo before answering, so you don't reply twice.

Synced history covers the chats on the phone since the app was last registered there, up to 6 months: if the app was reinstalled or moved to a new phone, older chats aren't included. Photos and voice notes come only for the last 14 days. Meta allows the sync once per connection, within 24 hours.
`,
};

const reengage: Cookbook = {
  name: "re-engagement",
  title: "Win back lapsed customers without getting blocked",
  label: "Win-back campaigns",
  topic: "Marketing",
  summary: "Who to target, what to send, how often, and when to stop trying.",
  task: "Help me re-engage customers who haven't bought in a while",
  body: `# Win back lapsed customers without getting blocked

Lapsed customers are the riskiest audience: they've forgotten you, so they block and report more. Do it carefully.

## Who

- Only people with a marketing opt-in on record.
- Segment by how long ago they last bought or wrote: 30 to 90 days is warm; over 6 months is cold. Start with the warm group.
- Exclude anyone who ignored your last two marketing messages, opted out, or complained.

## What

- A reason that's about them: something they bought before, a new version of it, a personal offer. Not "We miss you!" alone.
- One clear action, with buttons ("Show me", "Not interested"). A "Not interested" button gives unhappy people an exit that isn't the block button.
- Say who you are in the first line if it's been a while.

## How

1. Start a broadcast to the warm group with \`approve_after_test: true\` and a tighter opt-out rule (\`rules.max_opt_out_rate: 0.02\`).
2. Look at the test batch with the human. Reads under 25% or opt-outs over 1%: stop and rethink.
3. Continue, then wait at least a week before any follow-up.
4. One follow-up at most for people who read but didn't act. Nothing more for people who didn't read.
5. Anyone who taps "Not interested": add with \`suppression_add\` (\`scope: marketing\`, \`reason: opted_out\`).

## Stop when

- Opt-outs climb, a \`quality.warning\` arrives, or the number's rating turns yellow. Pause and follow **number-health**.
- Cold contacts (6+ months, never engaged) don't respond. Leave them out rather than risk the number.
`,
};

export const COOKBOOKS: Cookbook[] = [campaigns, templates, formatting, numberHealth, replies, reengage];

export const cookbookIndexMarkdown = (base: (path: string) => string) => `# Cookbook

How to do common WhatsApp jobs well with waba.cloud, written for AI agents (and readable by people).

${COOKBOOKS.map((c) => `- [${c.title}](${base(`/cookbook/${c.name}`)}): ${c.summary} (MCP: \`waba://cookbook/${c.name}\`)`).join("\n")}
`;
