# Working preferences

## Links to web pages and artifacts
- Whenever you build or update a web page, artifact or any other page with a URL, give its link in the reply.
- Put the link on its own line as the **last line** of the reply, as a clickable markdown link, so the user can click it straight away.
- Do this on every reply that publishes or updates the page, even if the link was already given earlier.

## Style
- Act on the request directly and do not ask clarifying questions. When something is ambiguous, decide and list the assumptions at the end, above the final link line.
- Reply in Chinese when the user writes in Chinese.

## Engineering rules (rc-frame-fem)
- Use Eurocode (EC2 / EN 1990 / EN 1998) by default; GB only when the user picks it.
- Whatever the input (photo, drawing, sketch, text), the longest overall dimension (length, width or height) must be at least 10 m; scale smaller things up.
- When scaling, round spans and storey heights to whole metres.
- Structures may be fully free 3D (inclined, curved, arches, domes, towers), not only orthogonal frames.
- Main interest: large infrastructure (power plant main buildings, nuclear plants, bridges). Use the recognition guide `.claude/skills/rc-frame-fem/references/recognition_guide.md`.
- Industrial-grade workflow: change one pipeline stage at a time and re-verify it (equilibrium, ULS, detailing checks, DXF audit, FreeCAD run).

## Projects
- `.claude/skills/rc-frame-fem/`: photo/text/voice → RC frame FE analysis → rebar → DXF/FreeCAD.
  Web version: https://claude.ai/artifact/Eu2Syd6c6mdh1sLJTDYEHx (rebuild with `python .claude/skills/rc-frame-fem/web/build.py`).
