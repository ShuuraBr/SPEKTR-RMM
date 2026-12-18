import { NextRequest, NextResponse } from 'next/server';
import {
  APP_VERSION,
  CONTACT_INFO,
  PLATFORM_INFO,
  SITE_URL,
  getMarkdownForPath,
} from '@/lib/agent-content';

const PROTOCOL_VERSION = '2025-06-18';

const MCP_TOOLS = [
  {
    name: 'get_platform_info',
    description:
      'Retorna visão geral técnica, versão, recursos principais, planos em BRL e URLs públicas do Spektr RMM.',
    inputSchema: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
  },
  {
    name: 'get_contact_info',
    description:
      'Retorna canais oficiais de suporte, contato comercial, DPO/LGPD e perfis oficiais da Objetiva Atacadista / Spektr RMM.',
    inputSchema: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
  },
];

const MCP_RESOURCES = [
  {
    uri: `${SITE_URL}/llms.txt`,
    name: 'Spektr RMM llms.txt',
    description: 'Resumo estruturado em Markdown da plataforma Spektr RMM.',
    mimeType: 'text/markdown',
  },
];

function jsonRpcResult(id: unknown, result: unknown) {
  return NextResponse.json(
    { jsonrpc: '2.0', id: id ?? null, result },
    {
      status: 200,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Access-Control-Allow-Origin': '*',
      },
    },
  );
}

function jsonRpcError(id: unknown, code: number, message: string, httpStatus = 200) {
  return NextResponse.json(
    { jsonrpc: '2.0', id: id ?? null, error: { code, message } },
    {
      status: httpStatus,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Access-Control-Allow-Origin': '*',
      },
    },
  );
}

export async function OPTIONS() {
  return new NextResponse(null, {
    status: 204,
    headers: {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Accept, MCP-Protocol-Version',
    },
  });
}

export async function GET() {
  return NextResponse.json(
    {
      name: 'spektr-rmm',
      version: APP_VERSION,
      protocolVersion: PROTOCOL_VERSION,
      serverCard: `${SITE_URL}/.well-known/mcp/server-card.json`,
      transport: 'streamable-http',
      tools: MCP_TOOLS.map((t) => t.name),
    },
    {
      status: 200,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Access-Control-Allow-Origin': '*',
      },
    },
  );
}

export async function POST(request: NextRequest) {
  let body: { jsonrpc?: string; id?: unknown; method?: string; params?: Record<string, unknown> };
  try {
    body = await request.json();
  } catch {
    return jsonRpcError(null, -32700, 'Parse error', 400);
  }

  const { id, method, params } = body ?? {};
  if (!method || typeof method !== 'string') {
    return jsonRpcError(id, -32600, 'Invalid Request', 400);
  }

  switch (method) {
    case 'initialize':
      return jsonRpcResult(id, {
        protocolVersion: PROTOCOL_VERSION,
        capabilities: {
          tools: { listChanged: false },
          resources: { subscribe: false, listChanged: false },
        },
        serverInfo: {
          name: 'spektr-rmm',
          title: 'Spektr RMM',
          version: APP_VERSION,
        },
      });

    case 'notifications/initialized':
      return new NextResponse(null, {
        status: 202,
        headers: { 'Access-Control-Allow-Origin': '*' },
      });

    case 'ping':
      return jsonRpcResult(id, {});

    case 'tools/list':
      return jsonRpcResult(id, { tools: MCP_TOOLS });

    case 'tools/call': {
      const toolName = typeof params?.name === 'string' ? params.name : '';
      if (toolName === 'get_platform_info') {
        return jsonRpcResult(id, {
          content: [{ type: 'text', text: JSON.stringify(PLATFORM_INFO, null, 2) }],
        });
      }
      if (toolName === 'get_contact_info') {
        return jsonRpcResult(id, {
          content: [{ type: 'text', text: JSON.stringify(CONTACT_INFO, null, 2) }],
        });
      }
      return jsonRpcError(id, -32602, `Unknown tool: ${toolName}`);
    }

    case 'resources/list':
      return jsonRpcResult(id, { resources: MCP_RESOURCES });

    case 'resources/read': {
      const uri = typeof params?.uri === 'string' ? params.uri : '';
      if (uri === `${SITE_URL}/llms.txt`) {
        const md = getMarkdownForPath('/') ?? '';
        return jsonRpcResult(id, {
          contents: [{ uri, mimeType: 'text/markdown', text: md }],
        });
      }
      return jsonRpcError(id, -32602, `Unknown resource: ${uri}`);
    }

    default:
      return jsonRpcError(id, -32601, `Method not found: ${method}`);
  }
}
