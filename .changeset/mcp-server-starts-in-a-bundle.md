---
'@insiderfinance/totalfinance': patch
'@insiderfinance/totalfinance-mcp': patch
---

**The MCP server starts when it is bundled into one file.** `@insiderfinance/totalfinance-mcp` read its
version from its own `package.json` while it loaded. In a runtime where that file does not exist, such
as a serverless or edge bundle, the import failed. The version now comes from a generated constant. The
version that clients see is the same.
