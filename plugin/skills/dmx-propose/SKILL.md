---
name: dmx-propose
description: Propose a new change with all artifacts generated in one step. Use when the user wants to quickly describe what they want to build and get a complete proposal with design, specs, and tasks ready for implementation.
argument-hint: "[change-name or description]"
metadata:
  author: openspec
  version: "1.0"
  generatedBy: "1.3.1"
---

Propose a new change - create the change and generate all artifacts in one step.

I'll create a change with artifacts:
- proposal.md (what & why)
- design.md (how)
- tasks.md (implementation steps)

When ready to implement, run /deimosx:apply

**Where things live (deimosx plugin model):** this skill ships in the deimosx plugin; artifacts are created in the plugin tree at `${CLAUDE_PLUGIN_ROOT}/openspec/changes/<name>/`, but they describe work on the deimos code. Claude is launched from inside the **deimos checkout**, so the deimos source IS the current working tree — when grounding a proposal, design, or specs in reality, read it with ordinary relative paths. Write tasks so the implementer knows code edits land in the current deimos tree while artifacts/specs stay under `${CLAUDE_PLUGIN_ROOT}/openspec/`.

**Spec-authoring conventions:** when writing or revising capability specs (`spec.md` artifacts), follow the house conventions in `${CLAUDE_SKILL_DIR}/references/openspec-conventions.md` — intent over implementation, every MUST/SHALL traceable to a maintainer source, scenarios that add detail rather than restate, scope-limits folded into prose, and forward-looking work deferred to `openspec/BACKLOG.md`. Read it before authoring spec artifacts.

---

**Input**: The user's request should include a change name (kebab-case) OR a description of what they want to build.

**Steps**

1. **If no clear input provided, ask what they want to build**

   Use the **AskUserQuestion tool** (open-ended, no preset options) to ask:
   > "What change do you want to work on? Describe what you want to build or fix."

   From their description, derive a kebab-case name (e.g., "add user authentication" → `add-user-auth`).

   **IMPORTANT**: Do NOT proceed without understanding what the user wants to build.

2. **Create the change directory**
   ```bash
   dmx-openspec new change "<name>"
   ```
   This creates a scaffolded change at `${CLAUDE_PLUGIN_ROOT}/openspec/changes/<name>/` with `.openspec.yaml`.

3. **Get the artifact build order**
   ```bash
   dmx-openspec status --change "<name>" --json
   ```
   Parse the JSON to get:
   - `applyRequires`: array of artifact IDs needed before implementation (e.g., `["tasks"]`)
   - `artifacts`: list of all artifacts with their status and dependencies

4. **Create artifacts in sequence until apply-ready**

   Use the **TodoWrite tool** to track progress through the artifacts.

   Loop through artifacts in dependency order (artifacts with no pending dependencies first):

   a. **For each artifact that is `ready` (dependencies satisfied)**:
      - Get instructions:
        ```bash
        dmx-openspec instructions <artifact-id> --change "<name>" --json
        ```
      - The instructions JSON includes:
        - `context`: Project background (constraints for you - do NOT include in output)
        - `rules`: Artifact-specific rules (constraints for you - do NOT include in output)
        - `template`: The structure to use for your output file
        - `instruction`: Schema-specific guidance for this artifact type
        - `outputPath`: Where to write the artifact
        - `dependencies`: Completed artifacts to read for context
      - Read any completed dependency files for context
      - Create the artifact file using `template` as the structure
      - Apply `context` and `rules` as constraints - but do NOT copy them into the file
      - Show brief progress: "Created <artifact-id>"

   b. **Continue until all `applyRequires` artifacts are complete**
      - After creating each artifact, re-run `dmx-openspec status --change "<name>" --json`
      - Check if every artifact ID in `applyRequires` has `status: "done"` in the artifacts array
      - Stop when all `applyRequires` artifacts are done

   c. **If an artifact requires user input** (unclear context):
      - Use **AskUserQuestion tool** to clarify
      - Then continue with creation

5. **Show final status**
   ```bash
   dmx-openspec status --change "<name>"
   ```

**Output**

After completing all artifacts, summarize:
- Change name and location
- List of artifacts created with brief descriptions
- What's ready: "All artifacts created! Ready for implementation."
- Prompt: "Run `/deimosx:apply` or ask me to implement to start working on the tasks."

**Artifact Creation Guidelines**

- Follow the `instruction` field from `dmx-openspec instructions` for each artifact type
- The schema defines what each artifact should contain - follow it
- Read dependency artifacts for context before creating new ones
- Use `template` as the structure for your output file - fill in its sections
- **IMPORTANT**: `context` and `rules` are constraints for YOU, not content for the file
  - Do NOT copy `<context>`, `<rules>`, `<project_context>` blocks into the artifact
  - These guide what you write, but should never appear in the output
- **Size task sections as independently-implementable units.** When writing `tasks.md`, author each top-level numbered section so it reads as one coherent, focused piece of work that could be implemented on its own. Prefer splitting a section into two when its subtasks span clearly unrelated files or concerns, rather than packing everything into one sprawling section. Cohesive, right-sized sections make a plan easier to follow and to implement piece by piece.

**Guardrails**
- Create ALL artifacts needed for implementation (as defined by schema's `apply.requires`)
- Always read dependency artifacts before creating a new one
- If context is critically unclear, ask the user - but prefer making reasonable decisions to keep momentum
- If a change with that name already exists, ask if user wants to continue it or create a new one
- Verify each artifact file exists after writing before proceeding to next
- Ground artifacts in the deimos source (the current working tree), not the deimosx plugin tree
- Use the `dmx-openspec` command (the plugin's bundled wrapper, on the Bash tool PATH), not bare `openspec`; the wrapper resolves the CLI and project dir from its own location, so it works from any cwd
