# Connecting Claude to FreeCAD (MCP)

Recommended server: **neka-nat/freecad-mcp**, which has the most complete tool set, including `execute_code`,
`get_view` and `run_fem_analysis`.

## Install

1. Install FreeCAD (1.0 or newer) and [uv](https://docs.astral.sh/uv/) (the MCP server needs Python ≥ 3.12).
2. Install the FreeCAD addon:
   ```bash
   git clone https://github.com/neka-nat/freecad-mcp.git
   # copy addon/FreeCADMCP into FreeCAD's Mod folder; to find the folder, run this in the FreeCAD Python console:
   #   import os; print(os.path.join(FreeCAD.getUserAppDataDir(), "Mod"))
   ```
3. Restart FreeCAD, choose the **FreeCAD MCP** workbench, and click **Start RPC Server**.

## Register with Claude

Claude Code, in the project `.mcp.json` or with `claude mcp add freecad -- uvx freecad-mcp`:
```json
{ "mcpServers": { "freecad": { "command": "uvx", "args": ["freecad-mcp"] } } }
```
Claude Desktop uses the same block in `claude_desktop_config.json`.

## Tools used by this skill

| tool | use |
|---|---|
| `execute_code` | run `scripts/freecad_build.py` (prefix `RC_DESIGN_PATH = r"..."`) in the live GUI |
| `execute_code_headless` | the same in a separate freecadcmd process (no GUI needed) |
| `get_view` | screenshot (`view_name`: Isometric / Front / Top …, `focus_object`) |
| `get_objects`, `edit_object` | inspect and tweak members after creation |
| `reload_document` | reopen an .FCStd written by the headless pipeline |
| `run_fem_analysis` | CalculiX solid FEM on a single member or joint (optional detail check) |

## Alternatives

- `spkane/freecad-addon-robust-mcp-server` (PyPI `freecad-robust-mcp`), aimed at Claude Code
- `theosib/FreeCAD-MCP-Server`, a stdio bridge to TCP port 9876

The skill only needs a tool that can execute Python inside FreeCAD, so any of these works.

## Without MCP

`run_pipeline.py` calls `freecadcmd` headless when it finds it. Otherwise, open FreeCAD,
set `RC_DESIGN_PATH` in the Python console and run `scripts/freecad_build.py` with Macro → Execute.
