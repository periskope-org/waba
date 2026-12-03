/** Turns processed MDX into plain Markdown for /<page>.md, llms-full.txt and agents. */

function attributes(value: string) {
  return Object.fromEntries([...value.matchAll(/([\w-]+)=(?:"([^"]*)"|'([^']*)'|\{(\d+)\})/g)].map((m) => [m[1], m[2] ?? m[3] ?? m[4] ?? '']));
}

function replaceComponent(markdown: string, component: string, render: (props: Record<string, string>) => string) {
  return markdown.replace(new RegExp(`<${component}\\b([^>]*?)\\/?>`, 'g'), (_, raw: string) => render(attributes(raw)));
}

function dedent(value: string) {
  const lines = value.split('\n');
  const amount = Math.min(...lines.filter((line) => line.trim()).map((line) => line.match(/^ */)?.[0].length ?? 0));
  return lines.map((line) => line.slice(amount)).join('\n');
}

export function normalizeLLMMarkdown(markdown: string) {
  const fenced: string[] = [];
  let md = markdown.replace(/^[ \t]*```[\s\S]*?^[ \t]*```[^\n]*$/gm, (block) => `%%FENCED${fenced.push(dedent(block)) - 1}%%`);

  md = md
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, '')
    .replace(/&#x2A;/gi, '*')
    .replace(/&#x22;/gi, '"')
    .replace(/&#x26;/gi, '&')
    .replace(/&apos;/gi, "'")
    .replace(/&quot;/gi, '"')
    .replace(/&amp;/gi, '&')
    // Heading ids that fumadocs appends: "## message_send [#message_send]".
    .replace(/[ \t]+\[#[\w-]+\]$/gm, '');

  md = replaceComponent(md, 'DocStep', (p) => `\n### ${p.number ? `${p.number}. ` : ''}${p.title ?? 'Step'}\n`);
  md = replaceComponent(md, 'DocCard', (p) => `\n- [${p.title ?? 'Guide'}](${p.href ?? '/'}): `);
  md = replaceComponent(md, 'FaqItem', (p) => `\n### ${p.question ?? 'Question'}\n`);
  md = replaceComponent(md, 'Tab', (p) => `\n### ${p.value ?? 'Option'}\n`);
  md = replaceComponent(md, 'CopyPrompt', (p) => `\n**${p.label ?? 'Try this'}:**\n\n\`\`\`\n${p.text ?? ''}\n\`\`\`\n`);
  md = replaceComponent(md, 'DocNotice', (p) => {
    const type = p.type ?? 'note';
    const label = `${type[0]?.toUpperCase() ?? ''}${type.slice(1)}`;
    return p.title ? `\n**${label}: ${p.title}**\n` : `\n**${label}:**\n`;
  });

  md = md
    .replace(/<DocCheck>\s*/g, '\n**Done when:** ')
    .replace(/<\/?[A-Z][A-Za-z0-9]*\b[^>]*>/g, '\n')
    .replace(/\\([{}<>])/g, '$1')
    .replace(/^ {4,}(?=\S)/gm, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  return md.replace(/%%FENCED(\d+)%%/g, (_, i: string) => fenced[Number(i)] ?? '');
}
