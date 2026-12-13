import { describe, expect, test } from "bun:test";

import {
  buildInitializeRequest,
  buildSystemInstructionPrompt,
  buildToolsCallRequest,
  buildToolsListRequest,
  classifyToolRisk,
  formatDeclarationsForAiStudio,
  formatMcpToolResultForAiStudio,
  getOriginPattern,
  mcpCallTool,
  mcpInitialize,
  mcpListTools,
  mcpToolsToGeminiDeclarations,
  normalizeConfig,
  normalizeGeminiDeclarationsPayload,
  parseFunctionCallPayload,
  parseMcpPayload,
  parseSseJsonRpc,
  resolveEndpointUrl,
  resolveGeminiToolsUrl,
  sanitizeGeminiSchema,
  sendMcpRequest,
} from "./lib/mcp-protocol.js";

describe("config & endpoint URL resolution", () => {
  test("resolves local, cloud, and custom endpoints cleanly", () => {
    expect(resolveEndpointUrl({ preset: "local", profile: "coding" })).toBe("http://127.0.0.1:3333/mcp");
    expect(resolveEndpointUrl({ preset: "cloud", profile: "website" })).toBe(
      "https://erzysh.vercel.app/api/mcp?profile=website",
    );
    expect(resolveEndpointUrl({ preset: "cloud", profile: "all" })).toBe(
      "https://erzysh.vercel.app/api/mcp?profile=all",
    );
    expect(resolveEndpointUrl({ preset: "custom", customUrl: "https://mcp.example.com/rpc", profile: "mobile" })).toBe(
      "https://mcp.example.com/rpc?profile=mobile",
    );
    expect(
      resolveEndpointUrl({
        preset: "custom",
        customUrl: "https://mcp.example.com/rpc?profile=coding",
        profile: "mobile",
      }),
    ).toBe("https://mcp.example.com/rpc?profile=coding");
  });

  test("rejects invalid or empty custom URLs", () => {
    expect(() => resolveEndpointUrl({ preset: "custom", customUrl: "" })).toThrow("Custom MCP URL is empty");
    expect(() => resolveEndpointUrl({ preset: "custom", customUrl: "ftp://bad.example/mcp" })).toThrow(
      "Unsupported MCP URL protocol",
    );
  });

  test("derives cloud /api/mcp/gemini-tools URL only for cloud or /api/mcp endpoints", () => {
    expect(resolveGeminiToolsUrl({ preset: "local", profile: "all" })).toBeNull();
    expect(resolveGeminiToolsUrl({ preset: "cloud", profile: "website" })).toBe(
      "https://erzysh.vercel.app/api/mcp/gemini-tools?profile=website",
    );
    expect(
      resolveGeminiToolsUrl({ preset: "custom", customUrl: "http://localhost:3000/api/mcp", profile: "coding" }),
    ).toBe("http://localhost:3000/api/mcp/gemini-tools?profile=coding");
    expect(resolveGeminiToolsUrl({ preset: "custom", customUrl: "https://other.dev/mcp", profile: "all" })).toBeNull();
  });

  test("normalizes invalid config values to safe defaults", () => {
    const normalized = normalizeConfig({ preset: "invalid", profile: "unknown", mode: "yolo" });
    expect(normalized.preset).toBe("local");
    expect(normalized.profile).toBe("all");
    expect(normalized.mode).toBe("manual");
    expect(normalized.autoSubmit).toBe(true);
    expect(getOriginPattern("https://erzysh.vercel.app/api/mcp?profile=all")).toBe("https://erzysh.vercel.app/*");
  });
});

describe("MCP JSON-RPC 2.0 framing & SSE parsing", () => {
  test("builds standard MCP JSON-RPC 2.0 requests", () => {
    const init = buildInitializeRequest(1);
    expect(init.jsonrpc).toBe("2.0");
    expect(init.id).toBe(1);
    expect(init.method).toBe("initialize");
    expect((init.params as Record<string, unknown>).protocolVersion).toBe("2025-11-25");

    const list = buildToolsListRequest(2, "cursor-2");
    expect(list).toEqual({ jsonrpc: "2.0", id: 2, method: "tools/list", params: { cursor: "cursor-2" } });

    const call = buildToolsCallRequest("read_file", { path: "README.md" }, 3);
    expect(call).toEqual({
      jsonrpc: "2.0",
      id: 3,
      method: "tools/call",
      params: { name: "read_file", arguments: { path: "README.md" } },
    });
  });

  test("parses standard JSON responses and batch arrays by matching id", () => {
    const single = parseMcpPayload(
      JSON.stringify({ jsonrpc: "2.0", id: 5, result: { tools: [] } }),
      "application/json",
      5,
    );
    expect(single.id).toBe(5);

    const batch = parseMcpPayload(
      JSON.stringify([
        { jsonrpc: "2.0", id: 1, result: { ok: false } },
        { jsonrpc: "2.0", id: 2, result: { ok: true } },
      ]),
      "application/json",
      2,
    );
    expect(batch.id).toBe(2);
    expect((batch.result as Record<string, unknown>).ok).toBe(true);
  });

  test("parses text/event-stream SSE framed JSON-RPC responses with CRLF, comments, and multi-line data", () => {
    const sseBody = [
      ": heartbeat comment",
      "",
      "event: message",
      'data: {"jsonrpc":"2.0","method":"notifications/progress","params":{"progress":50}}',
      "",
      "event: message",
      'data: {"jsonrpc":"2.0",',
      'data: "id":42,',
      'data: "result":{"content":[{"type":"text","text":"done"}]}}',
      "",
      "data: [DONE]",
      "",
    ].join("\r\n");

    const all = parseSseJsonRpc(sseBody);
    expect(all.length).toBe(2);

    const picked = parseMcpPayload(sseBody, "text/event-stream; charset=utf-8", 42);
    expect(picked.id).toBe(42);
    expect(picked.result).toEqual({ content: [{ type: "text", text: "done" }] });

    // Also auto-detects SSE even when proxy omits content-type header
    const autoDetected = parseMcpPayload(sseBody, "", 42);
    expect(autoDetected.id).toBe(42);
  });

  test("sendMcpRequest, mcpInitialize, mcpListTools (paginated), and mcpCallTool work over JSON & SSE", async () => {
    const seenHeaders: Array<Record<string, string>> = [];
    let callCount = 0;

    const mockFetch = (async (_url: RequestInfo | URL, init?: RequestInit) => {
      callCount += 1;
      const headers = (init?.headers || {}) as Record<string, string>;
      seenHeaders.push(headers);
      const body = JSON.parse(String(init?.body || "{}"));

      if (body.method === "initialize") {
        return new Response(
          JSON.stringify({
            jsonrpc: "2.0",
            id: body.id,
            result: {
              protocolVersion: "2025-11-25",
              serverInfo: { name: "erzysh-ghost-hub", version: "5.2.0" },
              capabilities: { tools: {} },
              instructions: "Use tools wisely.",
            },
          }),
          {
            status: 200,
            headers: { "content-type": "application/json", "mcp-session-id": "sess-xyz" },
          },
        );
      }

      if (body.method === "notifications/initialized") {
        return new Response(null, { status: 202, headers: { "mcp-session-id": "sess-xyz" } });
      }

      if (body.method === "tools/list") {
        const cursor = body.params?.cursor;
        if (!cursor) {
          return new Response(
            JSON.stringify({
              jsonrpc: "2.0",
              id: body.id,
              result: { tools: [{ name: "list_dir", description: "List directory" }], nextCursor: "page-2" },
            }),
            { status: 200, headers: { "content-type": "application/json" } },
          );
        }
        return new Response(
          `event: message\ndata: ${JSON.stringify({
            jsonrpc: "2.0",
            id: body.id,
            result: { tools: [{ name: "read_file", description: "Read file" }] },
          })}\n\n`,
          { status: 200, headers: { "content-type": "text/event-stream" } },
        );
      }

      if (body.method === "tools/call") {
        return new Response(
          JSON.stringify({
            jsonrpc: "2.0",
            id: body.id,
            result: {
              content: [{ type: "text", text: JSON.stringify({ files: ["package.json", "README.md"] }) }],
            },
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }

      return new Response(JSON.stringify({ error: "unauthorized", error_description: "Missing token" }), {
        status: 401,
        statusText: "Unauthorized",
      });
    }) as unknown as typeof fetch;

    const initRes = await mcpInitialize({
      url: "https://erzysh.vercel.app/api/mcp",
      token: "secret-token",
      fetchImpl: mockFetch,
    });
    expect(initRes.sessionId).toBe("sess-xyz");
    expect(initRes.serverInfo).toEqual({ name: "erzysh-ghost-hub", version: "5.2.0" });
    expect(seenHeaders[0].Authorization).toBe("Bearer secret-token");

    const listRes = await mcpListTools({
      url: "https://erzysh.vercel.app/api/mcp",
      token: "secret-token",
      sessionId: initRes.sessionId,
      fetchImpl: mockFetch,
    });
    expect(listRes.tools.map((t) => t.name)).toEqual(["list_dir", "read_file"]);

    const callRes = await mcpCallTool({
      url: "https://erzysh.vercel.app/api/mcp",
      name: "list_dir",
      arguments: { path: "." },
      token: "secret-token",
      sessionId: initRes.sessionId,
      fetchImpl: mockFetch,
    });
    expect(callRes.isError).toBe(false);
    expect(callRes.responseObject).toEqual({ files: ["package.json", "README.md"] });
    expect(callCount).toBe(5);

    await expect(
      sendMcpRequest({
        url: "https://erzysh.vercel.app/api/mcp",
        method: "unknown/method",
        fetchImpl: mockFetch,
      }),
    ).rejects.toThrow("HTTP 401 Unauthorized: Missing token");
  });

  test("formats MCP tool results into valid JSON objects for AI Studio Function response", () => {
    const objRes = formatMcpToolResultForAiStudio({
      content: [{ type: "text", text: '{"count": 3, "items": []}' }],
    });
    expect(objRes.responseObject).toEqual({ count: 3, items: [] });

    const arrRes = formatMcpToolResultForAiStudio({
      content: [{ type: "text", text: '["a", "b"]' }],
    });
    expect(arrRes.responseObject).toEqual({ result: ["a", "b"] });

    const plainTextRes = formatMcpToolResultForAiStudio({
      content: [{ type: "text", text: "Hello from Ghost Agent" }],
    });
    expect(plainTextRes.responseObject).toEqual({ ok: true, output: "Hello from Ghost Agent" });

    const errRes = formatMcpToolResultForAiStudio({
      isError: true,
      content: [{ type: "text", text: "File not found" }],
    });
    expect(errRes.isError).toBe(true);
    expect(errRes.responseObject).toEqual({ ok: false, error: "File not found" });
  });
});

describe("Gemini FunctionDeclaration schema sanitizer", () => {
  test("recursively removes unsupported JSON Schema keywords and preserves supported Gemini fields", () => {
    const dirtySchema = {
      $schema: "https://json-schema.org/draft/2020-12/schema",
      title: "CreateTugasInput",
      type: "object",
      additionalProperties: false,
      default: {},
      examples: [{ judul: "UTS" }],
      properties: {
        judul: {
          type: "string",
          title: "Judul",
          description: "Task title",
          default: "Untitled",
          examples: ["Laporan"],
          minLength: 1,
        },
        tipeItem: {
          type: "string",
          enum: ["Tugas", "Event"],
          const: "Tugas",
          description: "Item type",
        },
        reminderDays: {
          type: "array",
          title: "Offsets",
          default: [3, 1],
          items: {
            type: "integer",
            minimum: 0,
            maximum: 365,
            examples: [7],
          },
        },
        customReminders: {
          type: "array",
          items: {
            type: "object",
            additionalProperties: false,
            title: "ReminderItem",
            properties: {
              date: { type: "string", description: "YYYY-MM-DD", const: "2026-11-30" },
              label: { anyOf: [{ type: "string" }, { type: "null" }], description: "Optional label" },
            },
            required: ["date", "nonExistentKey"],
          },
        },
        nullableTag: {
          type: ["string", "null"],
          description: "Nullable tag",
        },
      },
      required: ["judul", "ghostKey"],
    };

    const clean = sanitizeGeminiSchema(dirtySchema);
    expect(clean.additionalProperties).toBeUndefined();
    expect(clean.$schema).toBeUndefined();
    expect(clean.title).toBeUndefined();
    expect(clean.default).toBeUndefined();
    expect(clean.examples).toBeUndefined();
    expect(clean.required).toEqual(["judul"]);

    const props = clean.properties as Record<string, Record<string, unknown>>;
    expect(props.judul).toEqual({ type: "string", description: "Task title" });
    expect(props.tipeItem).toEqual({ type: "string", enum: ["Tugas", "Event"], description: "Item type" });
    expect(props.tipeItem.const).toBeUndefined();

    expect(props.reminderDays).toEqual({
      type: "array",
      items: { type: "integer" },
    });

    const nestedItem = (props.customReminders.items as Record<string, unknown>) || {};
    expect(nestedItem.additionalProperties).toBeUndefined();
    expect(nestedItem.title).toBeUndefined();
    expect(nestedItem.required).toEqual(["date"]);
    const nestedProps = nestedItem.properties as Record<string, Record<string, unknown>>;
    expect(nestedProps.date).toEqual({ type: "string", description: "YYYY-MM-DD" });
    expect(nestedProps.label).toEqual({ type: "string", description: "Optional label", nullable: true });
    expect(props.nullableTag).toEqual({ type: "string", description: "Nullable tag", nullable: true });
  });

  test("omits empty parameters for zero-argument tools and formats clean JSON for AI Studio", () => {
    const declarations = mcpToolsToGeminiDeclarations([
      {
        name: "ping_hub",
        description: "Check hub health",
        inputSchema: { type: "object", properties: {}, additionalProperties: false },
      },
      {
        name: "read_file",
        description: "Read a workspace file",
        inputSchema: {
          type: "object",
          properties: { path: { type: "string", description: "Path" } },
          required: ["path"],
          additionalProperties: false,
        },
      },
    ]);

    expect(declarations).toEqual([
      { name: "ping_hub", description: "Check hub health" },
      {
        name: "read_file",
        description: "Read a workspace file",
        parameters: {
          type: "object",
          properties: { path: { type: "string", description: "Path" } },
          required: ["path"],
        },
      },
    ]);

    const jsonText = formatDeclarationsForAiStudio(declarations);
    expect(JSON.parse(jsonText)).toEqual(declarations);
  });

  test("normalizes multiple /api/mcp/gemini-tools envelope formats", () => {
    const rawTool = {
      name: "erzysh_list_tugas",
      description: "List tasks",
      parameters: { type: "object", properties: { status: { type: "string" } }, additionalProperties: false },
    };

    expect(normalizeGeminiDeclarationsPayload([rawTool]).length).toBe(1);
    expect(normalizeGeminiDeclarationsPayload({ functionDeclarations: [rawTool] })[0].name).toBe("erzysh_list_tugas");
    expect(normalizeGeminiDeclarationsPayload({ declarations: [rawTool] })[0].name).toBe("erzysh_list_tugas");
    expect(normalizeGeminiDeclarationsPayload({ tools: [{ functionDeclarations: [rawTool] }] })[0].name).toBe(
      "erzysh_list_tugas",
    );
    expect(
      normalizeGeminiDeclarationsPayload({
        profile: "academic",
        count: 1,
        tools: [rawTool],
        aiStudioDeclarationsJson: JSON.stringify([rawTool]),
      })[0].name,
    ).toBe("erzysh_list_tugas");
    expect(
      normalizeGeminiDeclarationsPayload({
        aiStudioDeclarationsJson: JSON.stringify([rawTool]),
      })[0].name,
    ).toBe("erzysh_list_tugas");
    expect(
      (normalizeGeminiDeclarationsPayload([rawTool])[0].parameters as Record<string, unknown>).additionalProperties,
    ).toBeUndefined();
  });

  test("preserves tool parameter names that collide with JSON Schema keywords (pattern, title, subtasks[].title)", () => {
    const tools = [
      {
        name: "search_files",
        description: "Find files by glob pattern",
        inputSchema: {
          type: "object",
          title: "SearchFilesInput",
          additionalProperties: false,
          properties: {
            pattern: { type: "string", title: "GlobPattern", description: "Glob pattern", pattern: ".*" },
            path: { type: "string", default: "." },
          },
          required: ["pattern"],
        },
      },
      {
        name: "erzysh_notifications",
        description: "Send or inspect notifications",
        inputSchema: {
          type: "object",
          additionalProperties: false,
          properties: {
            title: { type: "string", description: "Notification title", title: "TitleField" },
            body: { type: "string", description: "Notification body" },
          },
          required: ["title"],
        },
      },
      {
        name: "erzysh_create_tugas",
        description: "Create task with subtasks",
        inputSchema: {
          type: "object",
          additionalProperties: false,
          properties: {
            judul: { type: "string" },
            subtasks: {
              type: "array",
              items: {
                type: "object",
                additionalProperties: false,
                properties: {
                  title: { type: "string", description: "Subtask title", default: "" },
                  done: { type: "boolean", default: false },
                },
                required: ["title"],
              },
            },
          },
          required: ["judul"],
        },
      },
    ];

    const fromMcp = mcpToolsToGeminiDeclarations(tools);
    const fromCloud = normalizeGeminiDeclarationsPayload({
      profile: "all",
      count: fromMcp.length,
      tools: fromMcp,
      aiStudioDeclarationsJson: JSON.stringify(fromMcp),
    });

    for (const decls of [fromMcp, fromCloud]) {
      const searchDecl = decls.find((d) => d.name === "search_files");
      const searchParams = searchDecl?.parameters as Record<string, unknown>;
      const searchProps = searchParams.properties as Record<string, Record<string, unknown>>;
      expect(searchParams.title).toBeUndefined();
      expect(searchProps.pattern).toEqual({ type: "string", description: "Glob pattern" });
      expect(searchParams.required).toEqual(["pattern"]);

      const notifDecl = decls.find((d) => d.name === "erzysh_notifications");
      const notifParams = notifDecl?.parameters as Record<string, unknown>;
      const notifProps = notifParams.properties as Record<string, Record<string, unknown>>;
      expect(notifProps.title).toEqual({ type: "string", description: "Notification title" });
      expect(notifParams.required).toEqual(["title"]);

      const tugasDecl = decls.find((d) => d.name === "erzysh_create_tugas");
      const tugasParams = tugasDecl?.parameters as Record<string, unknown>;
      const tugasProps = tugasParams.properties as Record<string, Record<string, unknown>>;
      const subtaskItems = tugasProps.subtasks.items as Record<string, unknown>;
      const subtaskProps = subtaskItems.properties as Record<string, Record<string, unknown>>;
      expect(subtaskProps.title).toEqual({ type: "string", description: "Subtask title" });
      expect(subtaskItems.required).toEqual(["title"]);
    }
  });
});

describe("tool risk classification (classifyToolRisk)", () => {
  test("classifies read-only / inspection tools as safe", () => {
    const safeTools = [
      "list_dir",
      "list_devices",
      "list_apps",
      "erzysh_list_tugas",
      "read_file",
      "erzysh_read_note",
      "get_ui_tree",
      "erzysh_get_khs",
      "search_files",
      "grep_search",
      "system_info",
      "erzysh_academic_overview",
      "erzysh_academic_data",
      "erzysh_site_overview",
      "erzysh_read_doc",
      "erzysh_db_list",
      "erzysh_docs",
      "erzysh_readme",
      "erzysh_changelog",
      "site_info",
      "erzysh_sitemap",
      "capture_screen",
    ];

    for (const name of safeTools) {
      const result = classifyToolRisk(name);
      expect(result.safe).toBe(true);
      expect(result.level).toBe("safe");
      expect(result.requiresApprovalInAutoSafe).toBe(false);
    }
  });

  test("classifies write, exec, mutating, and destructive tools as requiring approval", () => {
    const unsafeTools = [
      "write_file",
      "edit_file",
      "run_command",
      "create_project",
      "erzysh_create_tugas",
      "update_note",
      "erzysh_update_tugas",
      "delete_item",
      "erzysh_delete_tugas",
      "ui_action",
      "launch_app",
      "erzysh_sync_calendar",
      "send_device_notification",
      "trigger_webhook",
      "push_notification",
      "delete_list_overview",
      "erzysh_update_academic_json",
      "erzysh_manage_task_completions",
      "erzysh_db_manage_structure",
      "erzysh_db_crud_record",
      "delete_academic_data",
    ];

    for (const name of unsafeTools) {
      const result = classifyToolRisk(name);
      expect(result.safe).toBe(false);
      expect(result.requiresApprovalInAutoSafe).toBe(true);
    }

    expect(classifyToolRisk("erzysh_delete_tugas").level).toBe("destructive");
    expect(classifyToolRisk("run_command").level).toBe("destructive");
    expect(classifyToolRisk("ui_action").level).toBe("destructive");
    expect(classifyToolRisk("write_file").level).toBe("write");
  });

  test("fails safe for unknown tools unless explicitly annotated readOnlyHint without mutating name", () => {
    expect(classifyToolRisk("mystery_custom_op").safe).toBe(false);
    expect(classifyToolRisk("mystery_custom_op", { readOnlyHint: true, destructiveHint: false }).safe).toBe(true);
    expect(classifyToolRisk("delete_anything", { readOnlyHint: true, destructiveHint: false }).safe).toBe(false);
  });
});

describe("function call DOM & payload parser (parseFunctionCallPayload)", () => {
  test("parses raw JSON functionCall envelopes and direct { name, args }", () => {
    expect(parseFunctionCallPayload('{"name":"read_file","args":{"path":"package.json","startLine":1}}')).toEqual({
      name: "read_file",
      args: { path: "package.json", startLine: 1 },
    });

    expect(
      parseFunctionCallPayload('{"functionCall":{"name":"erzysh_list_tugas","args":{"status":"active"}}}'),
    ).toEqual({
      name: "erzysh_list_tugas",
      args: { status: "active" },
    });

    expect(parseFunctionCallPayload('{"name":"grep_search","arguments":"{\\"query\\":\\"mcp\\"}"}')).toEqual({
      name: "grep_search",
      args: { query: "mcp" },
    });
  });

  test("parses markdown fenced code blocks", () => {
    const md = [
      "Model wants to invoke a tool:",
      "```json",
      '{ "name": "list_devices", "args": { "onlyOnline": true } }',
      "```",
    ].join("\n");

    expect(parseFunctionCallPayload(md)).toEqual({
      name: "list_devices",
      args: { onlyOnline: true },
    });
  });

  test("parses AI Studio call expressions with kwargs, JSON object args, or zero args", () => {
    expect(parseFunctionCallPayload('read_file(path="src/app/page.tsx", startLine=1, endLine=40)')).toEqual({
      name: "read_file",
      args: { path: "src/app/page.tsx", startLine: 1, endLine: 40 },
    });

    expect(parseFunctionCallPayload('erzysh_list_tugas({"status": "active", "tipeItem": "Tugas"})')).toEqual({
      name: "erzysh_list_tugas",
      args: { status: "active", tipeItem: "Tugas" },
    });

    expect(parseFunctionCallPayload("list_devices()")).toEqual({
      name: "list_devices",
      args: {},
    });

    expect(parseFunctionCallPayload("list_dir(path='src', showHidden=true)")).toEqual({
      name: "list_dir",
      args: { path: "src", showHidden: true },
    });
  });

  test("parses AI Studio multi-line DOM card layout including args that contain a 'name' property", () => {
    const domText = [
      "Function call",
      "erzysh_create_tugas",
      "{",
      '  "judul": "UTS Sistem Operasi",',
      '  "deadlineDate": "2026-12-01"',
      "}",
      "Function response",
    ].join("\n");

    expect(parseFunctionCallPayload(domText)).toEqual({
      name: "erzysh_create_tugas",
      args: { judul: "UTS Sistem Operasi", deadlineDate: "2026-12-01" },
    });

    const singleNameArgCard = ["Function call", "erzysh_create_project", '{ "name": "portfolio-v2" }'].join("\n");
    expect(parseFunctionCallPayload(singleNameArgCard)).toEqual({
      name: "erzysh_create_project",
      args: { name: "portfolio-v2" },
    });
  });

  test("ignores Angular Material Icon ligatures (expand_less, content_copy, download) in AI Studio card headers", () => {
    const aiStudioCardDomText = [
      "fx",
      "list_devices",
      "download",
      "content_copy",
      "expand_less",
      "{}",
      "Enter a function response",
      "Send",
    ].join("\n");

    expect(parseFunctionCallPayload(aiStudioCardDomText)).toEqual({
      name: "list_devices",
      args: {},
    });

    expect(
      parseFunctionCallPayload(
        ["fx", "read_file", "download", "content_copy", "expand_less", '{"path":"README.md"}'].join("\n"),
        ["list_devices", "read_file", "edit_file"],
      ),
    ).toEqual({
      name: "read_file",
      args: { path: "README.md" },
    });

    // Even an unlisted custom icon ligature won't win when knownToolNames is supplied
    expect(
      parseFunctionCallPayload(["fx list_devices", "some_future_icon_glyph", "{}"].join("\n"), [
        "list_devices",
        "read_file",
      ]),
    ).toEqual({
      name: "list_devices",
      args: {},
    });
  });

  test("returns null for ordinary chat prose or UI labels", () => {
    expect(parseFunctionCallPayload("")).toBeNull();
    expect(parseFunctionCallPayload("Hello! How can I help you today?")).toBeNull();
    expect(parseFunctionCallPayload("Function response\nSubmit\nCancel")).toBeNull();
  });

  test("builds a concise system instruction prompt mentioning preset and tools", () => {
    const prompt = buildSystemInstructionPrompt({ preset: "cloud", profile: "website" }, [
      { name: "erzysh_list_tugas" },
      { name: "erzysh_docs" },
    ]);
    expect(prompt).toContain("Erzysh Cloud Hub");
    expect(prompt).toContain("profile: website");
    expect(prompt).toContain("erzysh_list_tugas");
    expect(prompt).toContain("Asia/Jakarta");
  });
});
