#!/usr/bin/env node
// Claude desktop extension entry point: runs the tools over stdio on the user's computer.
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { buildMcp } from './mcp.js';

const server = buildMcp({ localFiles: true });
await server.connect(new StdioServerTransport());
