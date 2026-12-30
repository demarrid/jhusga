<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Archive evidence and request scope

- Use verified local originals or open the archive's public document links
  directly, including public Google Docs and Drive links. No Google Drive
  connector or sign-in is needed to check these public sources.
- Do not publish anything read from Drive revision history (it needs editor
  access to the SGA's files). Minutes are credited to the public file owner.
  Bill and resolution credits come from archived introducer/author/sponsor lines
  or collective signatures; do not request their revision histories or spend AI
  generation calls on their credit labels.

## Compliance

- Never use the SGA seal, JHU marks (shield, split H, blue jay, academic seal)
  or the JHU/SGA name as the site's own logo or brand. The seal appears only
  where an archived document itself carries it (public/archive/sga-seal.png).
- The site's own words (titles, descriptions, headings, page text, emails,
  crawler user agents) do not name the University: no "Johns Hopkins",
  "Hopkins" or "JHU". JHU's name policy requires prior approval for that, and
  none has been granted. Say "the Student Government Association" or "a
  university email address" instead. The exceptions are the disclaimers that
  say the site is not run or endorsed by the University, and archived records
  and quotations, which keep their own wording. The site's domain is
  sgaarchives.org.
- Keep the "independent student publication" disclaimer in the footer and
  label AI-written text with app/(components)/AiNotice.tsx.
- Read SharePoint/OneDrive links anonymously only; never add JHU-tenant
  credentials to resolve organisation-only shares.
- When a feature starts storing or sending something new, update
  app/privacy/page.tsx.
- Prefer archived Bill Voting Records for explicit Senate passage status, with
  Senate minutes as the fallback when the register is blank or inconclusive.
  Committee recommendations and referral votes do not establish adoption.
  Preserve conflicting results as inconclusive rather than choosing one silently.

- Do not add people solely from printed Signatures of Enactment or Ceremony
  blocks. These are distinct from collective author/sponsor signatures.

## Committing

- Leave committing and pushing to the user unless they explicitly request
  otherwise.
- When asked to commit or push, use the `demarrid` GitHub account. Verify the
  commit identity and push credentials belong to that account; do not silently
  use another account or rewrite existing commits without being asked.

## Asking for input

- Give the user at least two minutes to fill in an input field before proceeding
  with an optional assumption or ending the turn. Continue independent work while
  waiting; use waits of at most 60 seconds each. If an answer is required, keep it
  pending until the user responds. Elapsed time is never an answer or approval.
- When asking the user for input, play one Windows notification chime via
  PowerShell: `[System.Media.SystemSounds]::Question.Play()`. Do not repeat the
  chime while they are typing. If playback is unavailable, say so rather than
  claiming the user heard it.
