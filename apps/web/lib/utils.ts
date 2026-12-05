import { createCn } from "cn/config";

/**
 * Class merging that knows the design system's type scale (text-title-1, text-ui, text-small, …), so a size
 * next to a colour (text-ui text-ink) keeps both instead of being read as two colours.
 */
export const cn = createCn({
  extend: {
    classGroups: {
      "font-size": [{ text: ["display", "title-1", "title-2", "title-3", "title-4", "lead", "body", "ui", "small", "caption", "eyebrow", "code", "xs13"] }],
      shadow: [{ shadow: ["float", "card", "floating"] }],
      rounded: [{ rounded: ["tag", "control", "card", "panel"] }],
    },
  },
});
