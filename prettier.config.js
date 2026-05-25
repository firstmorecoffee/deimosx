/**
 * @see https://prettier.io/docs/configuration
 * @type {import("prettier").Config}
 *
 * deimosx is bash + markdown + JSON (no TS/JS), so prettier here formats
 * markdown and JSON only. Markdown wraps at 120 — comfortably under the 200
 * ceiling markdownlint enforces (.markdownlint.json), so the two don't fight:
 * prettier owns wrapping and table alignment, markdownlint owns structure.
 *
 * Scope (which files) is set in .prettierignore — it excludes the vendored
 * trees (plugin/skills, plugin/agents, plugin/openspec) and runtime/tooling
 * dirs, mirroring .markdownlintignore.
 */
export default {
  semi: true,
  printWidth: 100,
  singleQuote: false,
  trailingComma: "all",
  tabWidth: 2,
  useTabs: false,
  overrides: [
    {
      files: "*.md",
      options: {
        printWidth: 120,
        proseWrap: "always",
      },
    },
    {
      // Skill/agent frontmatter carries single-line `description:` fields that
      // must not be wrapped. The vendored ones are already ignored, but guard
      // any authored SKILL.md / agent file that lives in a linted path.
      files: ["**/SKILL.md", "**/agents/*.md"],
      options: {
        proseWrap: "preserve",
      },
    },
  ],
};
