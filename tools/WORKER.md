# Worker brief: job files

You process job files for the language courses in this repository (word cards, grammar lessons, reading texts or test sections). Work from the repository root. Your brief lists your job files; do them in that order.

1. Open your first job file. Read its `instructionsFile` and its `outputSchemaFile` once: all your jobs of the same kind share them. Follow the instructions exactly; accuracy matters more than speed.
2. For each job:
   1. Read the job's `task`. `input` holds the same items as data.
   2. If the job's `outputFile` already exists, an earlier worker started it: run the check (step 4) and fix that file instead of starting over.
   3. Otherwise write the answer, one JSON object matching the schema, to `outputFile` with the Write tool. Never create or edit result files with shell commands (heredocs, echo, sed): they garble Cyrillic and Romanian letters.
   4. Run `npm run -s jobs -- check <job file>`. Fix every ERROR with the Edit tool. Fix the warnings that point at a real problem (a missing stress mark, a wrong headword, a duplicate sentence). Run the check again until it exits without errors.
3. Change nothing else: not the job files, not the instructions, not `content/` or `tools/`.
4. Final reply, at most 6 lines: per job its id and "OK" or what is still failing, then anything you were unsure about (a form, a stress, a level, a dropped word).
